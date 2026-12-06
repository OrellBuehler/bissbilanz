import { formatGrams, formatNumber } from '$lib/utils/number';
import type { DexieFood, DexieRecipe } from '$lib/db/types';
import { cookedWeightServingSize } from '$lib/utils/recipe-yield';

/** A row in the Log food sheet: a food, a recipe or an online hit not saved yet. */
export type LogFoodItem = {
	key: string;
	kind: 'food' | 'recipe' | 'catalog' | 'off';
	id: string;
	name: string;
	brand: string | null;
	/** Per serving; null when unknown (online hits). */
	calories: number | null;
	protein: number | null;
	carbs: number | null;
	fat: number | null;
	fiber: number | null;
	servingSize: number | null;
	servingUnit: string | null;
	/** Amount last logged (Recent tab), used to prefill the stepper. */
	lastServings?: number;
	/** Online hits: where the product comes from ("OFF", catalog name). */
	source?: string;
};

export const foodItem = (food: DexieFood, lastServings?: number): LogFoodItem => ({
	key: `food:${food.id}`,
	kind: 'food',
	id: food.id,
	name: food.name,
	brand: food.brand,
	calories: food.calories,
	protein: food.protein,
	carbs: food.carbs,
	fat: food.fat,
	fiber: food.fiber,
	servingSize: food.servingSize,
	servingUnit: food.servingUnit,
	lastServings
});

/** Recipes are cached with whole-recipe totals; a row shows one serving. */
export const recipeItem = (recipe: DexieRecipe): LogFoodItem => {
	const per = recipe.totalServings > 0 ? 1 / recipe.totalServings : 1;
	const servingSize = cookedWeightServingSize(recipe.cookedWeight, recipe.totalServings);
	return {
		key: `recipe:${recipe.id}`,
		kind: 'recipe',
		id: recipe.id,
		name: recipe.name,
		brand: null,
		calories: recipe.calories == null ? null : recipe.calories * per,
		protein: recipe.protein == null ? null : recipe.protein * per,
		carbs: recipe.carbs == null ? null : recipe.carbs * per,
		fat: recipe.fat == null ? null : recipe.fat * per,
		fiber: recipe.fiber == null ? null : recipe.fiber * per,
		servingSize: servingSize ?? null,
		servingUnit: servingSize ? 'g' : null
	};
};

const round1 = (v: number) => Math.round(v * 10) / 10;

/** "225 g" for 1.5 servings of 150 g; "1.5 ×" when the serving has no size. */
export const amountLabel = (item: LogFoodItem, servings: number): string => {
	if (item.servingSize && item.servingUnit) {
		return `${formatGrams(round1(servings * item.servingSize))} ${item.servingUnit}`;
	}
	return `${formatNumber(round1(servings))} ×`;
};

/** "Alpenhof · 150 g": brand and serving, the expanded row's second line. */
export const servingCaption = (item: LogFoodItem): string =>
	[
		item.brand,
		item.servingSize && item.servingUnit
			? `${formatGrams(item.servingSize)} ${item.servingUnit}`
			: null
	]
		.filter(Boolean)
		.join(' · ');

/** The entry logging `servings` of a food or recipe row into a meal of a day. */
export const entryRequest = (
	item: Pick<LogFoodItem, 'kind' | 'id'>,
	target: { mealType: string; date: string; servings: number; eatenAt?: string }
) => ({
	...(item.kind === 'recipe' ? { recipeId: item.id } : { foodId: item.id }),
	mealType: target.mealType,
	servings: target.servings,
	date: target.date,
	eatenAt: target.eatenAt
});
