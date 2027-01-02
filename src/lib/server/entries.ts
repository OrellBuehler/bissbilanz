import { ascendingIds } from '$lib/server/ascending-ids';
import { getDB } from '$lib/server/db';
import { foodEntries, foods, recipes, customMealTypes, plannedMeals } from '$lib/server/schema';
import { entryCreateSchema, entryUpdateSchema } from '$lib/server/validation';
import { and, asc, count, eq, gte, lte, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import type { Result } from '$lib/server/types';
import { DEFAULT_MEAL_TYPES } from '$lib/utils/meals';
import { roundNutrition } from '$lib/utils/round-nutrition';
import { lwwGuard, lwwStamp } from '$lib/server/sync/conflict';
import { getUserTimeZone } from '$lib/server/preferences';
import { isEatenEntry } from '$lib/server/eaten-entries';
import { ApiError } from '$lib/server/errors';
import { assertFoodOwned, assertRecipeOwned, type TxOrDb } from '$lib/server/ownership';
import { buildRecipeMacrosCte, type RecipeMacrosCte } from '$lib/server/recipe-macros';

export const validateMealType = async (
	userId: string,
	mealType: string,
	db: TxOrDb = getDB()
): Promise<boolean> => {
	if ((DEFAULT_MEAL_TYPES as readonly string[]).includes(mealType)) return true;
	const [found] = await db
		.select({ id: customMealTypes.id })
		.from(customMealTypes)
		.where(and(eq(customMealTypes.userId, userId), eq(customMealTypes.name, mealType)))
		.limit(1);
	return !!found;
};

export const entryMacroColumns = (rm: RecipeMacrosCte) => ({
	foodName: sql<
		string | null
	>`COALESCE(${foodEntries.quickName}, ${foods.name}, ${recipes.name})`.as('food_name'),
	// Documented as non-null numbers: a quick entry without carbs reads as 0 (a null
	// failed the whole day's decode on Android).
	calories:
		sql<number>`COALESCE(${foodEntries.quickCalories}, ${foods.calories}, ${rm.rmCalories}, 0)`.as(
			'calories'
		),
	protein:
		sql<number>`COALESCE(${foodEntries.quickProtein}, ${foods.protein}, ${rm.rmProtein}, 0)`.as(
			'protein'
		),
	carbs: sql<number>`COALESCE(${foodEntries.quickCarbs}, ${foods.carbs}, ${rm.rmCarbs}, 0)`.as(
		'carbs'
	),
	fat: sql<number>`COALESCE(${foodEntries.quickFat}, ${foods.fat}, ${rm.rmFat}, 0)`.as('fat'),
	fiber: sql<number>`COALESCE(${foodEntries.quickFiber}, ${foods.fiber}, ${rm.rmFiber}, 0)`.as(
		'fiber'
	)
});

/** As they were logged; an import gives all its entries one `createdAt`. */
const entryOrder = [
	asc(foodEntries.date),
	asc(foodEntries.createdAt),
	asc(foodEntries.eatenAt),
	asc(foodEntries.id)
];

export const listEntriesByDate = async (
	userId: string,
	date: string,
	options?: { limit?: number; offset?: number }
) => {
	const db = getDB();
	const limit = options?.limit ?? 100;
	const offset = options?.offset ?? 0;

	const whereClause = and(eq(foodEntries.userId, userId), eq(foodEntries.date, date));
	const recipeMacrosCte = buildRecipeMacrosCte(db, userId);

	const [items, countResult] = await Promise.all([
		db
			.with(recipeMacrosCte)
			.select({
				id: foodEntries.id,
				mealType: foodEntries.mealType,
				servings: foodEntries.servings,
				notes: foodEntries.notes,
				foodId: foodEntries.foodId,
				recipeId: foodEntries.recipeId,
				quickName: foodEntries.quickName,
				quickCalories: foodEntries.quickCalories,
				quickProtein: foodEntries.quickProtein,
				quickCarbs: foodEntries.quickCarbs,
				quickFat: foodEntries.quickFat,
				quickFiber: foodEntries.quickFiber,
				quickNutrients: foodEntries.quickNutrients,
				...entryMacroColumns(recipeMacrosCte),
				imageUrl: sql<string | null>`COALESCE(${foods.imageUrl}, ${recipes.imageUrl})`.as(
					'image_url'
				),
				eatenAt: foodEntries.eatenAt,
				createdAt: foodEntries.createdAt,
				plannedMealId: foodEntries.plannedMealId,
				servingSize: foods.servingSize,
				servingUnit: foods.servingUnit
			})
			.from(foodEntries)
			.leftJoin(foods, and(eq(foodEntries.foodId, foods.id), eq(foods.userId, userId)))
			.leftJoin(recipes, and(eq(foodEntries.recipeId, recipes.id), eq(recipes.userId, userId)))
			.leftJoin(recipeMacrosCte, eq(recipeMacrosCte.recipeId, foodEntries.recipeId))
			.where(whereClause)
			.orderBy(...entryOrder)
			.limit(limit)
			.offset(offset),
		db.select({ total: count() }).from(foodEntries).where(whereClause)
	]);

	return roundNutrition({ items, total: countResult[0]?.total ?? 0 });
};

const findEntryOfPlannedMeal = async (db: TxOrDb, userId: string, plannedMealId: string) => {
	const [row] = await db
		.select()
		.from(foodEntries)
		.where(and(eq(foodEntries.plannedMealId, plannedMealId), eq(foodEntries.userId, userId)));
	return row;
};

export const getEntryOfPlannedMeal = (userId: string, plannedMealId: string) =>
	findEntryOfPlannedMeal(getDB(), userId, plannedMealId);

const existingPlannedMealId = async (
	db: TxOrDb,
	userId: string,
	plannedMealId: string | null | undefined
): Promise<string | null> => {
	if (!plannedMealId) return null;
	const [row] = await db
		.select({ id: plannedMeals.id })
		.from(plannedMeals)
		.where(and(eq(plannedMeals.id, plannedMealId), eq(plannedMeals.userId, userId)));
	return row?.id ?? null;
};

export const createEntry = async (
	userId: string,
	payload: unknown,
	clientEditedAt?: Date | null,
	internal?: { id?: string; tx?: TxOrDb }
): Promise<Result<typeof foodEntries.$inferSelect>> => {
	const result = entryCreateSchema.safeParse(payload);
	if (!result.success) {
		return { success: false, error: result.error };
	}

	const db = internal?.tx ?? getDB();
	if (!(await validateMealType(userId, result.data.mealType, db))) {
		return {
			success: false,
			error: new ApiError(400, `Invalid meal type: ${result.data.mealType}`)
		};
	}

	try {
		// Reject references to foods/recipes the caller doesn't own (IDOR).
		if (result.data.foodId) await assertFoodOwned(db, userId, result.data.foodId);
		if (result.data.recipeId) await assertRecipeOwned(db, userId, result.data.recipeId);
		const plannedMealId = await existingPlannedMealId(db, userId, result.data.plannedMealId);
		const insert = db.insert(foodEntries).values({
			...(internal?.id ? { id: internal.id } : {}),
			userId,
			plannedMealId,
			foodId: result.data.foodId ?? null,
			recipeId: result.data.recipeId ?? null,
			mealType: result.data.mealType,
			servings: result.data.servings,
			notes: result.data.notes ?? null,
			date: result.data.date,
			quickName: result.data.quickName ?? null,
			quickCalories: result.data.quickCalories ?? null,
			quickProtein: result.data.quickProtein ?? null,
			quickCarbs: result.data.quickCarbs ?? null,
			quickFat: result.data.quickFat ?? null,
			quickFiber: result.data.quickFiber ?? null,
			quickNutrients: normalizeQuickNutrients(result.data.quickNutrients),
			eatenAt: result.data.eatenAt ? new Date(result.data.eatenAt) : new Date(),
			// Several entries made in one transaction keep the order they were made in.
			createdAt: sql`clock_timestamp()`,
			// Seed the LWW clock from the client's edit time, not the arrival time:
			// an offline create drained after an offline edit of the same row would
			// otherwise out-date that edit and reject it as "server newer".
			updatedAt: lwwStamp(clientEditedAt)
		});
		const [inserted] =
			internal?.id || plannedMealId
				? await insert.onConflictDoNothing().returning()
				: await insert.returning();
		const created =
			inserted ??
			(internal?.id
				? (
						await db
							.select()
							.from(foodEntries)
							.where(and(eq(foodEntries.id, internal.id), eq(foodEntries.userId, userId)))
					)[0]
				: undefined) ??
			(plannedMealId ? await findEntryOfPlannedMeal(db, userId, plannedMealId) : undefined);
		if (!created) {
			return { success: false, error: new Error('Failed to create entry') };
		}
		return { success: true, data: created };
	} catch (error) {
		return { success: false, error: error as Error };
	}
};

const normalizeQuickNutrients = (rec: Record<string, number> | null | undefined) =>
	rec && Object.keys(rec).length ? rec : null;

type EntryUpdateInput = typeof entryUpdateSchema._output;

// Puts an instant on `date` keeping its wall-clock time in `timeZone`. Postgres
// resolves DST, so a meal at 08:30 stays 08:30 across a clock change.
export const eatenAtOnDate = (eatenAt: SQL | Date | AnyColumn, date: string, timeZone: string) =>
	sql<Date>`((${date}::date + (${eatenAt} AT TIME ZONE ${timeZone})::time) AT TIME ZONE ${timeZone})`;

export const toEntryUpdate = (
	input: EntryUpdateInput,
	timeZone = 'UTC'
): Omit<EntryUpdateInput, 'eatenAt'> & { eatenAt?: Date | SQL<Date> } => {
	const { eatenAt, ...rest } = input;
	return {
		...rest,
		// Only touch `notes` when the caller actually sent the field. The update
		// schema is `.partial()`, so an omitted `notes` arrives as undefined — an
		// unconditional `?? null` here wrote NULL and silently destroyed the note on
		// every partial PATCH (e.g. changing only `servings`). An explicit null still
		// clears it, which is what a client sending `notes: null` means.
		...('notes' in input ? { notes: input.notes ?? null } : {}),
		...(input.quickNutrients !== undefined
			? { quickNutrients: normalizeQuickNutrients(input.quickNutrients) }
			: {}),
		...(eatenAt !== undefined
			? { eatenAt: eatenAt ? new Date(eatenAt) : new Date() }
			: input.date !== undefined
				? {
						eatenAt: sql<Date>`CASE WHEN ${foodEntries.date} = ${input.date}::date
                    THEN ${foodEntries.eatenAt}
                    ELSE ${eatenAtOnDate(foodEntries.eatenAt, input.date, timeZone)} END`
					}
				: {})
	};
};

export const updateEntry = async (
	userId: string,
	id: string,
	payload: unknown,
	clientEditedAt?: Date | null,
	internal?: { tx?: TxOrDb }
): Promise<Result<typeof foodEntries.$inferSelect | undefined>> => {
	const result = entryUpdateSchema.safeParse(payload);
	if (!result.success) {
		return { success: false, error: result.error };
	}

	const db = internal?.tx ?? getDB();
	if (result.data.mealType && !(await validateMealType(userId, result.data.mealType, db))) {
		return {
			success: false,
			error: new ApiError(400, `Invalid meal type: ${result.data.mealType}`)
		};
	}

	try {
		// Reject references to foods/recipes the caller doesn't own (IDOR).
		if (result.data.foodId) await assertFoodOwned(db, userId, result.data.foodId);
		if (result.data.recipeId) await assertRecipeOwned(db, userId, result.data.recipeId);
		const timeZone =
			result.data.date !== undefined && result.data.eatenAt === undefined
				? await getUserTimeZone(userId)
				: 'UTC';
		// LWW: skip the write when a newer edit already won (guard), and stamp the
		// row with the client's edit time so it stays the logical clock for the next
		// conflict. No row returned ⇒ stale edit or deleted elsewhere (handler 409s).
		const [updated] = await db
			.update(foodEntries)
			.set({ ...toEntryUpdate(result.data, timeZone), updatedAt: lwwStamp(clientEditedAt) })
			.where(
				and(
					eq(foodEntries.id, id),
					eq(foodEntries.userId, userId),
					lwwGuard(foodEntries.updatedAt, clientEditedAt)
				)
			)
			.returning();
		return { success: true, data: updated };
	} catch (error) {
		return { success: false, error: error as Error };
	}
};

export const deleteEntry = async (
	userId: string,
	id: string,
	internal?: { tx?: TxOrDb; clientEditedAt?: Date | null }
) => {
	const db = internal?.tx ?? getDB();
	const [deleted] = await db
		.delete(foodEntries)
		.where(
			and(
				eq(foodEntries.id, id),
				eq(foodEntries.userId, userId),
				lwwGuard(foodEntries.updatedAt, internal?.clientEditedAt)
			)
		)
		.returning({ id: foodEntries.id, date: foodEntries.date });
	return deleted ?? null;
};

const dateRangeWhere = (userId: string, startDate: string, endDate: string) =>
	and(
		eq(foodEntries.userId, userId),
		gte(foodEntries.date, startDate),
		lte(foodEntries.date, endDate)
	);

/**
 * Macro-only projection for stats, insights, history and maintenance. Keep it
 * lean: these callers only aggregate, and several of them serialize the result
 * into a page payload. Use `listEntriesByDateRangeDetailed` when the full entry
 * shape is actually needed.
 */
export const listEntriesByDateRange = async (
	userId: string,
	startDate: string,
	endDate: string,
	options?: { eatenOnly?: boolean }
) => {
	const db = getDB();
	const recipeMacrosCte = buildRecipeMacrosCte(db, userId);
	const rows = await db
		.with(recipeMacrosCte)
		.select({
			id: foodEntries.id,
			date: foodEntries.date,
			mealType: foodEntries.mealType,
			servings: foodEntries.servings,
			notes: foodEntries.notes,
			foodId: foodEntries.foodId,
			recipeId: foodEntries.recipeId,
			...entryMacroColumns(recipeMacrosCte)
		})
		.from(foodEntries)
		.leftJoin(foods, and(eq(foodEntries.foodId, foods.id), eq(foods.userId, userId)))
		.leftJoin(recipes, and(eq(foodEntries.recipeId, recipes.id), eq(recipes.userId, userId)))
		.leftJoin(recipeMacrosCte, eq(recipeMacrosCte.recipeId, foodEntries.recipeId))
		.where(
			and(
				dateRangeWhere(userId, startDate, endDate),
				options?.eatenOnly ? isEatenEntry() : undefined
			)
		)
		.orderBy(...entryOrder);
	return roundNutrition(rows);
};

/** Full entry shape — the mobile account download (`/api/entries/range`). */
export const listEntriesByDateRangeDetailed = async (
	userId: string,
	startDate: string,
	endDate: string
) => {
	const db = getDB();
	const recipeMacrosCte = buildRecipeMacrosCte(db, userId);
	const rows = await db
		.with(recipeMacrosCte)
		.select({
			id: foodEntries.id,
			date: foodEntries.date,
			mealType: foodEntries.mealType,
			servings: foodEntries.servings,
			notes: foodEntries.notes,
			foodId: foodEntries.foodId,
			recipeId: foodEntries.recipeId,
			supplementId: foodEntries.supplementId,
			eatenAt: foodEntries.eatenAt,
			// Selected here as well as in listEntriesByDate: a client that caches both
			// responses into the same row would otherwise drop createdAt whenever the
			// range response landed last, and loggedAt (eatenAt ?? createdAt) would lose
			// the time of any entry logged without an explicit eatenAt.
			createdAt: foodEntries.createdAt,
			plannedMealId: foodEntries.plannedMealId,
			quickName: foodEntries.quickName,
			quickCalories: foodEntries.quickCalories,
			quickProtein: foodEntries.quickProtein,
			quickCarbs: foodEntries.quickCarbs,
			quickFat: foodEntries.quickFat,
			quickFiber: foodEntries.quickFiber,
			quickNutrients: foodEntries.quickNutrients,
			servingSize: foods.servingSize,
			servingUnit: foods.servingUnit,
			...entryMacroColumns(recipeMacrosCte)
		})
		.from(foodEntries)
		.leftJoin(foods, and(eq(foodEntries.foodId, foods.id), eq(foods.userId, userId)))
		.leftJoin(recipes, and(eq(foodEntries.recipeId, recipes.id), eq(recipes.userId, userId)))
		.leftJoin(recipeMacrosCte, eq(recipeMacrosCte.recipeId, foodEntries.recipeId))
		.where(dateRangeWhere(userId, startDate, endDate))
		.orderBy(...entryOrder);
	return roundNutrition(rows);
};

export const copyEntries = async (userId: string, fromDate: string, toDate: string) => {
	const db = getDB();
	const entries = await db
		.select()
		.from(foodEntries)
		.where(and(eq(foodEntries.userId, userId), eq(foodEntries.date, fromDate)))
		.orderBy(...entryOrder);

	if (!entries.length) return [];

	const timeZone = await getUserTimeZone(userId);
	const ids = ascendingIds(entries.length);
	const rows = entries.map((entry, index) => ({
		id: ids[index],
		userId,
		foodId: entry.foodId,
		recipeId: entry.recipeId,
		mealType: entry.mealType,
		servings: entry.servings,
		notes: entry.notes,
		date: toDate,
		eatenAt: eatenAtOnDate(sql`${entry.eatenAt.toISOString()}::timestamptz`, toDate, timeZone),
		quickName: entry.quickName,
		quickCalories: entry.quickCalories,
		quickProtein: entry.quickProtein,
		quickCarbs: entry.quickCarbs,
		quickFat: entry.quickFat,
		quickFiber: entry.quickFiber,
		quickNutrients: entry.quickNutrients
	}));

	return db.insert(foodEntries).values(rows).returning();
};
