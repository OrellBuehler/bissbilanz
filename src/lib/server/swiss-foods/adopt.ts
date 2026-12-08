import { and, eq, sql } from 'drizzle-orm';
import { pickNonNullNutrients } from '$lib/nutrients';
import { getDB } from '$lib/server/db';
import { pgConstraintName } from '$lib/server/errors';
import type { TxOrDb } from '$lib/server/ownership';
import { foodColumnsWithLabels } from '$lib/server/food-labels';
import { createFood, type FoodWithLabels } from '$lib/server/foods';
import { foods, swissFoodMatches } from '$lib/server/schema';
import type { Result } from '$lib/server/types';
import { roundNutrition } from '$lib/utils/round-nutrition';
import { toSwissFoodProduct, type StoredSwissFood } from './index';

const MATCH_FOOD_FK = 'swiss_food_matches_food_id_foods_id_fk';

/**
 * Records that a food was compared with the Swiss database, and which food it
 * took values from. False when the food was deleted in the meantime.
 */
export async function recordSwissMatch(
	foodId: string,
	swissFoodId: number | null,
	db: TxOrDb = getDB()
): Promise<boolean> {
	try {
		await db
			.insert(swissFoodMatches)
			.values({ foodId, swissFoodId })
			.onConflictDoUpdate({
				target: swissFoodMatches.foodId,
				set: { swissFoodId, checkedAt: sql`now()` }
			});
		return true;
	} catch (error) {
		if (pgConstraintName(error) === MATCH_FOOD_FK) return false;
		throw error;
	}
}

export type AdoptedSwissFood = { food: FoodWithLabels; created: boolean };

/**
 * Copies a Swiss food into the user's foods: per 100 g, with the source as its
 * brand. Adopting the same food again returns the copy the user already has.
 */
export async function adoptSwissFood(
	userId: string,
	record: StoredSwissFood
): Promise<Result<AdoptedSwissFood>> {
	const product = toSwissFoodProduct(record);
	const [existing] = await getDB()
		.select(foodColumnsWithLabels)
		.from(foods)
		.where(
			and(
				eq(foods.userId, userId),
				eq(foods.kind, 'food'),
				eq(foods.name, product.name),
				eq(foods.brand, product.brand)
			)
		)
		.limit(1);
	if (existing) return { success: true, data: { food: roundNutrition(existing), created: false } };

	const result = await createFood(userId, {
		name: product.name,
		brand: product.brand,
		servingSize: product.servingSize,
		servingUnit: product.servingUnit,
		calories: product.calories,
		protein: product.protein,
		carbs: product.carbs,
		fat: product.fat,
		fiber: product.fiber,
		...pickNonNullNutrients(product)
	});
	if (!result.success) return result;
	await recordSwissMatch(result.data.id, record.foodId);
	return { success: true, data: { food: result.data, created: true } };
}
