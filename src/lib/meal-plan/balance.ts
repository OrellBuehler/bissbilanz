import { convertQuantityForMacros, unitDimension, type ServingUnit } from '$lib/units';
import { shiftDate } from '$lib/analytics/date-utils';
import { countsAs } from './food-match';
import { weekStart } from './plan';
import type {
	BalanceGroup,
	BalanceRow,
	BalanceVerdict,
	PlanBalance,
	PlanFood,
	PlannedMeal,
	PlanRecipe
} from './types';

/**
 * The Swiss food guide for adults (FSVO and SSN, 2024) as far as a plan can be measured
 * against it: five portions of vegetables and fruit a day, legumes at least once and meat
 * at most three times a week, a small handful of nuts or seeds every day, at most one
 * portion of something sweet or salty or of a sweet drink a day.
 */
export const PRODUCE_PER_DAY = 5;
export const MEAT_PER_WEEK = 3;
export const FISH_PER_WEEK = 2;
export const SWEETS_PER_DAY = 1;
export const PRODUCE_PORTION = 120;
export const NUTS_PORTION = 15;
export const SNACK_PORTION = 20;
export const SWEET_DRINK_PORTION = 200;
/** Less than this of an ingredient (a spoon of fish sauce) does not make it a fish dish. */
export const MIN_PART_GRAMS = 20;

const GROUPS: BalanceGroup[] = ['produce', 'legumes', 'meat', 'fish', 'nuts', 'sweets'];

type Part = { food: PlanFood; amount: number; liquid: boolean; servings: number; whole: boolean };

const round1 = (value: number) => Math.round(value * 10) / 10;

const isLiquid = (unit: string) => unitDimension(unit as ServingUnit) !== 'mass';

const amountOf = (quantity: number, unit: string) =>
	convertQuantityForMacros(quantity, unit as ServingUnit, isLiquid(unit) ? 'ml' : 'g');

type Lookup = { foods: Map<string, PlanFood>; recipes: Map<string, PlanRecipe> };

export const planLookup = (foods: PlanFood[], recipes: PlanRecipe[]): Lookup => ({
	foods: new Map(foods.map((food) => [food.id, food])),
	recipes: new Map(recipes.map((recipe) => [recipe.id, recipe]))
});

const partsOf = (
	meal: Pick<PlannedMeal, 'foodId' | 'recipeId' | 'servings'>,
	{ foods, recipes }: Lookup
): Part[] => {
	const food = meal.foodId === null ? undefined : foods.get(meal.foodId);
	if (food) {
		const amount = amountOf(food.servingSize, food.servingUnit) * meal.servings;
		return [
			{ food, amount, liquid: isLiquid(food.servingUnit), servings: meal.servings, whole: true }
		];
	}
	const recipe = meal.recipeId === null ? undefined : recipes.get(meal.recipeId);
	if (!recipe || !(recipe.totalServings > 0)) return [];
	return recipe.ingredients.flatMap((ingredient) => {
		const ofFood = foods.get(ingredient.foodId);
		if (!ofFood) return [];
		const share = meal.servings / recipe.totalServings;
		const amount = amountOf(ingredient.quantity, ingredient.servingUnit) * share;
		return [
			{ food: ofFood, amount, liquid: isLiquid(ingredient.servingUnit), servings: 1, whole: false }
		];
	});
};

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** How much of a group a meal has: portions, but 1 or 0 for `legumes`, `meat` and `fish`. */
const amountIn = (group: BalanceGroup, parts: Part[]): number => {
	const counted = parts.filter((part) => countsAs(part.food, group));
	switch (group) {
		case 'produce':
			return sum(
				counted.map((part) =>
					part.whole && countsAs(part.food, 'dish') ? part.servings : part.amount / PRODUCE_PORTION
				)
			);
		case 'sweets':
			return sum(
				counted.map((part) => part.amount / (part.liquid ? SWEET_DRINK_PORTION : SNACK_PORTION))
			);
		case 'nuts':
			return sum(counted.map((part) => part.amount / NUTS_PORTION));
		default:
			return counted.some((part) => part.whole || part.amount >= MIN_PART_GRAMS) ? 1 : 0;
	}
};

export const groupAmounts = (
	meal: Pick<PlannedMeal, 'foodId' | 'recipeId' | 'servings'>,
	lookup: Lookup
): Record<BalanceGroup, number> | null => {
	const parts = partsOf(meal, lookup);
	if (parts.length === 0) return null;
	return Object.fromEntries(GROUPS.map((group) => [group, amountIn(group, parts)])) as Record<
		BalanceGroup,
		number
	>;
};

const verdictOf = (group: BalanceGroup, value: number, days: number): BalanceVerdict => {
	switch (group) {
		case 'produce':
			return value >= PRODUCE_PER_DAY ? 'met' : 'below';
		case 'legumes':
			return value >= 1 ? 'met' : 'below';
		case 'meat':
			return value <= MEAT_PER_WEEK ? 'met' : 'above';
		case 'fish':
			return value < 1 ? 'below' : value <= FISH_PER_WEEK ? 'met' : 'above';
		case 'nuts':
			return value >= days ? 'met' : 'below';
		case 'sweets':
			return value <= SWEETS_PER_DAY ? 'met' : 'above';
	}
};

/** How the week of `date` compares with the Swiss food guide, from labels and ingredients. */
export const planBalance = (input: {
	meals: PlannedMeal[];
	date: string;
	foods: PlanFood[];
	recipes: PlanRecipe[];
}): PlanBalance => {
	const start = weekStart(input.date);
	const end = shiftDate(start, 6);
	const lookup = planLookup(input.foods, input.recipes);
	const meals = input.meals.filter((meal) => meal.date >= start && meal.date <= end);
	const counted = meals.flatMap((meal) => {
		const amounts = groupAmounts(meal, lookup);
		return amounts ? [{ date: meal.date, slot: `${meal.date}|${meal.mealType}`, amounts }] : [];
	});
	const days = new Set(counted.map((meal) => meal.date)).size;
	if (days === 0) return { days, uncounted: meals.length, groups: [], met: 0 };

	const total = (group: BalanceGroup, by: 'date' | 'slot') => {
		const totals = new Map<string, number>();
		for (const meal of counted) {
			totals.set(meal[by], (totals.get(meal[by]) ?? 0) + meal.amounts[group]);
		}
		return [...totals.values()];
	};
	const valueOf = (group: BalanceGroup): number => {
		switch (group) {
			case 'produce':
			case 'sweets':
				return round1(sum(total(group, 'date')) / days);
			case 'nuts':
				return total(group, 'date').filter((portions) => round1(portions) >= 1).length;
			default:
				return total(group, 'slot').filter((meals) => meals > 0).length;
		}
	};

	const groups: BalanceRow[] = GROUPS.map((group) => {
		const value = valueOf(group);
		return { group, value, verdict: verdictOf(group, value, days) };
	});
	return {
		days,
		uncounted: meals.length - counted.length,
		groups,
		met: groups.filter((row) => row.verdict === 'met').length
	};
};
