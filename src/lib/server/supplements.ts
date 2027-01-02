import { ascendingIds } from '$lib/server/ascending-ids';
import { getDB, withDbRetry } from '$lib/server/db';
import { supplements, supplementIngredients, foods, foodEntries } from '$lib/server/schema';
import { supplementCreateSchema, supplementUpdateSchema } from '$lib/server/validation';
import { toFoodInsert } from '$lib/server/foods';
import { and, asc, eq, desc, inArray, gte, lte, sql } from 'drizzle-orm';
import { todayInTimeZone } from '$lib/utils/dates';
import { getUserTimeZone } from '$lib/server/preferences';
import {
	formatScheduleRule,
	isSupplementScheduledOn,
	legacyScheduleFromRule,
	parseScheduleRule,
	resolvedScheduleRule,
	scheduleRuleFromLegacy,
	type ScheduledSupplement
} from '$lib/utils/supplement-schedule';
import {
	isSameIngredient,
	statesNutrition,
	supplementNutrients
} from '$lib/utils/supplement-nutrients';
import type { ScheduleType } from '$lib/supplement-units';
import type { Result } from '$lib/server/types';
import { ApiError, withValidation } from '$lib/server/errors';
import { lwwGuard, lwwStamp } from '$lib/server/sync/conflict';

type SupplementRow = typeof supplements.$inferSelect;
type FoodRow = typeof foods.$inferSelect;

export type IngredientWithFood = {
	id: string;
	supplementId: string;
	foodId: string;
	servings: number;
	sortOrder: number;
	food: FoodRow;
};

export type SupplementWithIngredients = SupplementRow & {
	ingredients: IngredientWithFood[];
};

export type ScheduleColumns = {
	scheduleRule: string | null;
	scheduleType: ScheduleType;
	scheduleDays: number[] | null;
};

export type ScheduleWriteInput = {
	scheduleRule?: string | null;
	scheduleType?: ScheduleType;
	scheduleDays?: number[] | null;
};

/**
 * The schedule columns a write stores, or null when a PATCH (`stored` given) names no schedule.
 * A rule decides: it is stored canonical and scheduleType/scheduleDays become its legacy
 * approximation, whatever legacy fields come with it. Without a rule the legacy fields (a lone
 * one merged with the stored other) are stored as sent, with the rule they describe; except that
 * an app which never sent a rule and only resaves the schedule it was shown keeps the stored rule
 * (an old build resaving its form must not flatten "every 2 weeks" to "every week"). An explicit
 * null rule always re-derives from the legacy fields.
 */
export function resolveScheduleWrite(input: ScheduleWriteInput): ScheduleColumns;
export function resolveScheduleWrite(
	input: ScheduleWriteInput,
	stored: ScheduleColumns
): ScheduleColumns | null;
export function resolveScheduleWrite(
	input: ScheduleWriteInput,
	stored?: ScheduleColumns
): ScheduleColumns | null {
	if (input.scheduleRule != null) {
		const rule = parseScheduleRule(input.scheduleRule);
		if (!rule) throw new ApiError(400, 'scheduleRule is not a supported recurrence rule');
		return { scheduleRule: formatScheduleRule(rule), ...legacyScheduleFromRule(rule) };
	}

	if (input.scheduleType === undefined && input.scheduleDays === undefined) {
		if (stored) return null;
		throw new ApiError(400, 'scheduleRule or scheduleType is required');
	}

	const scheduleType = input.scheduleType ?? stored?.scheduleType;
	const scheduleDays =
		input.scheduleDays === undefined ? (stored?.scheduleDays ?? null) : input.scheduleDays;
	if (scheduleType === undefined) {
		throw new ApiError(400, 'scheduleRule or scheduleType is required');
	}
	const derived = scheduleRuleFromLegacy(scheduleType, scheduleDays);
	if (!derived) {
		throw new ApiError(400, 'scheduleDays required for weekly/specific_days schedules');
	}
	const derivedRule = formatScheduleRule(derived);

	if (input.scheduleRule === undefined && stored?.scheduleRule) {
		const storedRule = parseScheduleRule(stored.scheduleRule);
		const storedLegacy = scheduleRuleFromLegacy(stored.scheduleType, stored.scheduleDays);
		if (storedRule && storedLegacy && formatScheduleRule(storedLegacy) === derivedRule) {
			return { scheduleRule: formatScheduleRule(storedRule), scheduleType, scheduleDays };
		}
	}
	return { scheduleRule: derivedRule, scheduleType, scheduleDays };
}

/** A row with the rule the server reports for it: the stored one, else the one its legacy fields describe. */
const withScheduleRule = <T extends ScheduledSupplement>(row: T): T => ({
	...row,
	scheduleRule: resolvedScheduleRule(row)
});

type IngredientInput = {
	foodId?: string;
	food?: Parameters<typeof toFoodInsert>[1];
	servings?: number;
	sortOrder?: number;
};

type TxOrDb =
	Parameters<Parameters<ReturnType<typeof getDB>['transaction']>[0]>[0] | ReturnType<typeof getDB>;

/**
 * A backing food that says nothing about its contents gets the nutrient its name and dose spell
 * out ("Magnesium", "400 mg"), so the nutrient insights count it, past days included.
 */
const fillDoseNutrients = async (tx: TxOrDb, food: FoodRow) => {
	if (food.kind !== 'supplement' || statesNutrition(food)) return;
	const nutrients = supplementNutrients(food.name, food.ingredientsText);
	if (nutrients) await tx.update(foods).set(nutrients).where(eq(foods.id, food.id));
};

const resolveIngredient = async (
	tx: TxOrDb,
	userId: string,
	ingredient: IngredientInput,
	current: IngredientWithFood[]
): Promise<{ foodId: string; servings: number }> => {
	const servings = ingredient.servings ?? 1;
	if (ingredient.foodId) {
		// Verify the food exists and belongs to the user
		const [existing] = await tx
			.select()
			.from(foods)
			.where(and(eq(foods.id, ingredient.foodId), eq(foods.userId, userId)));
		if (!existing) {
			throw new ApiError(404, 'Food not found');
		}
		await fillDoseNutrients(tx, existing);
		return { foodId: ingredient.foodId, servings };
	}
	if (!ingredient.food) {
		throw new Error('Ingredient must provide foodId or food');
	}
	const inlineFood = ingredient.food;
	const saysContents = statesNutrition(inlineFood);
	// The apps send every ingredient as a new food on each save, without the nutrients the stored
	// one may carry and always with one serving: an unchanged ingredient keeps its food and servings.
	const kept = saysContents
		? undefined
		: current.find(({ food }) => isSameIngredient(food, inlineFood));
	if (kept) {
		await fillDoseNutrients(tx, kept.food);
		return { foodId: kept.foodId, servings: servings === 1 ? kept.servings : servings };
	}
	// Supplement backing foods never carry barcodes — they're internal rows keyed
	// only by name + ingredientsText. Strip to avoid unique-barcode collisions
	// that would otherwise surface as raw PG errors.
	const { barcode: _b, ...foodInput } = inlineFood as typeof inlineFood & {
		barcode?: unknown;
	};
	const doseNutrients = saysContents
		? null
		: supplementNutrients(inlineFood.name, inlineFood.ingredientsText);
	const [created] = await tx
		.insert(foods)
		.values({
			...toFoodInsert(userId, foodInput),
			...doseNutrients,
			kind: 'supplement',
			barcode: null
		})
		.returning({ id: foods.id });
	if (!created) throw new Error('Failed to create backing food');
	return { foodId: created.id, servings };
};

const insertIngredients = async (
	tx: TxOrDb,
	userId: string,
	supplementId: string,
	ingredients: IngredientInput[],
	current: IngredientWithFood[] = []
) => {
	if (ingredients.length === 0) return;
	const rows = await Promise.all(
		ingredients.map(async (ing, i) => ({
			supplementId,
			...(await resolveIngredient(tx, userId, ing, current)),
			sortOrder: ing.sortOrder ?? i
		}))
	);
	await tx.insert(supplementIngredients).values(rows);
};

const deleteIngredients = async (tx: TxOrDb, supplementId: string) => {
	await tx
		.delete(supplementIngredients)
		.where(eq(supplementIngredients.supplementId, supplementId));
};

/**
 * Delete backing foods (`kind='supplement'`) from the given candidate set that
 * are no longer referenced by any supplement_ingredient row or any food_entry.
 * Called after updateSupplement and deleteSupplement to avoid leaving orphaned
 * ingredient foods behind when a user removes or replaces an ingredient.
 *
 * The NOT EXISTS subqueries re-check referential state at DELETE time so a
 * concurrent transaction that just inserted a new referencing row won't trip
 * the ON DELETE RESTRICT and abort the outer transaction.
 */
const reapOrphanedBackingFoods = async (tx: TxOrDb, userId: string, candidateFoodIds: string[]) => {
	if (candidateFoodIds.length === 0) return;

	await tx.delete(foods).where(
		and(
			eq(foods.userId, userId),
			eq(foods.kind, 'supplement'),
			inArray(foods.id, candidateFoodIds),
			sql`NOT EXISTS (
				SELECT 1 FROM ${supplementIngredients}
				WHERE ${supplementIngredients.foodId} = ${foods.id}
			)`,
			sql`NOT EXISTS (
				SELECT 1 FROM ${foodEntries}
				WHERE ${foodEntries.foodId} = ${foods.id}
			)`
		)
	);
};

const loadIngredientsForSupplement = async (
	tx: TxOrDb,
	supplementId: string
): Promise<IngredientWithFood[]> => {
	const rows = await tx
		.select({
			id: supplementIngredients.id,
			supplementId: supplementIngredients.supplementId,
			foodId: supplementIngredients.foodId,
			servings: supplementIngredients.servings,
			sortOrder: supplementIngredients.sortOrder,
			food: foods
		})
		.from(supplementIngredients)
		.innerJoin(foods, eq(foods.id, supplementIngredients.foodId))
		.where(eq(supplementIngredients.supplementId, supplementId))
		.orderBy(supplementIngredients.sortOrder);
	return rows;
};

const loadIngredientsForSupplements = async (
	supplementIds: string[]
): Promise<Map<string, IngredientWithFood[]>> => {
	if (supplementIds.length === 0) return new Map();
	const db = getDB();
	const rows = await db
		.select({
			id: supplementIngredients.id,
			supplementId: supplementIngredients.supplementId,
			foodId: supplementIngredients.foodId,
			servings: supplementIngredients.servings,
			sortOrder: supplementIngredients.sortOrder,
			food: foods
		})
		.from(supplementIngredients)
		.innerJoin(foods, eq(foods.id, supplementIngredients.foodId))
		.where(inArray(supplementIngredients.supplementId, supplementIds))
		.orderBy(supplementIngredients.sortOrder);

	const map = new Map<string, IngredientWithFood[]>();
	for (const row of rows) {
		if (!map.has(row.supplementId)) map.set(row.supplementId, []);
		map.get(row.supplementId)!.push(row);
	}
	return map;
};

export const listSupplements = async (
	userId: string,
	activeOnly = true
): Promise<SupplementWithIngredients[]> => {
	const db = getDB();
	const where = activeOnly
		? and(eq(supplements.userId, userId), eq(supplements.isActive, true))
		: eq(supplements.userId, userId);

	const rows = await db
		.select()
		.from(supplements)
		.where(where)
		.orderBy(supplements.sortOrder, supplements.name);

	const ingredientsMap = await loadIngredientsForSupplements(rows.map((r) => r.id));
	return rows.map((r) => ({
		...withScheduleRule(r),
		scheduleDays: r.scheduleDays ?? null,
		scheduleStartDate: r.scheduleStartDate ?? null,
		reminderTimes: r.reminderTimes ?? null,
		ingredients: ingredientsMap.get(r.id) ?? []
	}));
};

export const getSupplementById = async (
	userId: string,
	id: string
): Promise<SupplementWithIngredients | null> => {
	const db = getDB();
	const [supplement] = await db
		.select()
		.from(supplements)
		.where(and(eq(supplements.id, id), eq(supplements.userId, userId)));
	if (!supplement) return null;

	const ingredients = await loadIngredientsForSupplement(db, id);
	return { ...withScheduleRule(supplement), ingredients };
};

export const createSupplement = (
	userId: string,
	payload: unknown,
	clientEditedAt?: Date | null
): Promise<Result<SupplementWithIngredients>> =>
	withValidation(supplementCreateSchema, payload, async (parsed) => {
		const db = getDB();
		const { ingredients: ingredientsData, ...data } = parsed;
		const schedule = resolveScheduleWrite(data);
		const scheduleStartDate =
			data.scheduleStartDate ?? todayInTimeZone(await getUserTimeZone(userId));

		return db.transaction(async (tx) => {
			const [created] = await tx
				.insert(supplements)
				.values({
					userId,
					name: data.name,
					...schedule,
					scheduleStartDate,
					isActive: data.isActive ?? true,
					sortOrder: data.sortOrder ?? 0,
					timeOfDay: data.timeOfDay ?? null,
					reminderTimes: data.reminderTimes ?? null,
					updatedAt: lwwStamp(clientEditedAt)
				})
				.returning();

			if (!created) {
				throw new Error('Failed to create supplement');
			}

			await insertIngredients(tx, userId, created.id, ingredientsData);
			const ingredients = await loadIngredientsForSupplement(tx, created.id);

			return { ...withScheduleRule(created), ingredients };
		});
	});

export const updateSupplement = (
	userId: string,
	id: string,
	payload: unknown,
	clientEditedAt?: Date | null
): Promise<Result<SupplementWithIngredients | undefined>> =>
	withValidation(supplementUpdateSchema, payload, async (parsed) => {
		const db = getDB();
		const { ingredients: ingredientsData, ...data } = parsed;

		return db.transaction(async (tx) => {
			const scheduleGiven =
				(data.scheduleRule ?? null) !== null ||
				data.scheduleType !== undefined ||
				data.scheduleDays !== undefined;
			let schedule: ScheduleColumns | null = null;
			if (scheduleGiven) {
				const [stored] = await tx
					.select({
						scheduleRule: supplements.scheduleRule,
						scheduleType: supplements.scheduleType,
						scheduleDays: supplements.scheduleDays
					})
					.from(supplements)
					.where(and(eq(supplements.id, id), eq(supplements.userId, userId)));
				if (!stored) return undefined;
				schedule = resolveScheduleWrite(data, stored);
			}

			const { scheduleRule: _rule, scheduleType: _type, scheduleDays: _days, ...rest } = data;
			const [updated] = await tx
				.update(supplements)
				.set({ ...rest, ...schedule, updatedAt: lwwStamp(clientEditedAt) })
				.where(
					and(
						eq(supplements.id, id),
						eq(supplements.userId, userId),
						lwwGuard(supplements.updatedAt, clientEditedAt)
					)
				)
				.returning();

			if (!updated) {
				return undefined;
			}

			if (ingredientsData !== undefined) {
				// Capture the backing foods referenced before the update so we can
				// reap any that end up orphaned (no ingredient row, no food_entry).
				const current = await loadIngredientsForSupplement(tx, id);
				const oldFoodIds = current.map((row) => row.foodId);

				await deleteIngredients(tx, id);
				await insertIngredients(tx, userId, id, ingredientsData, current);

				if (oldFoodIds.length > 0) {
					await reapOrphanedBackingFoods(tx, userId, oldFoodIds);
				}
			}

			const ingredients = await loadIngredientsForSupplement(tx, id);
			return { ...withScheduleRule(updated), ingredients };
		});
	});

export const deleteSupplement = async (userId: string, id: string) => {
	const db = getDB();
	// Null out any food_entries referencing this supplement so the restrict FK on foodId
	// doesn't need to cascade; entries remain as regular food log entries. Capture
	// the ingredient backing food ids before the ingredient cascade wipes them so
	// we can reap any backing foods that now have no references at all.
	await db.transaction(async (tx) => {
		const backingFoodRows = await tx
			.select({ foodId: supplementIngredients.foodId })
			.from(supplementIngredients)
			.where(eq(supplementIngredients.supplementId, id));
		const backingFoodIds = backingFoodRows.map((r) => r.foodId);

		await tx
			.update(foodEntries)
			.set({ supplementId: null })
			.where(and(eq(foodEntries.supplementId, id), eq(foodEntries.userId, userId)));
		await tx.delete(supplements).where(and(eq(supplements.id, id), eq(supplements.userId, userId)));

		if (backingFoodIds.length > 0) {
			await reapOrphanedBackingFoods(tx, userId, backingFoodIds);
		}
	});
};

export const logSupplement = async (
	userId: string,
	supplementId: string,
	date: string
): Promise<Result<{ supplementId: string; date: string; takenAt: Date; entryIds: string[] }>> => {
	try {
		const db = getDB();

		const ingredients = await db
			.select({
				supplementId: supplementIngredients.supplementId,
				foodId: supplementIngredients.foodId,
				servings: supplementIngredients.servings
			})
			.from(supplementIngredients)
			.innerJoin(supplements, eq(supplements.id, supplementIngredients.supplementId))
			.where(
				and(eq(supplementIngredients.supplementId, supplementId), eq(supplements.userId, userId))
			)
			.orderBy(supplementIngredients.sortOrder);

		if (ingredients.length === 0) {
			return { success: false, error: new Error('Supplement not found') };
		}

		// INSERT ... ON CONFLICT DO NOTHING relies on the partial unique index
		// on (user_id, supplement_id, date, food_id) WHERE supplement_id IS NOT NULL.
		// Concurrent double-taps will all succeed but only one ingredient set wins.
		const takenAt = new Date();
		// Aggregate ingredients that share a backing food: the partial unique index
		// on (user_id, supplement_id, date, food_id) + ON CONFLICT DO NOTHING would
		// otherwise silently drop a second same-food ingredient, under-counting it.
		const servingsByFood = new Map<string, number>();
		for (const ing of ingredients) {
			servingsByFood.set(ing.foodId, (servingsByFood.get(ing.foodId) ?? 0) + ing.servings);
		}
		const ids = ascendingIds(servingsByFood.size);
		await db
			.insert(foodEntries)
			.values(
				[...servingsByFood].map(([foodId, servings], index) => ({
					id: ids[index],
					userId,
					foodId,
					supplementId,
					date,
					mealType: 'Snacks',
					servings,
					eatenAt: takenAt
				}))
			)
			.onConflictDoNothing();

		// Re-read the authoritative set (whether we inserted or another
		// request did) so the response reflects the actual persisted entries.
		const persisted = await db
			.select({ id: foodEntries.id, eatenAt: foodEntries.eatenAt })
			.from(foodEntries)
			.where(
				and(
					eq(foodEntries.userId, userId),
					eq(foodEntries.supplementId, supplementId),
					eq(foodEntries.date, date)
				)
			)
			.orderBy(asc(foodEntries.id));

		if (persisted.length === 0) {
			return { success: false, error: new Error('Failed to log supplement') };
		}

		return {
			success: true,
			data: {
				supplementId,
				date,
				takenAt: persisted[0].eatenAt,
				entryIds: persisted.map((e) => e.id)
			}
		};
	} catch (error) {
		return { success: false, error: error as Error };
	}
};

export const unlogSupplement = async (userId: string, supplementId: string, date: string) => {
	const db = getDB();
	await db
		.delete(foodEntries)
		.where(
			and(
				eq(foodEntries.userId, userId),
				eq(foodEntries.supplementId, supplementId),
				eq(foodEntries.date, date)
			)
		);
};

export const getLogsForDate = async (userId: string, date: string) => {
	const db = getDB();
	return db
		.select({
			supplementId: foodEntries.supplementId,
			// Without mapWith the aggregate is Postgres text ("2026-03-02 08:00:00+00"), not ISO.
			takenAt: sql<Date>`min(${foodEntries.eatenAt})`.mapWith(foodEntries.eatenAt).as('taken_at')
		})
		.from(foodEntries)
		.where(
			and(
				eq(foodEntries.userId, userId),
				eq(foodEntries.date, date),
				sql`${foodEntries.supplementId} IS NOT NULL`
			)
		)
		.groupBy(foodEntries.supplementId);
};

export const getLogsForRange = async (userId: string, from: string, to: string) => {
	const db = getDB();
	return db
		.select({
			supplementId: foodEntries.supplementId,
			date: foodEntries.date,
			takenAt: sql<Date>`min(${foodEntries.eatenAt})`.mapWith(foodEntries.eatenAt).as('taken_at'),
			supplementName: supplements.name
		})
		.from(foodEntries)
		.innerJoin(supplements, eq(supplements.id, foodEntries.supplementId))
		.where(
			and(
				eq(foodEntries.userId, userId),
				gte(foodEntries.date, from),
				lte(foodEntries.date, to),
				sql`${foodEntries.supplementId} IS NOT NULL`
			)
		)
		.groupBy(foodEntries.supplementId, foodEntries.date, supplements.name)
		.orderBy(desc(foodEntries.date), supplements.name);
};

export const getSupplementChecklist = async (userId: string, date: string) => {
	const [allSupplements, logs] = await withDbRetry(() =>
		Promise.all([listSupplements(userId, true), getLogsForDate(userId, date)])
	);

	const logMap = new Map(
		logs
			.filter((l): l is typeof l & { supplementId: string } => l.supplementId !== null)
			.map((l) => [l.supplementId, l])
	);

	return allSupplements
		.filter((s) => isSupplementScheduledOn(s, date))
		.map((s) => ({
			supplement: s,
			taken: logMap.has(s.id),
			takenAt: logMap.get(s.id)?.takenAt ?? null
		}));
};
