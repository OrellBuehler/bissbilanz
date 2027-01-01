import {
	and,
	asc,
	eq,
	gte,
	inArray,
	lt,
	lte,
	or,
	gt,
	sql,
	type SQL,
	type SQLWrapper
} from 'drizzle-orm';
import { z } from 'zod';
import { ascendingIds } from '$lib/server/ascending-ids';
import { getDB } from '$lib/server/db';
import { foodEntries, foods, plannedMeals, recipes } from '$lib/server/schema';
import { plannedMealUpdateSchema, plannedMealUpsertSchema } from '$lib/server/validation';
import { ApiError, withValidation } from '$lib/server/errors';
import { validateMealType } from '$lib/server/entries';
import { assertFoodOwned, assertRecipeOwned, type TxOrDb } from '$lib/server/ownership';
import { buildRecipeMacrosCte } from '$lib/server/recipe-macros';
import { lwwGuard, lwwStamp } from '$lib/server/sync/conflict';
import { roundNutrition } from '$lib/utils/round-nutrition';
import type { Result } from '$lib/server/types';

const selectPlannedMeals = async (db: TxOrDb, userId: string, where: SQL | undefined) => {
	const rm = buildRecipeMacrosCte(db, userId);
	const nutrient = (quick: SQLWrapper, food: SQLWrapper, recipe: SQLWrapper) =>
		sql<number | null>`CASE WHEN ${plannedMeals.quickName} IS NOT NULL THEN ${quick}
			ELSE COALESCE(${food}, ${recipe}) END`;
	const rows = await db
		.with(rm)
		.select({
			id: plannedMeals.id,
			date: plannedMeals.date,
			mealType: plannedMeals.mealType,
			foodId: plannedMeals.foodId,
			recipeId: plannedMeals.recipeId,
			servings: plannedMeals.servings,
			people: plannedMeals.people,
			cookedServings: plannedMeals.cookedServings,
			leftoverOfId: plannedMeals.leftoverOfId,
			quickName: plannedMeals.quickName,
			quickCalories: plannedMeals.quickCalories,
			quickProtein: plannedMeals.quickProtein,
			quickCarbs: plannedMeals.quickCarbs,
			quickFat: plannedMeals.quickFat,
			quickFiber: plannedMeals.quickFiber,
			name: sql<string>`COALESCE(${plannedMeals.quickName}, ${foods.name}, ${recipes.name}, '')`,
			brand: foods.brand,
			calories: nutrient(plannedMeals.quickCalories, foods.calories, rm.rmCalories),
			protein: nutrient(plannedMeals.quickProtein, foods.protein, rm.rmProtein),
			carbs: nutrient(plannedMeals.quickCarbs, foods.carbs, rm.rmCarbs),
			fat: nutrient(plannedMeals.quickFat, foods.fat, rm.rmFat),
			fiber: nutrient(plannedMeals.quickFiber, foods.fiber, rm.rmFiber),
			servingSize: foods.servingSize,
			servingUnit: foods.servingUnit,
			recipeServings: recipes.totalServings,
			imageUrl: sql<string | null>`COALESCE(${foods.imageUrl}, ${recipes.imageUrl})`,
			rating: sql<number | null>`COALESCE(${foods.rating}, ${recipes.rating})`,
			logged: sql<boolean>`EXISTS (SELECT 1 FROM ${foodEntries}
				WHERE ${foodEntries.plannedMealId} = ${plannedMeals.id})`,
			createdAt: plannedMeals.createdAt,
			updatedAt: plannedMeals.updatedAt
		})
		.from(plannedMeals)
		.leftJoin(foods, and(eq(plannedMeals.foodId, foods.id), eq(foods.userId, userId)))
		.leftJoin(recipes, and(eq(plannedMeals.recipeId, recipes.id), eq(recipes.userId, userId)))
		.leftJoin(rm, eq(rm.recipeId, plannedMeals.recipeId))
		.where(and(eq(plannedMeals.userId, userId), where))
		.orderBy(asc(plannedMeals.date), asc(plannedMeals.createdAt), asc(plannedMeals.id));
	return roundNutrition(rows);
};

export type PlannedMealView = Awaited<ReturnType<typeof selectPlannedMeals>>[number];

export const listPlannedMeals = (
	userId: string,
	from: string,
	to: string
): Promise<PlannedMealView[]> =>
	selectPlannedMeals(
		getDB(),
		userId,
		and(gte(plannedMeals.date, from), lte(plannedMeals.date, to))
	);

/** The planned meals of a period, and the ones outside it that eat their leftovers. */
export const listPlannedMealsWithLeftovers = async (
	userId: string,
	from: string,
	to: string,
	db: TxOrDb = getDB()
): Promise<PlannedMealView[]> => {
	const inPeriod = and(gte(plannedMeals.date, from), lte(plannedMeals.date, to));
	const meals = await selectPlannedMeals(db, userId, inPeriod);
	if (meals.length === 0) return meals;
	const leftovers = await selectPlannedMeals(
		db,
		userId,
		and(
			inArray(
				plannedMeals.leftoverOfId,
				meals.map((meal) => meal.id)
			),
			or(lt(plannedMeals.date, from), gt(plannedMeals.date, to))
		)
	);
	return [...meals, ...leftovers];
};

export const getPlannedMeal = async (
	userId: string,
	id: string,
	db: TxOrDb = getDB()
): Promise<PlannedMealView | null> =>
	(await selectPlannedMeals(db, userId, eq(plannedMeals.id, id)))[0] ?? null;

const NO_QUICK = {
	quickName: null,
	quickCalories: null,
	quickProtein: null,
	quickCarbs: null,
	quickFat: null,
	quickFiber: null
};

type SourceFields = {
	foodId?: string | null;
	recipeId?: string | null;
	quickName?: string | null;
	quickCalories?: number | null;
	quickProtein?: number | null;
	quickCarbs?: number | null;
	quickFat?: number | null;
	quickFiber?: number | null;
};

// A new source replaces the old one; clearing the only one would leave nothing to eat,
// so nulls without a new source are ignored.
const sourcePatch = (data: SourceFields): SourceFields => {
	if (data.foodId) return { ...NO_QUICK, foodId: data.foodId, recipeId: null };
	if (data.recipeId) return { ...NO_QUICK, recipeId: data.recipeId, foodId: null };
	const { quickCalories, quickProtein, quickCarbs, quickFat, quickFiber } = data;
	const quick = { quickCalories, quickProtein, quickCarbs, quickFat, quickFiber };
	return data.quickName
		? { ...quick, quickName: data.quickName, foodId: null, recipeId: null }
		: quick;
};

const assertPlannable = async (
	db: TxOrDb,
	userId: string,
	data: { mealType?: string } & SourceFields
): Promise<void> => {
	if (data.mealType && !(await validateMealType(userId, data.mealType, db))) {
		throw new ApiError(400, `Invalid meal type: ${data.mealType}`);
	}
	if (data.foodId) await assertFoodOwned(db, userId, data.foodId);
	if (data.recipeId) await assertRecipeOwned(db, userId, data.recipeId);
};

type Dish = { foodId?: string | null; recipeId?: string | null; quickName?: string | null };

/** What is eaten; a keyword meal stays the same dish when only its text changes. */
const sameDish = (a: Dish, b: Dish): boolean =>
	(a.foodId ?? null) === (b.foodId ?? null) && (a.recipeId ?? null) === (b.recipeId ?? null);

const dishColumns = {
	id: plannedMeals.id,
	foodId: plannedMeals.foodId,
	recipeId: plannedMeals.recipeId,
	quickName: plannedMeals.quickName,
	leftoverOfId: plannedMeals.leftoverOfId
};

const findDish = async (db: TxOrDb, userId: string, id: string) => {
	const [row] = await db
		.select(dishColumns)
		.from(plannedMeals)
		.where(and(eq(plannedMeals.id, id), eq(plannedMeals.userId, userId)));
	return row;
};

// The meal that cooked the leftovers may be gone by the time an offline edit arrives:
// then this one cooks for itself. So does one that is another dish.
const existingLeftoverSource = async (
	db: TxOrDb,
	userId: string,
	leftoverOfId: string | null | undefined,
	ownId: string | undefined,
	dish: Dish
): Promise<string | null> => {
	if (!leftoverOfId) return null;
	const seen = new Set<string>();
	let cook = await findDish(db, userId, leftoverOfId);
	while (cook?.leftoverOfId && !seen.has(cook.id)) {
		seen.add(cook.id);
		cook = await findDish(db, userId, cook.leftoverOfId);
	}
	if (!cook || cook.id === ownId || !sameDish(cook, dish)) return null;
	return (cook.quickName ?? null) === (dish.quickName ?? null) ? cook.id : null;
};

/** A meal that became another dish no longer cooks for the ones that ate its leftovers. */
const unlinkLeftovers = (db: TxOrDb, userId: string, id: string) =>
	db
		.update(plannedMeals)
		.set({ leftoverOfId: null, updatedAt: new Date() })
		.where(and(eq(plannedMeals.leftoverOfId, id), eq(plannedMeals.userId, userId)));

type PlannedMealData = z.output<typeof plannedMealUpsertSchema>;

const writePlannedMeal = async (
	db: TxOrDb,
	userId: string,
	data: PlannedMealData,
	clientEditedAt?: Date | null
): Promise<string | null> => {
	await assertPlannable(db, userId, data);
	const previous = data.id ? await findDish(db, userId, data.id) : undefined;
	const stamp = lwwStamp(clientEditedAt);
	const source = sourcePatch(data);
	const dish = {
		foodId: source.foodId ?? null,
		recipeId: source.recipeId ?? null,
		quickName: source.quickName ?? null
	};
	const values = {
		userId,
		...dish,
		quickCalories: source.quickCalories ?? null,
		quickProtein: source.quickProtein ?? null,
		quickCarbs: source.quickCarbs ?? null,
		quickFat: source.quickFat ?? null,
		quickFiber: source.quickFiber ?? null,
		date: data.date,
		mealType: data.mealType,
		servings: data.servings,
		people: data.people,
		cookedServings: data.cookedServings ?? null,
		leftoverOfId: await existingLeftoverSource(db, userId, data.leftoverOfId, data.id, dish),
		updatedAt: stamp
	};
	const [row] = await db
		.insert(plannedMeals)
		.values({ ...values, ...(data.id ? { id: data.id } : {}), createdAt: stamp })
		.onConflictDoUpdate({
			target: plannedMeals.id,
			set: values,
			setWhere: and(
				eq(plannedMeals.userId, userId),
				lwwGuard(plannedMeals.updatedAt, clientEditedAt)
			)
		})
		.returning({ id: plannedMeals.id });
	if (row && previous && !sameDish(previous, dish)) await unlinkLeftovers(db, userId, row.id);
	return row?.id ?? null;
};

/**
 * Creates or replaces a planned meal. Clients mint the id, so a retried upload
 * lands on the same row, and the row of another user is never touched.
 */
export const upsertPlannedMeal = (
	userId: string,
	payload: unknown,
	clientEditedAt?: Date | null
): Promise<Result<PlannedMealView | null>> =>
	withValidation(plannedMealUpsertSchema, payload, async (data) => {
		const id = await getDB().transaction((tx) =>
			writePlannedMeal(tx, userId, data, clientEditedAt)
		);
		return id ? getPlannedMeal(userId, id) : null;
	});

export const MAX_MEALS_PER_PLAN = 50;

const plannedMealsSchema = z.object({
	meals: z.array(plannedMealUpsertSchema).min(1).max(MAX_MEALS_PER_PLAN)
});

/** Plans several meals at once: all of them or none. */
export const planMeals = (userId: string, meals: unknown[]): Promise<Result<PlannedMealView[]>> =>
	withValidation(plannedMealsSchema, { meals }, (data) =>
		getDB().transaction(async (tx) => {
			const ids = ascendingIds(data.meals.length);
			for (const [index, meal] of data.meals.entries()) {
				try {
					const fields = { ...meal, id: ids[index] };
					if (fields.leftoverOfId && !(await findDish(tx, userId, fields.leftoverOfId))) {
						throw new ApiError(404, 'Planned meal of leftoverOfId not found');
					}
					await writePlannedMeal(tx, userId, fields);
				} catch (error) {
					if (!(error instanceof ApiError)) throw error;
					throw new ApiError(error.status, `meals[${index}]: ${error.message}`);
				}
			}
			return selectPlannedMeals(tx, userId, inArray(plannedMeals.id, ids));
		})
	);

export const updatePlannedMeal = (
	userId: string,
	id: string,
	payload: unknown,
	clientEditedAt?: Date | null
): Promise<Result<PlannedMealView | null>> =>
	withValidation(plannedMealUpdateSchema, payload, async (data) => {
		const updated = await getDB().transaction(async (tx) => {
			await assertPlannable(tx, userId, data);
			const previous = await findDish(tx, userId, id);
			if (!previous) return false;
			const source = sourcePatch(data);
			const dish = { ...previous, ...source };
			const swapped = !sameDish(previous, dish);
			const leftoverOfId = swapped ? (data.leftoverOfId ?? null) : data.leftoverOfId;
			const [row] = await tx
				.update(plannedMeals)
				.set({
					...source,
					date: data.date,
					mealType: data.mealType,
					servings: data.servings,
					people: data.people,
					cookedServings: swapped ? (data.cookedServings ?? null) : data.cookedServings,
					...(leftoverOfId === undefined
						? {}
						: {
								leftoverOfId: await existingLeftoverSource(tx, userId, leftoverOfId, id, dish)
							}),
					updatedAt: lwwStamp(clientEditedAt)
				})
				.where(
					and(
						eq(plannedMeals.id, id),
						eq(plannedMeals.userId, userId),
						lwwGuard(plannedMeals.updatedAt, clientEditedAt)
					)
				)
				.returning({ id: plannedMeals.id });
			if (row && swapped) await unlinkLeftovers(tx, userId, id);
			return !!row;
		});
		return updated ? getPlannedMeal(userId, id) : null;
	});

export const deletePlannedMeal = async (userId: string, id: string): Promise<boolean> => {
	const [deleted] = await getDB()
		.delete(plannedMeals)
		.where(and(eq(plannedMeals.id, id), eq(plannedMeals.userId, userId)))
		.returning({ id: plannedMeals.id });
	return !!deleted;
};
