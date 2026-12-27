import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createHandlers, type HandlerDeps } from '../../src/lib/server/mcp/create-handlers';
import { ApiError } from '../../src/lib/server/errors';

const USER = 'user-1';

const ok = <T>(data: T) => ({ success: true as const, data });
const fail = (error: Error) => ({ success: false as const, error });

const meal = (extra: Record<string, unknown> = {}) => ({
	id: 'm1',
	date: '2026-12-29',
	mealType: 'Dinner',
	name: 'Curry',
	foodId: null,
	recipeId: 'r1',
	servings: 2,
	people: 2,
	cookedServings: null,
	leftoverOfId: null,
	calories: 500,
	protein: 20,
	carbs: 30,
	fat: 10,
	fiber: null,
	logged: false,
	...extra
});

const item = (extra: Record<string, unknown> = {}) => ({
	id: 'i1',
	name: 'Karotten',
	key: 'karotten',
	amount: 200,
	unit: 'g',
	count: null,
	category: 'produce',
	fromPlan: true,
	uses: [
		{ date: '2026-12-29', mealType: 'Dinner', name: 'Curry', amount: 100, count: null },
		{ date: '2026-12-30', mealType: 'Lunch', name: null, amount: 100, count: null }
	],
	checked: false,
	...extra
});

const deps = {
	createEntry: vi.fn(),
	getEntryOfPlannedMeal: vi.fn(),
	todayForUser: vi.fn(),
	getGoals: vi.fn(),
	listPlannedMeals: vi.fn(),
	getPlannedMeal: vi.fn(),
	planMeals: vi.fn(),
	updatePlannedMeal: vi.fn(),
	deletePlannedMeal: vi.fn(),
	getShoppingList: vi.fn(),
	buildShoppingList: vi.fn(),
	addShoppingItems: vi.fn(),
	editShoppingItem: vi.fn(),
	deleteShoppingItem: vi.fn()
};

const h = createHandlers(deps as unknown as HandlerDeps);

beforeEach(() => {
	vi.resetAllMocks();
	deps.todayForUser.mockResolvedValue('2026-12-30');
	deps.getGoals.mockResolvedValue({ calorieGoal: 2200 });
	deps.listPlannedMeals.mockResolvedValue([meal()]);
	deps.getShoppingList.mockResolvedValue({ items: [item(), item({ id: 'i2', checked: true })] });
});

describe('get_meal_plan', () => {
	test('defaults to the current week and counts the servings of the user', async () => {
		const result: any = await h.handleGetMealPlan(USER, {});

		expect(deps.listPlannedMeals).toHaveBeenCalledWith(USER, '2026-12-28', '2027-01-03');
		expect(result).toMatchObject({ from: '2026-12-28', to: '2027-01-03', calorieGoal: 2200 });
		expect(result.meals).toEqual([
			expect.objectContaining({ id: 'm1', name: 'Curry', kcal: 1000, protein: 40, logged: false })
		]);
		expect(result.days).toEqual([
			expect.objectContaining({ date: '2026-12-29', calories: 1000, meals: 1 })
		]);
		expect(result.weeks).toEqual([
			{ start: '2026-12-28', plannedDays: 1, average: expect.objectContaining({ calories: 1000 }) }
		]);
	});

	test('keeps the week average over the whole week of a shorter range', async () => {
		deps.getGoals.mockResolvedValue(null);
		deps.listPlannedMeals.mockResolvedValue([
			meal(),
			meal({ id: 'm2', date: '2027-01-02', calories: null, protein: null })
		]);

		const result: any = await h.handleGetMealPlan(USER, { to: '2026-12-31' });

		expect(result).toMatchObject({ from: '2026-12-28', to: '2026-12-31', calorieGoal: null });
		const short: any = await h.handleGetMealPlan(USER, { from: '2026-12-31' });
		expect(short.meals.map((m: any) => m.id)).toEqual(['m2']);
		expect(short.meals[0].kcal).toBeNull();
		expect(short.weeks[0].average.calories).toBe(1000);
	});

	test('refuses a range that runs backwards', async () => {
		const result: any = await h.handleGetMealPlan(USER, {
			from: '2027-01-02',
			to: '2027-01-01'
		});
		expect(result.error).toBeDefined();
		expect(deps.listPlannedMeals).not.toHaveBeenCalled();
	});
});

describe('log_food with a planned meal', () => {
	test('answers with the entry it already has instead of logging', async () => {
		deps.getEntryOfPlannedMeal.mockResolvedValue({
			id: 'e1',
			date: '2026-12-29',
			mealType: 'Dinner',
			servings: 2
		});

		const result: any = await h.handleLogFood(USER, { plannedMealId: 'm1' });

		expect(result).toMatchObject({
			error: expect.stringContaining('already logged'),
			entryId: 'e1',
			date: '2026-12-29',
			mealType: 'Dinner',
			servings: 2
		});
		expect(result).not.toHaveProperty('success');
		expect(deps.createEntry).not.toHaveBeenCalled();
	});
});

describe('planned meal writes', () => {
	test('plan_meals returns the planned meals or the reason', async () => {
		deps.planMeals.mockResolvedValue(ok([meal()]));
		expect(await h.handlePlanMeals(USER, { meals: [{}] })).toMatchObject({
			success: true,
			meals: [{ id: 'm1', kcal: 1000 }]
		});
		deps.planMeals.mockResolvedValue(fail(new ApiError(404, 'meals[0]: Food not found')));
		expect(await h.handlePlanMeals(USER, { meals: [{}] })).toEqual({
			error: 'meals[0]: Food not found'
		});
	});

	test('update_planned_meal changes a meal of the user only', async () => {
		deps.updatePlannedMeal.mockResolvedValue(ok(meal({ servings: 1 })));
		expect(await h.handleUpdatePlannedMeal(USER, { id: 'm1', servings: 1 })).toMatchObject({
			success: true,
			meal: { servings: 1, kcal: 500 }
		});
		expect(deps.updatePlannedMeal).toHaveBeenCalledWith(USER, 'm1', { servings: 1 });

		deps.updatePlannedMeal.mockResolvedValue(ok(null));
		expect(await h.handleUpdatePlannedMeal(USER, { id: 'm9', servings: 1 })).toEqual({
			error: 'Planned meal not found'
		});
		expect(await h.handleUpdatePlannedMeal(USER, { id: 'm1' })).toHaveProperty('error');
	});

	test('update_planned_meal refuses leftovers of itself or of a meal that is not there', async () => {
		deps.getPlannedMeal.mockResolvedValue(null);
		for (const leftoverOfId of ['m1', 'm9']) {
			expect(await h.handleUpdatePlannedMeal(USER, { id: 'm1', leftoverOfId })).toHaveProperty(
				'error'
			);
		}
		expect(deps.updatePlannedMeal).not.toHaveBeenCalled();
	});

	test('delete_planned_meal says when there is nothing to delete', async () => {
		deps.deletePlannedMeal.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
		expect(await h.handleDeletePlannedMeal(USER, { id: 'm1' })).toEqual({ success: true });
		expect(await h.handleDeletePlannedMeal(USER, { id: 'm1' })).toEqual({
			error: 'Planned meal not found'
		});
	});
});

describe('shopping list', () => {
	test('get_shopping_list groups by department and counts open and ticked', async () => {
		expect(await h.handleGetShoppingList(USER)).toMatchObject({
			open: 1,
			ticked: 1,
			departments: [
				{
					category: 'produce',
					items: [{ id: 'i1', usedFor: ['Curry', '2026-12-30 Lunch'] }, { id: 'i2' }]
				}
			]
		});
	});

	test('create_shopping_list runs from today to Sunday unless told otherwise', async () => {
		deps.buildShoppingList.mockResolvedValue({ created: 1, updated: 0, removed: 0 });
		expect(await h.handleCreateShoppingList(USER, {})).toMatchObject({
			from: '2026-12-30',
			to: '2027-01-03',
			created: 1,
			open: 1
		});
		expect(deps.buildShoppingList).toHaveBeenCalledWith(USER, {
			from: '2026-12-30',
			to: '2027-01-03',
			today: '2026-12-30'
		});
		expect(
			await h.handleCreateShoppingList(USER, { from: '2027-01-05', to: '2027-01-04' })
		).toHaveProperty('error');
	});

	test('add, update and delete items', async () => {
		deps.addShoppingItems.mockResolvedValue(ok([item()]));
		expect(await h.handleAddShoppingItems(USER, { items: ['Karotten'] })).toMatchObject({
			success: true,
			items: [{ id: 'i1', name: 'Karotten', category: 'produce' }]
		});
		deps.addShoppingItems.mockResolvedValue(fail(new ApiError(400, 'no')));
		expect(await h.handleAddShoppingItems(USER, { items: [''] })).toEqual({ error: 'no' });

		deps.editShoppingItem.mockResolvedValue(ok(item({ checked: true })));
		expect(await h.handleUpdateShoppingItem(USER, { id: 'i1', checked: true })).toMatchObject({
			success: true,
			item: { checked: true }
		});
		deps.editShoppingItem.mockResolvedValue(ok(undefined));
		expect(await h.handleUpdateShoppingItem(USER, { id: 'i9', checked: true })).toEqual({
			error: 'Shopping list item not found'
		});
		deps.editShoppingItem.mockResolvedValue(fail(new ApiError(400, 'bad')));
		expect(await h.handleUpdateShoppingItem(USER, { id: 'i1', name: '' })).toEqual({
			error: 'bad'
		});
		expect(await h.handleUpdateShoppingItem(USER, { id: 'i1' })).toHaveProperty('error');

		deps.deleteShoppingItem.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
		expect(await h.handleDeleteShoppingItem(USER, { id: 'i1' })).toEqual({ success: true });
		expect(await h.handleDeleteShoppingItem(USER, { id: 'i1' })).toEqual({
			error: 'Shopping list item not found'
		});
	});

	test('reports an unexpected failure without its details', async () => {
		const boom = new Error('select * from secrets');
		for (const fn of Object.values(deps)) fn.mockRejectedValue(boom);
		for (const call of [
			h.handleGetMealPlan(USER, {}),
			h.handlePlanMeals(USER, { meals: [] }),
			h.handleUpdatePlannedMeal(USER, { id: 'm1', servings: 1 }),
			h.handleDeletePlannedMeal(USER, { id: 'm1' }),
			h.handleGetShoppingList(USER),
			h.handleCreateShoppingList(USER, {}),
			h.handleAddShoppingItems(USER, { items: ['x'] }),
			h.handleUpdateShoppingItem(USER, { id: 'i1', checked: true }),
			h.handleDeleteShoppingItem(USER, { id: 'i1' })
		]) {
			await expect(call).rejects.toThrow(/^Failed to [a-z ]+$/);
		}
	});
});
