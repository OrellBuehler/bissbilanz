import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { db } from '$lib/db';
import type { PlannedMeal } from '$lib/meal-plan/types';
import type { DexieFood, DexieRecipe } from '$lib/db/types';

const h = vi.hoisted(() => ({
	refreshRecipe: vi.fn(),
	refreshFood: vi.fn()
}));

vi.mock('$lib/services/recipe-service.svelte', () => ({
	recipeService: { refreshById: h.refreshRecipe }
}));
vi.mock('$lib/services/food-service.svelte', () => ({
	foodService: { refreshById: h.refreshFood }
}));

const { loadShoppingData } = await import('$lib/services/shopping-data');

const food = (id: string) =>
	({
		id,
		name: id,
		brand: null,
		servingSize: 100,
		servingUnit: 'g'
	}) as DexieFood;

const meal = (over: Partial<PlannedMeal>) =>
	({ name: 'Meal', foodId: null, recipeId: null, ...over }) as PlannedMeal;

beforeEach(async () => {
	vi.stubGlobal('navigator', { onLine: false });
	h.refreshRecipe.mockReset();
	h.refreshFood.mockReset();
	await Promise.all(db.tables.map((table) => table.clear()));
});

describe('loadShoppingData', () => {
	test('reads recipes, their ingredients and foods from the cache', async () => {
		await db.recipes.put({ id: 'r1', name: 'Curry', totalServings: 4 } as DexieRecipe);
		await db.recipeIngredients.put({
			id: 'ri1',
			recipeId: 'r1',
			foodId: 'f1',
			quantity: 200,
			servingUnit: 'g',
			sortOrder: 0
		} as never);
		await db.foods.bulkPut([food('f1'), food('f2')]);

		const data = await loadShoppingData([meal({ recipeId: 'r1' }), meal({ foodId: 'f2' })]);

		expect(data.missing).toEqual([]);
		expect(data.recipes.map((recipe) => recipe.id)).toEqual(['r1']);
		expect(data.foods.map((entry) => entry.id).sort()).toEqual(['f1', 'f2']);
		expect(data.foods[0].labels).toEqual([]);
		expect(h.refreshRecipe).not.toHaveBeenCalled();
	});

	test('names what it cannot read', async () => {
		const data = await loadShoppingData([
			meal({ recipeId: 'r1', name: 'Curry' }),
			meal({ foodId: 'f1', name: 'Yoghurt' })
		]);

		expect(data.missing).toEqual(['Curry', 'Yoghurt']);
		expect(h.refreshFood).not.toHaveBeenCalled();
	});

	test('online it reloads recipes and fetches foods the cache lacks', async () => {
		vi.stubGlobal('navigator', { onLine: true });
		h.refreshFood.mockImplementation(async (id: string) => db.foods.put(food(id)));

		const data = await loadShoppingData([meal({ recipeId: 'r1' }), meal({ foodId: 'f1' })]);

		expect(h.refreshRecipe).toHaveBeenCalledWith('r1');
		expect(data.foods.map((entry) => entry.id)).toEqual(['f1']);
	});

	test('reloads ingredients only when the recipe changed since they were fetched', async () => {
		vi.stubGlobal('navigator', { onLine: true });
		await db.recipes.put({
			id: 'r1',
			name: 'Curry',
			totalServings: 4,
			updatedAt: '2026-12-02'
		} as DexieRecipe);
		const row = { id: 'ri1', recipeId: 'r1', foodId: 'f1', quantity: 1, servingUnit: 'g' };
		await db.recipeIngredients.put({ ...row, sortOrder: 0, recipeUpdatedAt: '2026-12-02' });
		await db.foods.put(food('f1'));

		await loadShoppingData([meal({ recipeId: 'r1' })], { missingOnly: true });
		expect(h.refreshRecipe).not.toHaveBeenCalled();

		await db.recipes.update('r1', { updatedAt: '2026-12-03' });
		await loadShoppingData([meal({ recipeId: 'r1' })], { missingOnly: true });
		expect(h.refreshRecipe).toHaveBeenCalledWith('r1');
	});
});
