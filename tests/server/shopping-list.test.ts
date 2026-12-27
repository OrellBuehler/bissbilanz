import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createMockDB } from '../helpers/mock-db';

const { db, queueResults, reset, getCalls } = createMockDB();

const meals = vi.hoisted(() => ({ listPlannedMealsWithLeftovers: vi.fn() }));
const shopping = vi.hoisted(() => ({
	getShoppingList: vi.fn(),
	setShoppingPref: vi.fn(),
	updateShoppingItem: vi.fn()
}));

vi.mock('$lib/server/db', () => ({ getDB: () => db }));
vi.mock('$lib/server/meal-plan', () => meals);
vi.mock('$lib/server/shopping', () => shopping);

const { addShoppingItems, buildShoppingList, editShoppingItem } =
	await import('$lib/server/shopping-list');

const meal = (extra: Record<string, unknown>) => ({
	id: 'm1',
	date: '2026-12-29',
	mealType: 'Dinner',
	foodId: null,
	recipeId: null,
	servings: 1,
	people: 2,
	cookedServings: null,
	leftoverOfId: null,
	logged: false,
	name: 'Curry',
	...extra
});

const item = (extra: Record<string, unknown>) => ({
	id: 'old',
	name: 'Gone',
	key: 'gone',
	amount: 100,
	unit: 'g',
	count: null,
	category: 'other',
	fromPlan: true,
	uses: [{ date: '2026-12-29', mealType: 'Dinner', name: null, amount: 100, count: null }],
	checked: false,
	...extra
});

const period = { from: '2026-12-28', to: '2027-01-03', today: '2026-12-28' };
const written = (method: string) =>
	getCalls()
		.filter((call) => call.method === method)
		.map((call) => call.args[0]);

beforeEach(() => {
	reset();
	vi.clearAllMocks();
});

describe('buildShoppingList', () => {
	test('writes what the plan needs, with the foods inside recipes and their labels', async () => {
		meals.listPlannedMealsWithLeftovers.mockResolvedValue([meal({ recipeId: 'r1' })]);
		queueResults([
			[{ id: 'user' }],
			[{ id: 'r1', name: 'Curry', totalServings: 4 }],
			[{ recipeId: 'r1', foodId: 'f1', quantity: 400, servingUnit: 'g' }],
			[
				{
					id: 'f1',
					name: 'Karotte',
					brand: null,
					servingSize: 100,
					servingUnit: 'g',
					labels: ['carrot']
				}
			],
			[],
			[item({})]
		]);

		expect(await buildShoppingList('u', period)).toEqual({ created: 1, updated: 0, removed: 1 });
		expect(written('values')[0]).toEqual([
			expect.objectContaining({
				userId: 'u',
				name: 'Karotte',
				amount: 200,
				unit: 'g',
				category: 'produce',
				fromPlan: true
			})
		]);
		expect(getCalls().map((call) => call.method)).toContain('delete');
	});

	test('updates an item whose amount changed', async () => {
		meals.listPlannedMealsWithLeftovers.mockResolvedValue([meal({ foodId: 'f1' })]);
		queueResults([
			[{ id: 'user' }],
			[{ id: 'f1', name: 'Mehl', brand: null, servingSize: 100, servingUnit: 'g', labels: [] }],
			[],
			[item({ name: 'Mehl', key: 'mehl', category: 'pantry' })]
		]);

		const changes = await buildShoppingList('u', period);
		expect(changes.updated + changes.created).toBe(1);
	});

	test('only removes when nothing is planned', async () => {
		meals.listPlannedMealsWithLeftovers.mockResolvedValue([]);
		queueResults([[{ id: 'user' }], [], []]);

		expect(await buildShoppingList('u', period)).toEqual({ created: 0, updated: 0, removed: 0 });
		expect(written('values')).toEqual([]);
	});
});

describe('addShoppingItems', () => {
	test('reads amounts out of the text', async () => {
		shopping.getShoppingList.mockResolvedValue({ items: [], prefs: [] });

		const result = await addShoppingItems('u', ['2 Zitronen', '500 g Mehl']);

		expect(result.success && result.data).toMatchObject([
			{ name: 'Zitronen', count: 2, fromPlan: false },
			{ name: 'Mehl', amount: 500, unit: 'g' }
		]);
		expect(written('values')[0]).toHaveLength(2);
	});

	test('refuses an amount over the limit of an item', async () => {
		shopping.getShoppingList.mockResolvedValue({ items: [], prefs: [] });
		const result = await addShoppingItems('u', ['Milch', '9999 kg Mehl']);
		expect(result.success).toBe(false);
		expect(written('values')).toEqual([]);
	});

	test('refuses a blank text before writing anything', async () => {
		const result = await addShoppingItems('u', ['Milch', '  ']);
		expect(result.success).toBe(false);
		expect(written('values')).toEqual([]);
	});
});

describe('editShoppingItem', () => {
	const updated = (extra: Record<string, unknown>) =>
		shopping.updateShoppingItem.mockResolvedValue({ success: true, data: item(extra) });

	beforeEach(() => shopping.setShoppingPref.mockResolvedValue({ success: true, data: {} }));

	test('remembers the new name and department of an item from the plan', async () => {
		updated({});
		await editShoppingItem('u', 'old', { name: 'Rüebli', category: 'produce' });
		expect(shopping.setShoppingPref).toHaveBeenCalledWith('u', {
			key: 'name:gone',
			name: 'Rüebli',
			category: 'produce'
		});
	});

	test('remembers only the department of an own item, and nothing for a tick', async () => {
		updated({ fromPlan: false });
		await editShoppingItem('u', 'old', { name: 'Rüebli' });
		await editShoppingItem('u', 'old', { checked: true });
		expect(shopping.setShoppingPref).not.toHaveBeenCalled();
		await editShoppingItem('u', 'old', { category: 'frozen' });
		expect(shopping.setShoppingPref).toHaveBeenCalledWith('u', {
			key: 'name:gone',
			name: undefined,
			category: 'frozen'
		});
	});

	test('passes a missing item and a failed preference on', async () => {
		shopping.updateShoppingItem.mockResolvedValue({ success: true, data: undefined });
		expect(await editShoppingItem('u', 'x', { category: 'frozen' })).toEqual({
			success: true,
			data: undefined
		});
		updated({});
		const failure = { success: false, error: new Error('no') };
		shopping.setShoppingPref.mockResolvedValue(failure);
		expect(await editShoppingItem('u', 'old', { category: 'frozen' })).toBe(failure);
	});
});
