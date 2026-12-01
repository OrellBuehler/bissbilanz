type RecipeTotals = {
	totalServings: number;
	calories: number | null;
	protein: number | null;
	carbs: number | null;
	fat: number | null;
	fiber: number | null;
};

export type ServingMacros = {
	calories: number;
	protein: number;
	carbs: number;
	fat: number;
	fiber: number;
};

/**
 * One serving of a recipe. Recipes are cached with whole-recipe totals; every
 * list and picker row shows (and logs) a single serving, as on mobile.
 */
export const perServing = (recipe: RecipeTotals): ServingMacros => {
	const n = recipe.totalServings > 0 ? recipe.totalServings : 1;
	return {
		calories: (recipe.calories ?? 0) / n,
		protein: (recipe.protein ?? 0) / n,
		carbs: (recipe.carbs ?? 0) / n,
		fat: (recipe.fat ?? 0) / n,
		fiber: (recipe.fiber ?? 0) / n
	};
};
