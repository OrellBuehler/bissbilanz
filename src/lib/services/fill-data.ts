import * as Sentry from '@sentry/sveltekit';
import { api } from '$lib/api/client';
import { db } from '$lib/db';
import {
	FILL_HISTORY_DAYS,
	fillCandidates,
	type FillHistoryEntry,
	type FillPoolItem
} from '$lib/meal-plan/fill';
import type { PlanFood, PlannedMeal, PlanRecipe } from '$lib/meal-plan/types';
import { shiftDate } from '$lib/utils/dates';
import { loadShoppingData } from './shopping-data';

export type FillData = {
	items: FillPoolItem[];
	history: FillHistoryEntry[];
	foods: PlanFood[];
	recipes: PlanRecipe[];
};

type DiaryRow = {
	foodId: string | null;
	recipeId: string | null;
	supplementId?: string | null;
	date: string;
	mealType: string;
	servings: number;
	calories: number | null;
};

/** The diary of the range: the server's where it can be asked, else what is cached. */
async function diary(from: string, to: string): Promise<DiaryRow[]> {
	if (navigator.onLine) {
		try {
			const { data } = await api.GET('/api/entries/range', {
				params: { query: { startDate: from, endDate: to } }
			});
			if (data?.entries) return data.entries as DiaryRow[];
		} catch (err) {
			Sentry.captureException(err, { extra: { context: 'fill-data.diary' } });
		}
	}
	return db.foodEntries.where('date').between(from, to, true, true).toArray();
}

/** The user's own dishes, per serving. Supplements are no dishes. */
async function dishes() {
	const foods = await db.foods.toArray();
	const supplements = new Set(
		foods.filter((food) => food.kind === 'supplement').map((food) => food.id)
	);
	const items: (FillPoolItem & { foodId: string | null; recipeId: string | null })[] = [];
	for (const food of foods) {
		if (supplements.has(food.id) || !(food.calories > 0)) continue;
		const { id, name, calories, protein, rating } = food;
		items.push({
			key: `food:${id}`,
			foodId: id,
			recipeId: null,
			name,
			calories,
			protein: protein ?? 0,
			rating: rating ?? null
		});
	}
	for (const recipe of await db.recipes.toArray()) {
		const per = recipe.totalServings > 0 ? 1 / recipe.totalServings : 1;
		if (!((recipe.calories ?? 0) > 0)) continue;
		items.push({
			key: `recipe:${recipe.id}`,
			foodId: null,
			recipeId: recipe.id,
			name: recipe.name,
			calories: recipe.calories! * per,
			protein: (recipe.protein ?? 0) * per,
			rating: recipe.rating ?? null
		});
	}
	return { items, supplements };
}

/** Everything "Fill the gaps" reads beside the plan itself. */
export async function loadFillData(meals: PlannedMeal[], today: string): Promise<FillData> {
	const { items, supplements } = await dishes();
	const rows = await diary(shiftDate(today, 1 - FILL_HISTORY_DAYS), today);
	const history = rows
		.filter((row) => !row.supplementId && !(row.foodId && supplements.has(row.foodId)))
		.map((row) => ({
			key: row.foodId ? `food:${row.foodId}` : row.recipeId ? `recipe:${row.recipeId}` : null,
			date: row.date,
			mealType: row.mealType,
			servings: row.servings,
			calories: (row.calories ?? 0) * row.servings
		}));
	// Only what can be suggested or is planned has to be looked up.
	const offered = new Set(fillCandidates(today, items, history).map((item) => item.key));
	const { foods, recipes } = await loadShoppingData(
		[...meals, ...items.filter((item) => offered.has(item.key))],
		{ missingOnly: true }
	);
	return {
		items: items.map(({ foodId: _food, recipeId: _recipe, ...item }) => item),
		history,
		foods,
		recipes
	};
}
