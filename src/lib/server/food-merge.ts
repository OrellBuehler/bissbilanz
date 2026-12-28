import { getDB } from '$lib/server/db';
import {
	foods,
	foodEntries,
	recipeIngredients,
	recipes,
	foodLabels,
	plannedMeals,
	supplements,
	supplementIngredients
} from '$lib/server/schema';
import type { NewFoodLabel } from '$lib/server/schema';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { ApiError } from '$lib/server/errors';
import { ALL_NUTRIENT_KEYS } from '$lib/nutrients';
import { roundNutrition } from '$lib/utils/round-nutrition';
import type { Result } from '$lib/server/types';
import { unlinkUploads } from '$lib/server/images';
import { foodColumnsWithLabels } from '$lib/server/food-labels';
import type { FoodWithLabels } from '$lib/server/foods';
import { convertQuantityForMacros, isSameUnitDimension, unitConversionFactor } from '$lib/units';

type Food = typeof foods.$inferSelect;

/**
 * Fields that are allowed in merge overrides. Excludes id/userId/timestamps and
 * the structural fields a user shouldn't change via merge (servingSize/servingUnit
 * are kept since the keeper's serving defines macro semantics — overrides go
 * through normal validation in the route).
 */
const MERGEABLE_FIELDS = [
	'name',
	'brand',
	'servingSize',
	'servingUnit',
	'calories',
	'protein',
	'carbs',
	'fat',
	'fiber',
	...ALL_NUTRIENT_KEYS,
	'barcode',
	'isFavorite',
	'rating',
	'ratingNote',
	'nutriScore',
	'novaGroup',
	'additives',
	'ingredientsText',
	'imageUrl'
] as const;

export type MergeableField = (typeof MERGEABLE_FIELDS)[number];

const MERGEABLE_FIELD_SET = new Set<string>(MERGEABLE_FIELDS);

/** A field value is "empty" (eligible for source backfill) if it's nullish or an empty string/array. */
function isEmpty(value: unknown): boolean {
	if (value === null || value === undefined) return true;
	if (typeof value === 'string' && value.trim() === '') return true;
	if (Array.isArray(value) && value.length === 0) return true;
	return false;
}

/**
 * Compute the merged record for one keeper + one source.
 *
 * Rules:
 *   - For each mergeable field: keep keeper's value unless empty, then take source's
 *   - isFavorite: OR (favoriting is intent, not data)
 *   - rating and ratingNote belong together: both come from the same food
 *   - Required scalar fields (servingSize, calories, etc.) are always set on the
 *     keeper, so source can never backfill them — kept here for symmetry/overrides
 */
export function computeMergedFood(keeper: Food, source: Food): Partial<Food> {
	const merged: Record<string, unknown> = {};
	const verdictFrom = isEmpty(keeper.rating) && isEmpty(keeper.ratingNote) ? source : keeper;
	for (const field of MERGEABLE_FIELDS) {
		const k = (keeper as Record<string, unknown>)[field];
		const s = (source as Record<string, unknown>)[field];
		if (field === 'isFavorite') {
			merged[field] = Boolean(k) || Boolean(s);
		} else if (field === 'rating' || field === 'ratingNote') {
			merged[field] = verdictFrom[field] ?? null;
		} else if (isEmpty(k) && !isEmpty(s)) {
			merged[field] = s;
		} else {
			merged[field] = k;
		}
	}
	return merged as Partial<Food>;
}

/**
 * Apply user-provided overrides on top of the auto-merged record.
 * Only whitelisted fields are applied; unknown keys are silently ignored.
 */
export function applyOverrides(
	merged: Partial<Food>,
	overrides: Record<string, unknown> | undefined
): Partial<Food> {
	if (!overrides) return merged;
	const result: Record<string, unknown> = { ...merged };
	for (const [key, value] of Object.entries(overrides)) {
		if (!MERGEABLE_FIELD_SET.has(key)) continue;
		result[key] = value;
	}
	return result as Partial<Food>;
}

export type ServingOf = Pick<Food, 'servingSize' | 'servingUnit'>;

/**
 * Multiplier for a diary entry's (or supplement ingredient's) `servings` when
 * it moves from `source` to `keeper`, so the logged amount stays the same.
 * Serving sizes are compared in base units (1 kg vs 100 g is a factor of 10).
 * Across dimensions (mass vs. volume) there is no density to convert with, so
 * the plain size ratio is used.
 */
export function servingsRescaleFactor(source: ServingOf, keeper: ServingOf): number {
	if (!(keeper.servingSize > 0)) return 1;
	const unitFactor = unitConversionFactor(source.servingUnit, keeper.servingUnit) ?? 1;
	return (source.servingSize * unitFactor) / keeper.servingSize;
}

/**
 * The quantity/unit a recipe ingredient needs once it points at `keeper`.
 * Ingredients already measured in the keeper's dimension keep their values;
 * the macro math converts units on read. Otherwise (mass vs. volume merge)
 * the amount is re-expressed in the keeper's serving unit, keeping the same
 * number of servings so the recipe's macros don't change.
 */
export function rescaleIngredient(
	ingredient: Pick<typeof recipeIngredients.$inferSelect, 'quantity' | 'servingUnit'>,
	source: ServingOf,
	keeper: ServingOf
): { quantity: number; servingUnit: Food['servingUnit'] } {
	if (
		isSameUnitDimension(ingredient.servingUnit, keeper.servingUnit) ||
		!(source.servingSize > 0) ||
		!(keeper.servingSize > 0)
	) {
		return { quantity: ingredient.quantity, servingUnit: ingredient.servingUnit };
	}
	const inSourceUnit = convertQuantityForMacros(
		ingredient.quantity,
		ingredient.servingUnit,
		source.servingUnit
	);
	return {
		quantity: (inSourceUnit / source.servingSize) * keeper.servingSize,
		servingUnit: keeper.servingUnit
	};
}

export type MergeFoodsInput = {
	keeperId: string;
	sourceIds: string[];
	overrides?: Record<string, unknown>;
};

/**
 * Merge one or more source foods into a keeper food.
 *
 * Atomic: all FK rewrites + source deletion + keeper update happen in a single
 * transaction. On any failure the database is left untouched.
 *
 * Auto-fill rule: keeper wins; source fills empty fields (see computeMergedFood).
 * Overrides win over both.
 *
 * Cross-table updates:
 *   - food_entries.food_id rows pointing at sources are re-pointed to keeper,
 *     rescaling `servings` so historical macros stay invariant
 *   - supplement_ingredients.food_id rows pointing at sources are re-pointed to
 *     keeper, rescaled the same way (servings is a serving count like food_entries,
 *     not an absolute quantity)
 *   - recipe_ingredients.food_id rows pointing at sources are re-pointed to keeper;
 *     quantity/unit are only rewritten when the keeper's serving unit is in a
 *     different dimension than the ingredient's
 *   - food_labels on sources are unioned onto the keeper (skipping labels the
 *     keeper already has) before the source rows — and their cascade-deleted
 *     labels — are gone
 *   - source food rows are deleted
 *
 * Ordering note: sources are deleted BEFORE the keeper is updated to avoid the
 * partial-unique (user_id, barcode) index conflicting when the keeper adopts a
 * source's barcode. Every source-row read (labels, entries, ingredients) happens
 * before that delete, since food_labels cascade-deletes with the food row and
 * food_entries/supplement_ingredients would otherwise FK-restrict the delete.
 */
export async function mergeFoods(
	userId: string,
	input: MergeFoodsInput
): Promise<Result<FoodWithLabels>> {
	const { keeperId, sourceIds, overrides } = input;

	if (sourceIds.length === 0) {
		return { success: false, error: new ApiError(400, 'At least one source food is required') };
	}
	if (sourceIds.includes(keeperId)) {
		return {
			success: false,
			error: new ApiError(400, 'A food cannot be merged with itself')
		};
	}
	const uniqueSources = Array.from(new Set(sourceIds));

	const db = getDB();
	try {
		const result = await db.transaction(async (tx) => {
			const allIds = [keeperId, ...uniqueSources];
			const rows = await tx
				.select()
				.from(foods)
				.where(and(eq(foods.userId, userId), inArray(foods.id, allIds)));

			if (rows.length !== allIds.length) {
				throw new ApiError(404, 'One or more foods not found');
			}

			const keeper = rows.find((r) => r.id === keeperId);
			if (!keeper) {
				throw new ApiError(404, 'Keeper food not found');
			}
			const sources = uniqueSources
				.map((id) => rows.find((r) => r.id === id))
				.filter((r): r is Food => r !== undefined);

			let merged: Partial<Food> = computeMergedFood(keeper, sources[0]);
			for (let i = 1; i < sources.length; i++) {
				merged = computeMergedFood({ ...keeper, ...merged } as Food, sources[i]);
			}
			merged = applyOverrides(merged, overrides);

			// Re-point entries (and supplement ingredients, which reference foods by
			// serving count the same way) to the keeper, rescaling `servings` so the
			// logged amount — and therefore historical macros — is preserved when
			// source and keeper define different serving sizes. Macros are
			// per-serving × servings, and the keeper's servingSize wins the merge,
			// so without this the past days'/supplements' totals would silently change.
			for (const source of sources) {
				const factor = servingsRescaleFactor(source, keeper);
				await tx
					.update(foodEntries)
					.set({ foodId: keeperId, servings: sql`${foodEntries.servings} * ${factor}` })
					.where(and(eq(foodEntries.userId, userId), eq(foodEntries.foodId, source.id)));

				await tx
					.update(plannedMeals)
					.set({
						foodId: keeperId,
						servings: sql`${plannedMeals.servings} * ${factor}`,
						cookedServings: sql`${plannedMeals.cookedServings} * ${factor}`
					})
					.where(and(eq(plannedMeals.userId, userId), eq(plannedMeals.foodId, source.id)));

				// Scope to the user's supplements — supplement_ingredients has no
				// user_id column. foodId has an onDelete: 'restrict' FK, so this must
				// run before the source is deleted below.
				await tx
					.update(supplementIngredients)
					.set({
						foodId: keeperId,
						servings: sql`${supplementIngredients.servings} * ${factor}`
					})
					.where(
						and(
							eq(supplementIngredients.foodId, source.id),
							inArray(
								supplementIngredients.supplementId,
								tx
									.select({ id: supplements.id })
									.from(supplements)
									.where(eq(supplements.userId, userId))
							)
						)
					);
			}

			// Recipe ingredients store an absolute quantity + unit that is converted
			// against the food's serving unit at read time, so they only change when
			// the keeper's unit is in a different dimension (see rescaleIngredient).
			// Scope to the user's recipes — recipe_ingredients has no user_id column.
			const userRecipeIds = tx
				.select({ id: recipes.id })
				.from(recipes)
				.where(eq(recipes.userId, userId));
			for (const source of sources) {
				const ingredients = await tx
					.select()
					.from(recipeIngredients)
					.where(
						and(
							eq(recipeIngredients.foodId, source.id),
							inArray(recipeIngredients.recipeId, userRecipeIds)
						)
					);
				for (const ingredient of ingredients) {
					await tx
						.update(recipeIngredients)
						.set({ foodId: keeperId, ...rescaleIngredient(ingredient, source, keeper) })
						.where(eq(recipeIngredients.id, ingredient.id));
				}
			}

			// Union food_labels onto the keeper: adopt any source label the keeper
			// doesn't already carry. food_labels.food_id cascade-deletes with the
			// food row, so this has to run before the delete below or the sources'
			// labels are gone for good instead of merged.
			const keeperLabelRows = await tx
				.select({ label: foodLabels.label })
				.from(foodLabels)
				.where(eq(foodLabels.foodId, keeperId));
			const haveLabels = new Set(keeperLabelRows.map((l) => l.label));

			const sourceLabelRows = await tx
				.select()
				.from(foodLabels)
				.where(inArray(foodLabels.foodId, uniqueSources));

			const labelsToInsert: NewFoodLabel[] = [];
			for (const row of sourceLabelRows) {
				if (haveLabels.has(row.label)) continue;
				haveLabels.add(row.label);
				labelsToInsert.push({
					foodId: keeperId,
					userId,
					label: row.label,
					source: row.source,
					confidence: row.confidence
				});
			}
			if (labelsToInsert.length > 0) {
				await tx.insert(foodLabels).values(labelsToInsert);
			}

			await tx.delete(foods).where(and(eq(foods.userId, userId), inArray(foods.id, uniqueSources)));

			const [updated] = await tx
				.update(foods)
				.set({ ...merged, updatedAt: new Date() })
				.where(and(eq(foods.id, keeperId), eq(foods.userId, userId)))
				.returning(foodColumnsWithLabels);

			if (!updated) {
				throw new ApiError(500, 'Failed to update keeper food after merge');
			}

			// Source rows are gone and the keeper may have adopted a different
			// image (from a source, or from an override), so every image the merge
			// dropped is now unreferenced. Collect here, unlink after the commit.
			const orphaned = [
				...sources.map((source) => source.imageUrl),
				keeper.imageUrl === updated.imageUrl ? null : keeper.imageUrl
			].filter((url) => url !== updated.imageUrl);

			return { updated, orphaned };
		});

		await unlinkUploads(result.orphaned, userId);

		return { success: true, data: roundNutrition(result.updated) };
	} catch (error) {
		if (error instanceof ApiError) return { success: false, error };
		return { success: false, error: error as Error };
	}
}
