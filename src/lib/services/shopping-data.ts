import { db } from '$lib/db';
import type { PlanFood, PlannedMeal, PlanRecipe } from '$lib/meal-plan/types';
import { foodService } from './food-service.svelte';
import { recipeService } from './recipe-service.svelte';
import { pendingIdsFor } from '$lib/stores/offline-queue';

export type ShoppingData = {
	foods: PlanFood[];
	recipes: PlanRecipe[];
	/** Names of what could be read neither from the server nor from the cache. */
	missing: string[];
};

/**
 * The recipes and foods the planned meals need. Recipes are reloaded where possible,
 * as the cache only holds the ingredients of the ones opened before; `missingOnly`
 * reloads only those without any.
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
	for (const [id, name] of recipeNames) {
		const cached =
			missingOnly && (await db.recipeIngredients.where('recipeId').equals(id).count()) > 0;
		if (navigator.onLine && !pending.has(id) && !cached) await recipeService.refreshById(id);
		const recipe = await db.recipes.get(id);
		const ingredients = await db.recipeIngredients.where('recipeId').equals(id).toArray();
		if (!recipe || ingredients.length === 0) {
			missing.add(name);
			continue;
		}
		recipes.push({ id, name: recipe.name, totalServings: recipe.totalServings, ingredients });
		for (const ingredient of ingredients) {
			if (!foodIds.has(ingredient.foodId)) foodIds.set(ingredient.foodId, name);
		}
	}

	const foods: PlanFood[] = [];
	for (const [id, neededFor] of foodIds) {
		let food = await db.foods.get(id);
		if (!food && navigator.onLine) {
			await foodService.refreshById(id);
			food = await db.foods.get(id);
		}
		if (!food) {
			missing.add(neededFor);
			continue;
		}
		const { name, brand, servingSize, servingUnit, labels } = food;
		foods.push({ id, name, brand, servingSize, servingUnit, labels: labels ?? [] });
	}
	return { foods, recipes, missing: [...missing] };
}
