import { db } from '$lib/db';
import type { PlanFood, PlannedMeal, PlanRecipe } from '$lib/meal-plan/types';
import { foodService } from './food-service.svelte';
import { recipeService } from './recipe-service.svelte';
import { pendingIdsFor } from '$lib/stores/offline-queue';

const PARALLEL = 4;

async function inBatches<T>(items: T[], task: (item: T) => Promise<unknown>): Promise<void> {
	for (let start = 0; start < items.length; start += PARALLEL) {
		await Promise.all(items.slice(start, start + PARALLEL).map(task));
	}
}

export type ShoppingData = {
	foods: PlanFood[];
	recipes: PlanRecipe[];
	/** Names of what could be read neither from the server nor from the cache. */
	missing: string[];
};

/**
 * The recipes and foods the planned meals need. Recipes are reloaded where possible,
 * as the cache only holds the ingredients of the ones opened before; `missingOnly`
 * reloads only those without any or changed since they were fetched.
 */
export async function loadShoppingData(
	meals: Pick<PlannedMeal, 'foodId' | 'recipeId' | 'name'>[],
	{ missingOnly = false } = {}
): Promise<ShoppingData> {
	const missing = new Set<string>();
	const recipes: PlanRecipe[] = [];
	const foodIds = new Map<string, string>();
	const recipeNames = new Map<string, string>();
	for (const meal of meals) {
		if (meal.foodId) foodIds.set(meal.foodId, meal.name);
		if (meal.recipeId) recipeNames.set(meal.recipeId, meal.name);
	}

	const pending = await pendingIdsFor('recipes');
	const ingredientsOf = (id: string) => db.recipeIngredients.where('recipeId').equals(id).toArray();
	const wanted = [...recipeNames];
	await inBatches(wanted, async ([id]) => {
		if (!navigator.onLine || pending.has(id)) return;
		if (missingOnly) {
			const cached = await ingredientsOf(id);
			const updatedAt = (await db.recipes.get(id))?.updatedAt;
			if (cached.length > 0 && cached.every((row) => row.recipeUpdatedAt === updatedAt)) return;
		}
		await recipeService.refreshById(id);
	});
	for (const [id, name] of wanted) {
		const recipe = await db.recipes.get(id);
		const ingredients = await ingredientsOf(id);
		if (!recipe || ingredients.length === 0) {
			missing.add(name);
			continue;
		}
		recipes.push({ id, name: recipe.name, totalServings: recipe.totalServings, ingredients });
		for (const ingredient of ingredients) {
			if (!foodIds.has(ingredient.foodId)) foodIds.set(ingredient.foodId, name);
		}
	}

	const ids = [...foodIds.keys()];
	const cachedFoods = await db.foods.bulkGet(ids);
	if (navigator.onLine) {
		await inBatches(
			ids.filter((_, index) => !cachedFoods[index]),
			(id) => foodService.refreshById(id)
		);
	}

	const foods: PlanFood[] = [];
	for (const [index, food] of (await db.foods.bulkGet(ids)).entries()) {
		if (!food) {
			missing.add(foodIds.get(ids[index])!);
			continue;
		}
		const { id, name, brand, servingSize, servingUnit, labels } = food;
		foods.push({ id, name, brand, servingSize, servingUnit, labels: labels ?? [] });
	}
	return { foods, recipes, missing: [...missing] };
}
