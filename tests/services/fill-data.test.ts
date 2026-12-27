import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { db } from '$lib/db';
import type { DexieFood, DexieFoodEntry, DexieRecipe } from '$lib/db/types';

const h = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('$lib/api/client', () => ({ api: { GET: h.get } }));
vi.mock('$lib/services/recipe-service.svelte', () => ({
	recipeService: { refreshById: vi.fn() }
}));
vi.mock('$lib/services/food-service.svelte', () => ({ foodService: { refreshById: vi.fn() } }));

const { loadFillData } = await import('$lib/services/fill-data');

const food = (id: string, over: Partial<DexieFood> = {}) =>
	({
		id,
		name: id,
		brand: null,
		kind: 'food',
		servingSize: 100,
		servingUnit: 'g',
		calories: 300,
		protein: 10,
		rating: null,
		...over
	}) as DexieFood;

const row = (over: Record<string, unknown>) => ({
	id: crypto.randomUUID(),
	foodId: 'f1',
	recipeId: null,
	date: '2026-12-20',
	mealType: 'Lunch',
	servings: 2,
	calories: 300,
	...over
});

beforeEach(async () => {
	vi.stubGlobal('navigator', { onLine: false });
	h.get.mockReset();
	await Promise.all(db.tables.map((table) => table.clear()));
	await db.foods.bulkPut([
		food('f1'),
		food('pill', { kind: 'supplement' }),
		food('water', { calories: 0 })
	]);
	await db.recipes.put({
		id: 'r1',
		name: 'Curry',
		totalServings: 4,
		calories: 2000,
		protein: 80,
		rating: 5
	} as DexieRecipe);
});

describe('loadFillData', () => {
	test('offers dishes per serving, without supplements and empty foods', async () => {
		await db.foodEntries.bulkPut([
			row({}),
			row({ foodId: 'pill' }),
			row({ foodId: null })
		] as DexieFoodEntry[]);

		const data = await loadFillData([], '2026-12-27');

		expect(data.items.map((item) => [item.key, item.calories])).toEqual([
			['food:f1', 300],
			['recipe:r1', 500]
		]);
		expect(data.history.map((entry) => [entry.key, entry.calories])).toEqual(
			expect.arrayContaining([
				['food:f1', 600],
				[null, 600]
			])
		);
		expect(data.history).toHaveLength(2);
		expect(h.get).not.toHaveBeenCalled();
	});

	test('online it takes the server diary of the last 90 days', async () => {
		vi.stubGlobal('navigator', { onLine: true });
		h.get.mockResolvedValue({
			data: { entries: [row({ recipeId: 'r1', foodId: null }), row({ supplementId: 's1' })] }
		});

		const data = await loadFillData([], '2026-12-27');

		expect(h.get).toHaveBeenCalledWith('/api/entries/range', {
			params: { query: { startDate: '2026-09-29', endDate: '2026-12-27' } }
		});
		expect(data.history.map((entry) => entry.key)).toEqual(['recipe:r1']);
	});

	test('looks up only what can be suggested', async () => {
		await db.foods.put(food('unused'));
		await db.foodEntries.put(row({}) as DexieFoodEntry);

		const data = await loadFillData([], '2026-12-27');

		expect(data.foods.map((entry) => entry.id)).toEqual(['f1']);
	});

	test('falls back to the cache when the server does not answer', async () => {
		vi.stubGlobal('navigator', { onLine: true });
		h.get.mockRejectedValue(new Error('down'));
		await db.foodEntries.put(row({}) as DexieFoodEntry);

		const data = await loadFillData([], '2026-12-27');

		expect(data.history).toHaveLength(1);
	});
});
