import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';

const h = vi.hoisted(() => ({
	handleSearchFoods: vi.fn(),
	handleListRecipes: vi.fn(),
	handleGetRecipe: vi.fn(),
	handleFindFoodByBarcode: vi.fn(),
	handleSearchOpenFoodFacts: vi.fn(),
	handleCreateFood: vi.fn(),
	findFoodByBarcode: vi.fn(),
	getFood: vi.fn(),
	getRecipe: vi.fn(),
	createEntry: vi.fn(),
	validateMealType: vi.fn(),
	eatenAtOnDate: vi.fn(),
	execute: vi.fn(),
	ledgerGetOrCreate: vi.fn(),
	loadRun: vi.fn(),
	transitionFenced: vi.fn(),
	completeByModel: vi.fn(),
	dismissByModel: vi.fn(),
	searchFdcFoods: vi.fn(),
	getFdcFood: vi.fn(),
	addOff: vi.fn(),
	recordTaskFoods: vi.fn(),
	notifyWidgetChange: vi.fn(),
	swissSearch: vi.fn(),
	recordSwissMatch: vi.fn()
}));

const TX = { tx: true };

vi.mock('$lib/server/mcp/handlers', () => ({
	handleSearchFoods: h.handleSearchFoods,
	handleListRecipes: h.handleListRecipes,
	handleGetRecipe: h.handleGetRecipe,
	handleFindFoodByBarcode: h.handleFindFoodByBarcode,
	handleSearchOpenFoodFacts: h.handleSearchOpenFoodFacts,
	handleCreateFood: h.handleCreateFood
}));
vi.mock('$lib/server/foods', () => ({
	getFood: h.getFood,
	findFoodByBarcode: h.findFoodByBarcode
}));
vi.mock('$lib/server/recipes', () => ({ getRecipe: h.getRecipe }));
vi.mock('$lib/server/entries', () => ({
	createEntry: h.createEntry,
	validateMealType: h.validateMealType,
	eatenAtOnDate: h.eatenAtOnDate
}));
vi.mock('$lib/server/db', () => ({ getDB: () => ({ execute: h.execute }) }));
vi.mock('$lib/server/claude/tasks/runs', () => ({
	withFence: async (_fence: unknown, fn: (tx: unknown) => unknown) => fn(TX),
	ledgerGetOrCreate: h.ledgerGetOrCreate,
	loadRun: h.loadRun,
	transitionFenced: h.transitionFenced
}));
vi.mock('$lib/server/claude/tasks/outcomes', () => ({
	completeByModel: h.completeByModel,
	dismissByModel: h.dismissByModel
}));
vi.mock('$lib/server/claude/tasks/off-detail', () => ({ addOpenFoodFactsDetail: h.addOff }));
vi.mock('$lib/server/claude/tasks/task-scope', () => ({ recordTaskFoods: h.recordTaskFoods }));
vi.mock('$lib/server/widgets/notify', () => ({ notifyWidgetChange: h.notifyWidgetChange }));
vi.mock('$lib/server/swiss-foods', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/swiss-foods')>()),
	swissFoodService: { search: h.swissSearch }
}));
vi.mock('$lib/server/swiss-foods/adopt', () => ({ recordSwissMatch: h.recordSwissMatch }));
vi.mock('$lib/server/fooddata-central', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/fooddata-central')>()),
	searchFdcFoods: h.searchFdcFoods,
	getFdcFood: h.getFdcFood
}));

const { runTaskTool, taskTools } = await import('$lib/server/claude/tasks/tools');
const { NutrientDatabaseError, toFdcFood } = await import('$lib/server/fooddata-central');
const { ApiError, McpUserError } = await import('$lib/server/errors');
const { ClaudeAbortedError, LeaseLostError } = await import('$lib/server/claude/errors');

const FOOD_ID = '11111111-1111-4111-8111-111111111111';
const RECIPE_ID = '22222222-2222-4222-8222-222222222222';
const fence = { taskId: 'task-1', instance: 'inst', attempt: 1 };

const makeCtx = (overrides: Record<string, unknown> = {}) => ({
	userId: 'user-1',
	task: { id: 'task-1', date: '2026-10-12', mealType: 'Lunch', eatenAt: null as Date | null },
	mode: 'auto_log' as 'auto_log' | 'review',
	timeZone: 'Europe/Zurich',
	locale: 'en',
	fence,
	seen: new Map<string, number>(),
	foods: new Map<string, Record<string, unknown>>(),
	createdFoods: new Map<string, Record<string, unknown>>(),
	nutrientRecords: new Set<number>([169118, 1]),
	...overrides
});

const logInput = (overrides: Record<string, unknown> = {}) => ({
	foodId: null,
	recipeId: null,
	servings: 1,
	mealType: null,
	eatenAt: null,
	quickName: null,
	quickCalories: null,
	quickProtein: null,
	quickCarbs: null,
	quickFat: null,
	quickFiber: null,
	quantityDescription: null,
	...overrides
});

const parsed = async (promise: ReturnType<typeof runTaskTool>) => {
	const result = await promise;
	return { ...result, body: JSON.parse(result.content) };
};

const render = (fragment: Parameters<PgDialect['sqlToQuery']>[0]) =>
	new PgDialect().sqlToQuery(fragment);

const food = {
	id: FOOD_ID,
	name: 'Greek yogurt',
	calories: 60,
	protein: 10,
	carbs: 4,
	fat: 0.5,
	fiber: 0
};

beforeEach(() => {
	for (const fn of Object.values(h)) fn.mockReset();
	h.validateMealType.mockResolvedValue(true);
	h.getFood.mockResolvedValue(food);
	h.execute.mockResolvedValue([{ ms: '1760252100000' }]);
	h.ledgerGetOrCreate.mockResolvedValue({ entryId: 'entry-1', created: true });
	h.createEntry.mockResolvedValue({ success: true, data: { id: 'entry-1' } });
	h.loadRun.mockResolvedValue({ proposal: null });
	h.eatenAtOnDate.mockReturnValue('ON_DATE');
});

describe('read tools', () => {
	test('search_foods trims fields, defaults and caps the limit', async () => {
		h.handleSearchFoods.mockResolvedValue({
			foods: [
				{
					...food,
					brand: 'B',
					servingSize: 100,
					servingUnit: 'g',
					labels: ['x'],
					recentlyUsed: true,
					imageUrl: 'u',
					fiber: 1,
					barcode: '1'
				}
			]
		});
		const first = await parsed(
			runTaskTool('search_foods', { query: 'yog', limit: null }, makeCtx())
		);
		expect(h.handleSearchFoods).toHaveBeenCalledWith('user-1', 'yog', 10);
		expect(first.body.foods[0]).not.toHaveProperty('imageUrl');
		expect(first.body.foods[0]).not.toHaveProperty('barcode');
		expect(first.body.foods[0]).toMatchObject({ name: 'Greek yogurt', recentlyUsed: true });
		await runTaskTool('search_foods', { query: 'yog', limit: 99 }, makeCtx());
		expect(h.handleSearchFoods).toHaveBeenLastCalledWith('user-1', 'yog', 20);
	});

	test('search_foods copes with an empty result', async () => {
		h.handleSearchFoods.mockResolvedValue({});
		expect((await parsed(runTaskTool('search_foods', { query: 'zzz' }, makeCtx()))).body).toEqual({
			foods: []
		});
	});

	test('list_recipes keeps the first 20 with four fields', async () => {
		h.handleListRecipes.mockResolvedValue({
			recipes: Array.from({ length: 30 }, (_, i) => ({
				id: `r${i}`,
				name: 'n',
				totalServings: 2,
				cookedWeight: null,
				calories: 5,
				stepCount: 3
			}))
		});
		const result = await parsed(runTaskTool('list_recipes', { query: '' }, makeCtx()));
		expect(h.handleListRecipes).toHaveBeenCalledWith('user-1', { query: undefined });
		expect(result.body.recipes).toHaveLength(20);
		expect(Object.keys(result.body.recipes[0]).sort()).toEqual([
			'cookedWeight',
			'id',
			'name',
			'totalServings'
		]);
		h.handleListRecipes.mockResolvedValue({});
		expect((await parsed(runTaskTool('list_recipes', { query: 'x' }, makeCtx()))).body).toEqual({
			recipes: []
		});
	});

	test('get_recipe returns per-serving macros', async () => {
		h.handleGetRecipe.mockResolvedValue({
			id: RECIPE_ID,
			name: 'Bowl',
			totalServings: 4,
			cookedWeight: 800,
			calories: 800,
			protein: 40,
			carbs: 100,
			fat: 20,
			fiber: 8,
			steps: ['a']
		});
		const result = await parsed(runTaskTool('get_recipe', { recipeId: RECIPE_ID }, makeCtx()));
		expect(result.body).toEqual({
			id: RECIPE_ID,
			name: 'Bowl',
			totalServings: 4,
			cookedWeight: 800,
			caloriesPerServing: 200,
			proteinPerServing: 10,
			carbsPerServing: 25,
			fatPerServing: 5,
			fiberPerServing: 2
		});
		h.handleGetRecipe.mockResolvedValue({ error: 'Recipe not found' });
		expect(
			(await parsed(runTaskTool('get_recipe', { recipeId: RECIPE_ID }, makeCtx()))).body
		).toEqual({
			error: 'Recipe not found'
		});
	});

	test('find_food_by_barcode drops images and ingredient text and rewrites the hint', async () => {
		h.handleFindFoodByBarcode.mockResolvedValue({
			found: true,
			source: 'openfoodfacts',
			name: 'Bar',
			calories: 100,
			imageUrl: 'http://x',
			ingredientsText: 'sugar',
			additives: [],
			categoriesTags: ['a'],
			nutriScore: 'a',
			novaGroup: 1,
			brand: null,
			hint: 'Use create_food'
		});
		const { body } = await parsed(
			runTaskTool('find_food_by_barcode', { barcode: '123' }, makeCtx())
		);
		expect(body).toEqual({
			found: true,
			source: 'openfoodfacts',
			name: 'Bar',
			calories: 100,
			nutritionBasis: 'per 100 g',
			hint: 'Not saved. If the user will likely eat it again, save it with create_food and the barcode; otherwise log a quick entry. The values are per nutritionBasis, not per serving: scale them to the serving you store.'
		});
		h.handleFindFoodByBarcode.mockResolvedValue({ found: false });
		expect(
			(await parsed(runTaskTool('find_food_by_barcode', { barcode: '123' }, makeCtx()))).body
		).toEqual({
			found: false
		});
	});

	test('search_openfoodfacts is capped at five and trimmed', async () => {
		h.handleSearchOpenFoodFacts.mockResolvedValue({
			products: [{ name: 'p', calories: 1, imageUrl: 'x', ingredientsText: 'y' }],
			count: 1
		});
		const { body } = await parsed(
			runTaskTool('search_openfoodfacts', { query: 'bar', limit: 50 }, makeCtx())
		);
		expect(h.handleSearchOpenFoodFacts).toHaveBeenCalledWith('bar', 5);
		expect(body.products).toEqual([{ name: 'p', calories: 1, nutritionBasis: 'per 100 g' }]);
		await runTaskTool('search_openfoodfacts', { query: 'bar', limit: null }, makeCtx());
		expect(h.handleSearchOpenFoodFacts).toHaveBeenLastCalledWith('bar', 5);
		h.handleSearchOpenFoodFacts.mockResolvedValue({});
		expect(
			(await parsed(runTaskTool('search_openfoodfacts', { query: 'bar' }, makeCtx()))).body
		).toEqual({
			products: []
		});
		h.handleSearchOpenFoodFacts.mockResolvedValue({
			products: [],
			count: 0,
			unavailable: true,
			hint: 'not an empty result'
		});
		expect(
			(await parsed(runTaskTool('search_openfoodfacts', { query: 'bar' }, makeCtx()))).body
		).toEqual({ products: [], unavailable: true, hint: 'not an empty result' });
	});
});

describe('errors', () => {
	test('invalid input becomes a validation error for the model', async () => {
		const result = await parsed(runTaskTool('search_foods', { query: '' }, makeCtx()));
		expect(result.isError).toBe(true);
		expect(result.body.error).toBe('validation_failed');
		expect(result.body.issues[0].path).toBe('query');
		expect(h.handleSearchFoods).not.toHaveBeenCalled();
	});

	test('handler failures and unknown tools are returned as tool errors', async () => {
		h.handleSearchFoods.mockRejectedValue(new McpUserError('Failed to search foods'));
		expect(await parsed(runTaskTool('search_foods', { query: 'x' }, makeCtx()))).toMatchObject({
			isError: true,
			body: { error: 'Failed to search foods' }
		});
		h.handleSearchFoods.mockRejectedValue(new ApiError(404, 'Food not found'));
		expect((await parsed(runTaskTool('search_foods', { query: 'x' }, makeCtx()))).body.error).toBe(
			'Food not found'
		);
		expect(await parsed(runTaskTool('nope', {}, makeCtx()))).toMatchObject({
			isError: true,
			body: { error: 'Unknown tool: nope' }
		});
	});

	test('server errors, lost leases and unexpected failures propagate', async () => {
		h.handleSearchFoods.mockRejectedValue(new ApiError(500, 'boom'));
		await expect(runTaskTool('search_foods', { query: 'x' }, makeCtx())).rejects.toThrow('boom');
		h.handleSearchFoods.mockRejectedValue(new TypeError('bug'));
		await expect(runTaskTool('search_foods', { query: 'x' }, makeCtx())).rejects.toThrow('bug');
		h.handleSearchFoods.mockRejectedValue(new LeaseLostError());
		await expect(runTaskTool('search_foods', { query: 'x' }, makeCtx())).rejects.toBeInstanceOf(
			LeaseLostError
		);
	});

	test('results are cut at 8000 characters', async () => {
		h.handleSearchFoods.mockResolvedValue({ foods: [{ name: 'x'.repeat(9000) }] });
		const result = await runTaskTool('search_foods', { query: 'x' }, makeCtx());
		expect(result.content).toHaveLength(8000);
	});
});

describe('terminal tools', () => {
	test('complete_ai_task completes through the outcome layer', async () => {
		h.completeByModel.mockResolvedValue('completed');
		const result = await runTaskTool('complete_ai_task', { resultSummary: 'Logged' }, makeCtx());
		expect(h.completeByModel).toHaveBeenCalledWith(
			{ fence, userId: 'user-1', taskId: 'task-1', locale: 'en' },
			'auto_log',
			'Logged'
		);
		expect(result).toEqual({ content: '{"success":true}', isError: false, outcome: 'completed' });
	});

	test('dismiss_ai_task dismisses through the outcome layer', async () => {
		h.dismissByModel.mockResolvedValue('dismissed');
		const result = await runTaskTool('dismiss_ai_task', { reason: 'No info' }, makeCtx());
		expect(h.dismissByModel).toHaveBeenCalledWith(
			expect.objectContaining({ taskId: 'task-1' }),
			'No info'
		);
		expect(result.outcome).toBe('dismissed');
	});

	test('an empty summary is rejected before anything happens', async () => {
		const result = await runTaskTool('complete_ai_task', { resultSummary: '' }, makeCtx());
		expect(result.isError).toBe(true);
		expect(h.completeByModel).not.toHaveBeenCalled();
	});
});

describe('log_food in auto mode', () => {
	test('writes the ledger and the entry in one fenced transaction', async () => {
		const result = await parsed(
			runTaskTool(
				'log_food',
				logInput({ foodId: FOOD_ID, servings: 2, quantityDescription: '200 g' }),
				makeCtx()
			)
		);
		expect(result.body).toEqual({ entryId: 'entry-1' });
		const [, key, summary] = h.ledgerGetOrCreate.mock.calls[0]!.slice(1);
		expect(key).toMatch(/^log:[0-9a-f]{64}:0$/);
		expect(summary).toBe('Greek yogurt (200 g)');
		expect(h.createEntry).toHaveBeenCalledWith(
			'user-1',
			expect.objectContaining({
				foodId: FOOD_ID,
				servings: 2,
				mealType: 'Lunch',
				date: '2026-10-12'
			}),
			null,
			{ id: 'entry-1', tx: TX }
		);
	});

	test('the task meal type wins over the model and the model fills a missing one', async () => {
		await runTaskTool(
			'log_food',
			logInput({ quickName: 'x', quickCalories: 1, mealType: 'Dinner' }),
			makeCtx()
		);
		expect(h.createEntry.mock.calls[0]![1].mealType).toBe('Lunch');
		const ctx = makeCtx({
			task: { id: 'task-1', date: '2026-10-12', mealType: null, eatenAt: null }
		});
		await runTaskTool(
			'log_food',
			logInput({ quickName: 'x', quickCalories: 1, mealType: 'dinner' }),
			ctx
		);
		expect(h.createEntry.mock.calls[1]![1].mealType).toBe('Dinner');
		expect(
			(await parsed(runTaskTool('log_food', logInput({ quickName: 'x', quickCalories: 1 }), ctx)))
				.body.error
		).toContain('mealType is required');
	});

	test('rejects invalid input, unknown meal types and foreign foods', async () => {
		expect((await runTaskTool('log_food', logInput({ servings: 0 }), makeCtx())).isError).toBe(
			true
		);
		expect(
			(await parsed(runTaskTool('log_food', logInput({ quickName: 'x' }), makeCtx()))).body.error
		).toBe('validation_failed');
		h.validateMealType.mockResolvedValue(false);
		expect(
			(
				await parsed(
					runTaskTool('log_food', logInput({ quickName: 'x', quickCalories: 5 }), makeCtx())
				)
			).body.error
		).toBe('Invalid meal type: Lunch');
		h.validateMealType.mockResolvedValue(true);
		h.getFood.mockResolvedValue(null);
		expect(
			(await parsed(runTaskTool('log_food', logInput({ foodId: FOOD_ID }), makeCtx()))).body.error
		).toBe('Food not found');
		h.getRecipe.mockResolvedValue(null);
		expect(
			(await parsed(runTaskTool('log_food', logInput({ recipeId: RECIPE_ID }), makeCtx()))).body
				.error
		).toBe('Recipe not found');
		expect(h.createEntry).not.toHaveBeenCalled();
	});

	test('a failed entry insert aborts the transaction and reaches the model', async () => {
		h.createEntry.mockResolvedValue({ success: false, error: new ApiError(400, 'Bad entry') });
		const result = await parsed(
			runTaskTool('log_food', logInput({ quickName: 'x', quickCalories: 5 }), makeCtx())
		);
		expect(result).toMatchObject({ isError: true, body: { error: 'Bad entry' } });
	});

	test('a replayed ledger key returns the existing entry without writing again', async () => {
		h.ledgerGetOrCreate.mockResolvedValue({ entryId: 'entry-0', created: false });
		const result = await parsed(
			runTaskTool('log_food', logInput({ quickName: 'x', quickCalories: 5 }), makeCtx())
		);
		expect(result.body).toEqual({ entryId: 'entry-0', alreadyLogged: true });
		expect(h.createEntry).not.toHaveBeenCalled();
		expect(h.notifyWidgetChange).not.toHaveBeenCalled();
	});

	test('a logged entry reloads the iOS widgets', async () => {
		await runTaskTool('log_food', logInput({ quickName: 'x', quickCalories: 5 }), makeCtx());
		expect(h.notifyWidgetChange).toHaveBeenCalledWith('user-1');
	});

	test('identical items in one attempt get distinct occurrence keys; the time does not matter', async () => {
		const ctx = makeCtx();
		const input = logInput({ quickName: 'Egg', quickCalories: 70 });
		await runTaskTool('log_food', input, ctx);
		await runTaskTool('log_food', { ...input, eatenAt: '2026-10-12T09:00:00+02:00' }, ctx);
		await runTaskTool('log_food', logInput({ quickName: 'Egg', quickCalories: 71 }), ctx);
		const keys = h.ledgerGetOrCreate.mock.calls.map((call) => call[2] as string);
		expect(keys[0]!.endsWith(':0')).toBe(true);
		expect(keys[1]).toBe(keys[0]!.replace(/:0$/, ':1'));
		expect(keys[2]!.endsWith(':0')).toBe(true);
		expect(keys[2]!.slice(0, -2)).not.toBe(keys[0]!.slice(0, -2));
	});

	test('summarizes servings when there is no description', async () => {
		await runTaskTool('log_food', logInput({ foodId: FOOD_ID, servings: 1.5 }), makeCtx());
		expect(h.ledgerGetOrCreate.mock.calls[0]![3]).toBe('1.5 servings Greek yogurt');
	});
});

describe('eatenAt', () => {
	const eatenAtOf = () => h.createEntry.mock.calls.at(-1)![1].eatenAt as string;

	test('the task time is forced', async () => {
		const ctx = makeCtx({
			task: {
				id: 'task-1',
				date: '2026-10-12',
				mealType: 'Lunch',
				eatenAt: new Date('2026-10-12T07:15:00Z')
			}
		});
		await runTaskTool(
			'log_food',
			logInput({ quickName: 'x', quickCalories: 1, eatenAt: '2026-10-12T09:00:00+02:00' }),
			ctx
		);
		expect(eatenAtOf()).toBe('2026-10-12T07:15:00.000Z');
		expect(h.execute).not.toHaveBeenCalled();
	});

	test("the model's time keeps its wall clock on the task date", async () => {
		await runTaskTool(
			'log_food',
			logInput({ quickName: 'x', quickCalories: 1, eatenAt: '2026-10-01T18:00:00+02:00' }),
			makeCtx()
		);
		expect(h.eatenAtOnDate).toHaveBeenCalledWith(expect.anything(), '2026-10-12', 'Europe/Zurich');
		expect(eatenAtOf()).toBe(new Date(1760252100000).toISOString());
	});

	test('a malformed model time is a tool error', async () => {
		const result = await parsed(
			runTaskTool(
				'log_food',
				logInput({ quickName: 'x', quickCalories: 1, eatenAt: 'lunchtime' }),
				makeCtx()
			)
		);
		expect(result.body.error).toContain('ISO 8601');
		expect(h.createEntry).not.toHaveBeenCalled();
	});

	test.each([
		['Breakfast', '08:00'],
		['Lunch', '12:30'],
		['Dinner', '19:00'],
		['Snacks', '15:30'],
		['Brunch', '12:00'],
		['constructor', '12:00'],
		['__proto__', '12:00']
	])('%s defaults to %s in the user time zone', async (mealType, time) => {
		const ctx = makeCtx({ task: { id: 'task-1', date: '2026-10-12', mealType, eatenAt: null } });
		await runTaskTool('log_food', logInput({ quickName: 'x', quickCalories: 1 }), ctx);
		const query = render(h.execute.mock.calls.at(-1)![0]);
		expect(query.params).toEqual(['2026-10-12', time, 'Europe/Zurich']);
	});
});

describe('meal type normalization', () => {
	const ctxFor = (mealType: string) =>
		makeCtx({ task: { id: 'task-1', date: '2026-10-12', mealType, eatenAt: null } });
	const input = logInput({ quickName: 'x', quickCalories: 1 });

	test('uses the normalized meal type for the default time and the ledger key', async () => {
		await runTaskTool('log_food', input, ctxFor('lunch'));
		await runTaskTool('log_food', input, ctxFor('Lunch'));
		expect(render(h.execute.mock.calls[0]![0]).params).toEqual([
			'2026-10-12',
			'12:30',
			'Europe/Zurich'
		]);
		const [first, second] = h.ledgerGetOrCreate.mock.calls.map((call) => call[2]);
		expect(first).toBe(second);
	});
});

describe('log_food in review mode', () => {
	const review = () => makeCtx({ mode: 'review' });
	const appended = () => h.transitionFenced.mock.calls.at(-1)![2].proposal.items.at(-1);

	test('records a food suggestion with item totals and writes no entry', async () => {
		const result = await parsed(
			runTaskTool(
				'log_food',
				logInput({ foodId: FOOD_ID, servings: 2, quantityDescription: '200 g' }),
				review()
			)
		);
		expect(result.body.proposalItemId).toMatch(/^[0-9a-f-]{36}$/);
		expect(h.createEntry).not.toHaveBeenCalled();
		expect(h.ledgerGetOrCreate).not.toHaveBeenCalled();
		expect(appended()).toMatchObject({
			id: result.body.proposalItemId,
			name: 'Greek yogurt',
			quantityDescription: '200 g',
			foodId: FOOD_ID,
			recipeId: null,
			servings: 2,
			calories: 120,
			protein: 20,
			carbs: 8,
			fat: 1,
			fiber: 0
		});
		expect(appended().entry).toMatchObject({ foodId: FOOD_ID, mealType: 'Lunch', servings: 2 });
	});

	test('derives recipe totals from per-serving macros', async () => {
		h.getRecipe.mockResolvedValue({
			name: 'Bowl',
			totalServings: 4,
			calories: 800,
			protein: 40,
			carbs: 100,
			fat: 20,
			fiber: 8
		});
		await runTaskTool('log_food', logInput({ recipeId: RECIPE_ID, servings: 1.5 }), review());
		expect(appended()).toMatchObject({
			name: 'Bowl',
			recipeId: RECIPE_ID,
			calories: 300,
			protein: 15,
			carbs: 37.5,
			fat: 7.5,
			fiber: 3
		});
	});

	test('uses the quick values for one-off estimates and appends to an existing proposal', async () => {
		h.loadRun.mockResolvedValue({
			proposal: { summary: null, items: [{ id: 'old' }] }
		});
		await runTaskTool(
			'log_food',
			logInput({
				quickName: 'Pasta',
				quickCalories: 500,
				quickProtein: 15,
				quickCarbs: 80,
				quickFat: 10,
				quickFiber: 5,
				servings: 2
			}),
			review()
		);
		const proposal = h.transitionFenced.mock.calls[0]![2].proposal;
		expect(proposal.items).toHaveLength(2);
		expect(proposal.items[0]).toEqual({ id: 'old' });
		expect(proposal.items[1]).toMatchObject({
			name: 'Pasta',
			calories: 1000,
			protein: 30,
			carbs: 160,
			fat: 20,
			fiber: 10
		});
	});

	test('treats a quick entry without macros as zero', async () => {
		await runTaskTool('log_food', logInput({ quickName: 'Water', quickCalories: 1 }), review());
		expect(appended()).toMatchObject({ calories: 1, protein: 0, fiber: 0 });
	});
});

const foodInput = (overrides: Record<string, unknown> = {}) => ({
	name: 'Skyr',
	brand: 'Emmi',
	servingSize: 150,
	servingUnit: 'g',
	calories: 90,
	protein: 16,
	carbs: 5,
	fat: 0.2,
	fiber: 0,
	nutrients: [{ nutrient: 'sodium', amount: 40 }],
	barcode: null,
	ingredientsText: '',
	...overrides
});

describe('create_food', () => {
	beforeEach(() => {
		h.findFoodByBarcode.mockResolvedValue(null);
		h.getFood.mockResolvedValue(null);
	});

	test('auto log creates the food through the MCP handler and returns its id', async () => {
		h.handleCreateFood.mockResolvedValue({
			success: true,
			foodId: FOOD_ID,
			food: { id: FOOD_ID, name: 'Skyr', servingSize: 150, servingUnit: 'g', calories: 90 }
		});
		const result = await parsed(runTaskTool('create_food', foodInput(), makeCtx()));
		expect(result.isError).toBe(false);
		expect(result.body).toMatchObject({ foodId: FOOD_ID, name: 'Skyr', calories: 90 });
		const payload = h.handleCreateFood.mock.calls[0]![1];
		expect(h.handleCreateFood.mock.calls[0]![0]).toBe('user-1');
		expect(payload).toMatchObject({ name: 'Skyr', sodium: 40, servingSize: 150 });
		expect(payload).not.toHaveProperty('barcode');
		expect(payload).not.toHaveProperty('ingredientsText');
		expect(h.addOff).toHaveBeenCalledWith('user-1', [{ id: FOOD_ID, barcode: undefined }]);
		expect(h.recordTaskFoods).toHaveBeenCalledWith(expect.anything(), 'task-1', [FOOD_ID]);
	});

	test('auto log adds Open Food Facts detail to a new barcode food', async () => {
		h.handleCreateFood.mockResolvedValue({
			success: true,
			foodId: FOOD_ID,
			food: { id: FOOD_ID, name: 'Skyr', barcode: '7610000000017' }
		});
		const result = await parsed(
			runTaskTool('create_food', foodInput({ barcode: '7610000000017' }), makeCtx())
		);
		expect(result.isError).toBe(false);
		expect(h.addOff).toHaveBeenCalledWith('user-1', [{ id: FOOD_ID, barcode: '7610000000017' }]);
	});

	test('auto log creates an identical food only once per run', async () => {
		h.handleCreateFood.mockResolvedValue({
			success: true,
			foodId: FOOD_ID,
			food: { name: 'Skyr' }
		});
		const ctx = makeCtx();
		const first = await parsed(runTaskTool('create_food', foodInput(), ctx));
		const second = await parsed(runTaskTool('create_food', foodInput(), ctx));
		expect(second.body).toEqual(first.body);
		expect(h.handleCreateFood).toHaveBeenCalledTimes(1);
	});

	test('auto log refuses a barcode the user already has and names that food', async () => {
		h.findFoodByBarcode.mockResolvedValue({ id: FOOD_ID, name: 'Skyr' });
		const result = await parsed(runTaskTool('create_food', foodInput({ barcode: '1' }), makeCtx()));
		expect(result.isError).toBe(true);
		expect(result.body.error).toContain(FOOD_ID);
		expect(h.handleCreateFood).not.toHaveBeenCalled();
	});

	test('surfaces a rejected create as a tool error', async () => {
		h.handleCreateFood.mockResolvedValue({
			error: 'A food with barcode 1 already exists: "Skyr"'
		});
		const result = await parsed(runTaskTool('create_food', foodInput({ barcode: '1' }), makeCtx()));
		expect(result.isError).toBe(true);
		expect(result.body.error).toContain('already exists');
	});

	test('rejects invalid nutrition values with validation issues', async () => {
		const result = await parsed(
			runTaskTool('create_food', foodInput({ servingUnit: 'bucket', calories: -1 }), makeCtx())
		);
		expect(result.isError).toBe(true);
		expect(result.body.error).toBe('validation_failed');
		expect(h.handleCreateFood).not.toHaveBeenCalled();
	});

	test('review mode writes nothing and returns a provisional id', async () => {
		const ctx = makeCtx({ mode: 'review' });
		const result = await parsed(runTaskTool('create_food', foodInput(), ctx));
		expect(result.isError).toBe(false);
		expect(result.body.foodId).toMatch(/^[0-9a-f-]{36}$/);
		expect(result.body.note).toContain('only if the user accepts');
		expect(h.handleCreateFood).not.toHaveBeenCalled();
		expect(h.transitionFenced).not.toHaveBeenCalled();
		expect(h.addOff).not.toHaveBeenCalled();
		expect(h.recordTaskFoods).not.toHaveBeenCalled();
		expect(ctx.foods.get(result.body.foodId)).toMatchObject({ name: 'Skyr', sodium: 40 });
	});

	test('review mode returns the same provisional id for an identical food', async () => {
		const ctx = makeCtx({ mode: 'review' });
		const first = await parsed(runTaskTool('create_food', foodInput(), ctx));
		const second = await parsed(runTaskTool('create_food', foodInput(), ctx));
		expect(second.body.foodId).toBe(first.body.foodId);
		expect(ctx.foods.size).toBe(1);
	});

	test('review mode points to an existing food with the same barcode', async () => {
		h.findFoodByBarcode.mockResolvedValue({ id: FOOD_ID, name: 'Skyr' });
		const result = await parsed(
			runTaskTool('create_food', foodInput({ barcode: '7612345' }), makeCtx({ mode: 'review' }))
		);
		expect(result.isError).toBe(true);
		expect(result.body.error).toContain(FOOD_ID);
	});

	test('a provisional food can be logged and the proposal item carries the food payload', async () => {
		const ctx = makeCtx({ mode: 'review' });
		const created = await parsed(runTaskTool('create_food', foodInput(), ctx));
		const logged = await parsed(
			runTaskTool('log_food', logInput({ foodId: created.body.foodId, servings: 2 }), ctx)
		);
		expect(logged.isError).toBe(false);
		expect(h.getFood).not.toHaveBeenCalled();
		const item = h.transitionFenced.mock.calls.at(-1)![2].proposal.items.at(-1);
		expect(item).toMatchObject({
			name: 'Skyr',
			foodId: created.body.foodId,
			calories: 180,
			protein: 32,
			food: { name: 'Skyr', brand: 'Emmi', servingSize: 150, servingUnit: 'g' }
		});
		expect(item.entry).toMatchObject({ foodId: created.body.foodId });
	});

	test('an unknown foodId is still rejected in review mode', async () => {
		h.getFood.mockResolvedValue(null);
		const result = await parsed(
			runTaskTool('log_food', logInput({ foodId: FOOD_ID }), makeCtx({ mode: 'review' }))
		);
		expect(result.isError).toBe(true);
	});

	test('offers the whole nutrient catalog through the nutrients list', () => {
		const tool = taskTools(false).find((candidate) => candidate.name === 'create_food')!;
		const schema = tool.input_schema as {
			properties: Record<string, { items?: { properties: { nutrient: { enum: string[] } } } }>;
		};
		expect(tool.strict).toBe(true);
		expect(schema.properties.nutrients!.items!.properties.nutrient.enum).toEqual(
			expect.arrayContaining(['sodium', 'calcium', 'vitaminD', 'omega3'])
		);
		expect(Object.keys(schema.properties)).not.toContain('isFavorite');
	});

	test('rejects a nutrient that is not in the catalog', async () => {
		const result = await parsed(
			runTaskTool(
				'create_food',
				foodInput({ nutrients: [{ nutrient: 'magic', amount: 1 }] }),
				makeCtx()
			)
		);
		expect(result.isError).toBe(true);
		expect(h.handleCreateFood).not.toHaveBeenCalled();
	});
});

const SR_PEAR = toFdcFood(
	JSON.parse(readFileSync(join(__dirname, '../../fixtures/fdc/food-169118-sr-legacy.json'), 'utf8'))
);

const pearInput = (overrides: Record<string, unknown> = {}) =>
	foodInput({
		name: 'Pear',
		brand: null,
		servingSize: 178,
		servingUnit: 'g',
		calories: 101,
		protein: 0.6,
		carbs: 27,
		fat: 0.2,
		fiber: 5.5,
		nutrients: [{ nutrient: 'sodium', amount: 5 }],
		fdcId: 169118,
		...overrides
	});

describe('search_nutrient_database', () => {
	test('returns compact candidates with macros per 100 g and the nutrient coverage', async () => {
		h.searchFdcFoods.mockResolvedValue([SR_PEAR]);
		const result = await parsed(
			runTaskTool('search_nutrient_database', { query: 'pear raw' }, makeCtx())
		);
		expect(h.searchFdcFoods).toHaveBeenCalledWith('user-1', 'pear raw', undefined);
		expect(result.isError).toBe(false);
		expect(result.body).toEqual({
			foods: [
				{
					fdcId: 169118,
					description: 'Pears, raw',
					dataType: 'SR Legacy',
					per100g: { calories: 57, protein: 0.36, carbs: 15.23, fat: 0.14, fiber: 3.1 },
					nutrientCount: 32
				}
			]
		});
	});

	test('six candidates stay far below the result cap', async () => {
		h.searchFdcFoods.mockResolvedValue(Array.from({ length: 6 }, () => SR_PEAR));
		const result = await runTaskTool('search_nutrient_database', { query: 'pear' }, makeCtx());
		expect(result.content.length).toBeLessThan(2000);
	});

	test('says so when nothing matches', async () => {
		h.searchFdcFoods.mockResolvedValue([]);
		const { body } = await parsed(
			runTaskTool('search_nutrient_database', { query: 'zzz' }, makeCtx())
		);
		expect(body.foods).toEqual([]);
		expect(body.note).toContain('English');
	});

	test('returns database failures and blank queries to the model', async () => {
		h.searchFdcFoods.mockRejectedValue(new NutrientDatabaseError('busy'));
		expect(
			await parsed(runTaskTool('search_nutrient_database', { query: 'pear' }, makeCtx()))
		).toMatchObject({ isError: true, body: { error: 'busy' } });
		const blank = await parsed(runTaskTool('search_nutrient_database', { query: '  ' }, makeCtx()));
		expect(blank.body.error).toBe('validation_failed');
	});
});

describe('create_food with a nutrient database record', () => {
	beforeEach(() => {
		h.findFoodByBarcode.mockResolvedValue(null);
		h.getFdcFood.mockResolvedValue(SR_PEAR);
		h.handleCreateFood.mockImplementation(async (_userId: string, payload: unknown) => ({
			success: true,
			foodId: FOOD_ID,
			food: { id: FOOD_ID, ...(payload as Record<string, unknown>) }
		}));
	});

	test('auto log stores every nutrient the model did not pass, scaled to the serving', async () => {
		const result = await parsed(runTaskTool('create_food', pearInput(), makeCtx()));
		expect(h.getFdcFood).toHaveBeenCalledWith('user-1', 169118, undefined);
		const payload = h.handleCreateFood.mock.calls[0]![1];
		expect(payload).toMatchObject({
			calories: 101,
			protein: 0.6,
			sodium: 5,
			vitaminC: 7.654,
			potassium: 206.48,
			vitaminK: 7.832,
			fluoride: 0.0039
		});
		expect(payload).not.toHaveProperty('fdcId');
		expect(payload).not.toHaveProperty('omega3');
		expect(result.body).toMatchObject({
			foodId: FOOD_ID,
			nutrientSource: {
				database: 'USDA FoodData Central',
				fdcId: 169118,
				description: 'Pears, raw',
				dataType: 'SR Legacy',
				filled: 31,
				keptYourValues: 1
			}
		});
	});

	test('label values win over the record for every nutrient the model lists', async () => {
		await runTaskTool(
			'create_food',
			pearInput({
				nutrients: [
					{ nutrient: 'vitaminC', amount: 9 },
					{ nutrient: 'potassium', amount: 200 }
				]
			}),
			makeCtx()
		);
		expect(h.handleCreateFood.mock.calls[0]![1]).toMatchObject({
			vitaminC: 9,
			potassium: 200,
			sodium: 1.78
		});
	});

	test('scales a serving in ounces through grams', async () => {
		await runTaskTool(
			'create_food',
			pearInput({ servingSize: 6.28, servingUnit: 'oz' }),
			makeCtx()
		);
		expect(h.handleCreateFood.mock.calls[0]![1].vitaminC).toBe(7.6555);
	});

	test.each([
		['ml', 'auto_log'],
		['cup', 'auto_log'],
		['ml', 'review'],
		['fl_oz', 'review']
	] as const)(
		'refuses a record for a serving in %s in %s mode before anything is created',
		async (unit, mode) => {
			const ctx = makeCtx({ mode });
			const result = await parsed(
				runTaskTool('create_food', pearInput({ servingSize: 250, servingUnit: unit }), ctx)
			);
			expect(result.isError).toBe(true);
			expect(result.body.error).toContain('only be applied to a serving given in g, kg, oz or lb');
			expect(result.body.error).toContain('pass fdcId 0');
			expect(h.handleCreateFood).not.toHaveBeenCalled();
			expect(h.getFdcFood).not.toHaveBeenCalled();
			expect(ctx.foods.size).toBe(0);
			expect(ctx.createdFoods.size).toBe(0);
		}
	);

	test('the same food in millilitres without a record is created', async () => {
		const ctx = makeCtx();
		await runTaskTool(
			'create_food',
			pearInput({ servingSize: 250, servingUnit: 'ml', fdcId: null }),
			ctx
		);
		expect(h.handleCreateFood).toHaveBeenCalledTimes(1);
		expect(ctx.createdFoods.size).toBe(1);
	});

	test('review mode carries the filled values in the provisional food and the proposal', async () => {
		const ctx = makeCtx({ mode: 'review' });
		const created = await parsed(runTaskTool('create_food', pearInput(), ctx));
		expect(h.handleCreateFood).not.toHaveBeenCalled();
		expect(created.body.nutrientSource).toMatchObject({ filled: 31 });
		expect(ctx.foods.get(created.body.foodId)).toMatchObject({
			sodium: 5,
			vitaminC: 7.654,
			potassium: 206.48
		});
		await runTaskTool('log_food', logInput({ foodId: created.body.foodId }), ctx);
		const item = h.transitionFenced.mock.calls.at(-1)![2].proposal.items.at(-1);
		expect(item.food).toMatchObject({ name: 'Pear', vitaminC: 7.654, sodium: 5 });
	});

	test('refuses a serving that carries per-100 g values and returns the record values', async () => {
		const result = await parsed(
			runTaskTool(
				'create_food',
				pearInput({ calories: 57, protein: 0.36, carbs: 15.23, fat: 0.14, fiber: 3.1 }),
				makeCtx()
			)
		);
		expect(result.isError).toBe(true);
		expect(result.body.error).toContain('calories, carbs for 178 g do not match record 169118');
		expect(result.body.error).toContain(
			'If you took these numbers from the database, use recordPerServing instead.'
		);
		expect(result.body.error).toContain(
			'If they come from a label or Open Food Facts, keep them and pick another record or pass fdcId 0.'
		);
		expect(result.body.recordPerServing).toEqual({
			calories: 101,
			protein: 0.6,
			carbs: 27.1,
			carbsWithoutFiber: 21.6,
			fat: 0.2,
			fiber: 5.5
		});
		expect(h.handleCreateFood).not.toHaveBeenCalled();
	});

	test('refuses another food in review mode as well and stores nothing', async () => {
		const ctx = makeCtx({ mode: 'review' });
		const result = await parsed(
			runTaskTool(
				'create_food',
				pearInput({ servingSize: 100, calories: 41, protein: 0.73, carbs: 9.57, fat: 0.51 }),
				ctx
			)
		);
		expect(result.isError).toBe(true);
		expect(ctx.foods.size).toBe(0);
	});

	test('accepts only records the search returned in this task', async () => {
		const ctx = makeCtx({ nutrientRecords: new Set<number>() });
		const refused = await parsed(runTaskTool('create_food', pearInput(), ctx));
		expect(refused.isError).toBe(true);
		expect(refused.body.error).toContain('did not come from search_nutrient_database');
		expect(h.getFdcFood).not.toHaveBeenCalled();
		h.searchFdcFoods.mockResolvedValue([SR_PEAR]);
		await runTaskTool('search_nutrient_database', { query: 'pear raw' }, ctx);
		expect([...ctx.nutrientRecords]).toEqual([169118]);
		expect((await parsed(runTaskTool('create_food', pearInput(), ctx))).isError).toBe(false);
	});

	test('a task abort during a lookup ends the run instead of becoming a tool error', async () => {
		const controller = new AbortController();
		h.getFdcFood.mockImplementation(async () => {
			controller.abort();
			throw new DOMException('aborted', 'AbortError');
		});
		await expect(
			runTaskTool('create_food', pearInput(), makeCtx({ signal: controller.signal }))
		).rejects.toBeInstanceOf(ClaudeAbortedError);
	});

	test('a database failure becomes a tool error and creates nothing', async () => {
		h.getFdcFood.mockRejectedValue(new NutrientDatabaseError('FoodData Central has no record 1.'));
		const result = await parsed(runTaskTool('create_food', pearInput({ fdcId: 1 }), makeCtx()));
		expect(result).toMatchObject({
			isError: true,
			body: { error: 'FoodData Central has no record 1.' }
		});
		expect(h.handleCreateFood).not.toHaveBeenCalled();
	});

	test('an identical request is answered from the run without a second lookup', async () => {
		const ctx = makeCtx();
		await runTaskTool('create_food', pearInput(), ctx);
		await runTaskTool('create_food', pearInput(), ctx);
		expect(h.getFdcFood).toHaveBeenCalledTimes(1);
		expect(h.handleCreateFood).toHaveBeenCalledTimes(1);
	});

	test.each([null, 0])('without a record (fdcId %s) nothing is looked up', async (fdcId) => {
		await runTaskTool('create_food', pearInput({ fdcId }), makeCtx());
		expect(h.getFdcFood).not.toHaveBeenCalled();
		expect(h.handleCreateFood.mock.calls[0]![1]).not.toHaveProperty('vitaminC');
	});

	test('fdcId 0 and null name the same food, so it is created once', async () => {
		const ctx = makeCtx();
		await runTaskTool('create_food', pearInput({ fdcId: 0 }), ctx);
		await runTaskTool('create_food', pearInput({ fdcId: null }), ctx);
		expect(h.handleCreateFood).toHaveBeenCalledTimes(1);
	});

	test('the record id is declared only with the database', () => {
		const createFood = (database: boolean) =>
			taskTools(database).find((tool) => tool.name === 'create_food')!.input_schema
				.properties as Record<string, Record<string, unknown>>;
		expect(createFood(true).fdcId).toMatchObject({ type: 'integer' });
		expect(createFood(true).fdcId).not.toHaveProperty('anyOf');
		expect(createFood(false)).not.toHaveProperty('fdcId');
		expect(taskTools(true).map((tool) => tool.name)).toContain('search_nutrient_database');
		expect(taskTools(false).map((tool) => tool.name)).not.toContain('search_nutrient_database');
	});
});

describe('taskTools', () => {
	test('has a definition for every tool the executor handles', () => {
		expect(taskTools(false)).toHaveLength(10);
		expect(taskTools(true)).toHaveLength(11);
	});

	test('leaves out create_food when creating foods is off and describes nothing it cannot do', () => {
		const names = taskTools(true, false).map((tool) => tool.name);
		expect(names).not.toContain('create_food');
		expect(names).toHaveLength(10);
		expect(taskTools(true, false).at(-1)?.cache_control).toEqual({ type: 'ephemeral' });
		const text = JSON.stringify(taskTools(true, false));
		expect(text).not.toContain('create_food');
		expect(taskTools(true, false)).toBe(taskTools(true, false));
	});
});

const BOTTLE_BARCODE = '7612345678900';
const offProduct = (overrides: Record<string, unknown> = {}) => ({
	found: true,
	source: 'openfoodfacts',
	barcode: BOTTLE_BARCODE,
	name: 'Iced tea',
	servingSize: 100,
	servingUnit: 'g',
	calories: 18,
	protein: 0,
	carbs: 4.4,
	fat: 0,
	fiber: 0,
	quantity: '500 ml',
	servingDescription: null,
	...overrides
});

const assistant = (overrides: Record<string, unknown> = {}) => ({
	assistant: { realServings: true, createFoods: true, ...overrides }
});

describe('Open Food Facts products for the model', () => {
	test('a drink is per 100 ml and carries the serving printed on the pack', async () => {
		h.handleFindFoodByBarcode.mockResolvedValue(
			offProduct({ quantity: '330 ml', servingDescription: '1 can (330 ml)' })
		);
		const { body } = await parsed(
			runTaskTool('find_food_by_barcode', { barcode: BOTTLE_BARCODE }, makeCtx())
		);
		expect(body).toMatchObject({
			nutritionBasis: 'per 100 ml',
			quantity: '330 ml',
			servingDescription: '1 can (330 ml)',
			suggestedServing: {
				servingSize: 330,
				servingUnit: 'ml',
				multiplyValuesBy: 3.3,
				because: 'single-serve container: the whole container is one serving'
			}
		});
		expect(body).not.toHaveProperty('servingSize');
		expect(body).not.toHaveProperty('servingUnit');
	});

	test('a label serving is suggested as such', async () => {
		h.handleFindFoodByBarcode.mockResolvedValue(
			offProduct({ name: 'Bread', quantity: '750 g', servingDescription: '1 slice (67 g)' })
		);
		const { body } = await parsed(
			runTaskTool('find_food_by_barcode', { barcode: BOTTLE_BARCODE }, makeCtx())
		);
		expect(body).toMatchObject({
			nutritionBasis: 'per 100 g',
			suggestedServing: {
				servingSize: 67,
				servingUnit: 'g',
				multiplyValuesBy: 0.67,
				because: 'the serving printed on the pack'
			}
		});
	});

	test('no serving is suggested when the user wants every food per 100', async () => {
		h.handleFindFoodByBarcode.mockResolvedValue(offProduct());
		const { body } = await parsed(
			runTaskTool(
				'find_food_by_barcode',
				{ barcode: BOTTLE_BARCODE },
				makeCtx(assistant({ realServings: false }))
			)
		);
		expect(body.nutritionBasis).toBe('per 100 ml');
		expect(body).not.toHaveProperty('suggestedServing');
	});

	test('the hint points to a quick entry when creating foods is off', async () => {
		h.handleFindFoodByBarcode.mockResolvedValue(offProduct());
		const { body } = await parsed(
			runTaskTool(
				'find_food_by_barcode',
				{ barcode: BOTTLE_BARCODE },
				makeCtx(assistant({ createFoods: false }))
			)
		);
		expect(body.hint).toContain('Log a quick entry');
		expect(body.hint).not.toContain('create_food');
	});

	test('search results are per 100 ml too', async () => {
		h.handleSearchOpenFoodFacts.mockResolvedValue({ products: [offProduct()], count: 1 });
		const { body } = await parsed(
			runTaskTool('search_openfoodfacts', { query: 'tea', limit: 5 }, makeCtx())
		);
		expect(body.products[0]).toMatchObject({
			nutritionBasis: 'per 100 ml',
			suggestedServing: { servingSize: 500, servingUnit: 'ml', multiplyValuesBy: 5 }
		});
	});

	test('a user food found by barcode is passed through untouched', async () => {
		h.handleFindFoodByBarcode.mockResolvedValue({
			found: true,
			source: 'database',
			id: FOOD_ID,
			name: 'Tea',
			servingSize: 330,
			servingUnit: 'ml'
		});
		const { body } = await parsed(
			runTaskTool('find_food_by_barcode', { barcode: BOTTLE_BARCODE }, makeCtx())
		);
		expect(body).toEqual({
			found: true,
			source: 'database',
			id: FOOD_ID,
			name: 'Tea',
			servingSize: 330,
			servingUnit: 'ml'
		});
	});
});

describe('create_food checks the serving against the Open Food Facts product it names', () => {
	const tea = (overrides: Record<string, unknown> = {}) =>
		foodInput({
			name: 'Iced tea',
			brand: null,
			barcode: BOTTLE_BARCODE,
			servingSize: 500,
			servingUnit: 'ml',
			calories: 90,
			protein: 0,
			carbs: 22,
			fat: 0,
			fiber: 0,
			nutrients: [],
			...overrides
		});

	const withTea = async (ctx = makeCtx(assistant())) => {
		h.handleFindFoodByBarcode.mockResolvedValue(offProduct());
		await runTaskTool('find_food_by_barcode', { barcode: BOTTLE_BARCODE }, ctx);
		return ctx;
	};

	beforeEach(() => {
		h.findFoodByBarcode.mockResolvedValue(null);
		h.getFood.mockResolvedValue(null);
		h.handleCreateFood.mockResolvedValue({
			success: true,
			foodId: FOOD_ID,
			food: { id: FOOD_ID, name: 'Iced tea' }
		});
	});

	test('creates a food whose unit, serving and values fit the product', async () => {
		const ctx = await withTea();
		const result = await parsed(runTaskTool('create_food', tea(), ctx));
		expect(result.isError).toBe(false);
		expect(h.handleCreateFood).toHaveBeenCalledTimes(1);
	});

	test('refuses a liquid stored in grams once, then lets an unchanged repeat through', async () => {
		const ctx = await withTea();
		const input = tea({ servingUnit: 'g' });
		const first = await parsed(runTaskTool('create_food', input, ctx));
		expect(first.isError).toBe(true);
		expect(first.body.error).toContain('it is a liquid');
		expect(first.body.error).toContain('Nothing was created');
		expect(h.handleCreateFood).not.toHaveBeenCalled();
		const repeat = await parsed(runTaskTool('create_food', input, ctx));
		expect(repeat.isError).toBe(false);
		expect(h.handleCreateFood).toHaveBeenCalledTimes(1);
	});

	test('refuses 100 where the pack has a serving and says what to use', async () => {
		const ctx = await withTea();
		const result = await parsed(
			runTaskTool('create_food', tea({ servingSize: 100, calories: 18, carbs: 4.4 }), ctx)
		);
		expect(result.isError).toBe(true);
		expect(result.body.error).toContain('"500 ml"');
		expect(result.body.error).toContain('servingSize 500 ml');
		expect(result.body.error).toContain('multiply every per-100 value by 5');
	});

	test('does not ask for the pack serving when every food is kept per 100', async () => {
		const ctx = await withTea(makeCtx(assistant({ realServings: false })));
		const result = await parsed(
			runTaskTool('create_food', tea({ servingSize: 100, calories: 18, carbs: 4.4 }), ctx)
		);
		expect(result.isError).toBe(false);
	});

	test('refuses values left per 100 for a larger serving', async () => {
		const ctx = await withTea();
		const result = await parsed(runTaskTool('create_food', tea({ calories: 18, carbs: 4.4 }), ctx));
		expect(result.isError).toBe(true);
		expect(result.body.error).toContain('calories');
		expect(result.body.error).toContain('multiply them by servingSize');
	});

	test('a swissFoodId does not turn off the value check: a barcode food takes nothing from it', async () => {
		const ctx = await withTea(
			makeCtx({ ...assistant(), swissRecords: new Map([[290, SWISS_EGG]]) })
		);
		const result = await parsed(
			runTaskTool('create_food', tea({ calories: 18, carbs: 4.4, swissFoodId: 290 }), ctx)
		);
		expect(result.isError).toBe(true);
		expect(result.body.error).toContain('calories');
		expect(h.handleCreateFood).not.toHaveBeenCalled();
	});

	test('does not check a food whose barcode the model did not look up', async () => {
		const result = await parsed(
			runTaskTool('create_food', tea({ servingUnit: 'g', servingSize: 100 }), makeCtx(assistant()))
		);
		expect(result.isError).toBe(false);
	});
});

describe('create_food stores unknown nutrients as empty', () => {
	beforeEach(() => {
		h.findFoodByBarcode.mockResolvedValue(null);
		h.getFood.mockResolvedValue(null);
		h.handleCreateFood.mockResolvedValue({
			success: true,
			foodId: FOOD_ID,
			food: { id: FOOD_ID, name: 'Skyr', sodium: 40, sugar: 0 }
		});
	});

	test('drops a 0 for vitamins and minerals, keeps one a label declares, and says so', async () => {
		const result = await parsed(
			runTaskTool(
				'create_food',
				foodInput({
					nutrients: [
						{ nutrient: 'vitaminC', amount: 0 },
						{ nutrient: 'iron', amount: 0 },
						{ nutrient: 'sugar', amount: 0 },
						{ nutrient: 'sodium', amount: 40 },
						{ nutrient: 'calcium', amount: 120 }
					]
				}),
				makeCtx()
			)
		);
		const payload = h.handleCreateFood.mock.calls[0]![1];
		expect(payload).toMatchObject({ sugar: 0, sodium: 40, calcium: 120 });
		expect(payload).not.toHaveProperty('vitaminC');
		expect(payload).not.toHaveProperty('iron');
		expect(result.body.droppedZeros).toEqual({
			nutrients: ['vitaminC', 'iron'],
			reason: expect.stringContaining('nobody entered')
		});
	});

	test('reports the nutrients the saved food has, Open Food Facts detail included', async () => {
		h.getFood.mockResolvedValue({
			id: FOOD_ID,
			name: 'Skyr',
			sodium: 40,
			vitaminC: 3,
			iron: null,
			sugar: 0
		});
		const result = await parsed(runTaskTool('create_food', foodInput(), makeCtx()));
		expect(result.body.nutrientsStored).toEqual(['sugar', 'sodium', 'vitaminC']);
		expect(h.getFood).toHaveBeenCalledWith('user-1', FOOD_ID);
	});

	test('reports the nutrients a staged food has in review mode', async () => {
		const result = await parsed(
			runTaskTool(
				'create_food',
				foodInput({ nutrients: [{ nutrient: 'calcium', amount: 120 }] }),
				makeCtx({ mode: 'review' })
			)
		);
		expect(result.body.nutrientsStored).toEqual(['calcium']);
	});
});

const SWISS_EGG = {
	foodId: 290,
	lang: 'de',
	dbid: 351760,
	name: 'Hühnerei, ganz, roh',
	category: 'Eier',
	generic: true,
	nutrients: {
		calories: 140,
		protein: 12.6,
		carbs: 0.3,
		fat: 9.8,
		fiber: 0,
		vitaminA: 112,
		vitaminB12: 1.31,
		vitaminC: 0,
		sodium: 150,
		iodine: 39,
		iron: null
	},
	dbVersion: 'V 7.1',
	fetchedAt: new Date('2026-12-08T00:00:00Z')
};

const eggInput = (overrides: Record<string, unknown> = {}) =>
	foodInput({
		name: 'Hühnerei',
		brand: null,
		servingSize: 60,
		servingUnit: 'g',
		calories: 84,
		protein: 7.56,
		carbs: 0.18,
		fat: 5.88,
		fiber: 0,
		nutrients: [{ nutrient: 'sodium', amount: 80 }],
		swissFoodId: 290,
		...overrides
	});

describe('search_swiss_food_database', () => {
	test('searches in the task language and returns compact records per 100 g', async () => {
		h.swissSearch.mockResolvedValue({ foods: [SWISS_EGG], unavailable: false });
		const ctx = makeCtx({ locale: 'de' });
		const result = await parsed(
			runTaskTool('search_swiss_food_database', { query: ' Hühnerei ' }, ctx)
		);
		expect(h.swissSearch).toHaveBeenCalledWith('Hühnerei', 'de', {
			userId: 'user-1',
			limit: 8,
			budgetMs: 20_000
		});
		expect(result.isError).toBe(false);
		expect(result.body).toEqual({
			foods: [
				{
					swissFoodId: 290,
					name: 'Hühnerei, ganz, roh',
					category: 'Eier',
					per100g: { calories: 140, protein: 12.6, carbs: 0.3, fat: 9.8, fiber: 0 },
					nutrientCount: 5
				}
			],
			source: 'Schweizer Nährwertdatenbank, BLV'
		});
		expect([...(ctx as { swissRecords?: Map<number, unknown> }).swissRecords!.keys()]).toEqual([
			290
		]);
	});

	test('says when nothing matched and when the database did not answer', async () => {
		h.swissSearch.mockResolvedValue({ foods: [], unavailable: false });
		const none = await parsed(
			runTaskTool('search_swiss_food_database', { query: 'zzz' }, makeCtx())
		);
		expect(none.body).toMatchObject({
			foods: [],
			source: 'Swiss Food Composition Database, FSVO',
			note: expect.stringContaining('No records')
		});
		h.swissSearch.mockResolvedValue({ foods: [], unavailable: true });
		const down = await parsed(
			runTaskTool('search_swiss_food_database', { query: 'ei' }, makeCtx())
		);
		expect(down.body).toMatchObject({
			unavailable: true,
			hint: expect.stringContaining('not an empty result')
		});
		expect(down.body).not.toHaveProperty('note');
		const blank = await parsed(
			runTaskTool('search_swiss_food_database', { query: ' ' }, makeCtx())
		);
		expect(blank.body.error).toBe('validation_failed');
	});

	test('is offered in every tool set, before Open Food Facts results are used to create foods', () => {
		for (const database of [true, false]) {
			for (const createFoods of [true, false]) {
				const tools = taskTools(database, createFoods);
				const swiss = tools.find((tool) => tool.name === 'search_swiss_food_database')!;
				expect(swiss.strict).toBe(true);
				expect(swiss.description).toContain('swissFoodId');
				expect(swiss.description?.includes('create_food')).toBe(createFoods);
			}
		}
	});
});

describe('create_food with a Swiss Food Composition Database record', () => {
	const ctxWithEgg = (overrides: Record<string, unknown> = {}) =>
		makeCtx({ swissRecords: new Map([[290, SWISS_EGG]]), locale: 'de', ...overrides });

	beforeEach(() => {
		h.findFoodByBarcode.mockResolvedValue(null);
		h.recordSwissMatch.mockResolvedValue(true);
		h.handleCreateFood.mockImplementation(async (_userId: string, payload: unknown) => ({
			success: true,
			foodId: FOOD_ID,
			food: { id: FOOD_ID, ...(payload as Record<string, unknown>) }
		}));
		h.getFood.mockResolvedValue(null);
	});

	test('fills what the model did not list, keeps the source as brand and records the match', async () => {
		const result = await parsed(runTaskTool('create_food', eggInput(), ctxWithEgg()));
		const payload = h.handleCreateFood.mock.calls[0]![1];
		expect(payload).toMatchObject({
			name: 'Hühnerei',
			brand: 'Schweizer Nährwertdatenbank, BLV',
			calories: 84,
			sodium: 80,
			vitaminA: 67.2,
			vitaminB12: 0.786,
			vitaminC: 0,
			iodine: 23.4
		});
		expect(payload).not.toHaveProperty('iron');
		expect(payload).not.toHaveProperty('swissFoodId');
		expect(h.recordSwissMatch).toHaveBeenCalledWith(FOOD_ID, 290);
		expect(result.body.nutrientSource).toEqual({
			database: 'Swiss Food Composition Database, FSVO',
			url: 'https://naehrwertdaten.ch',
			swissFoodId: 290,
			name: 'Hühnerei, ganz, roh',
			filled: 4,
			keptYourValues: 1
		});
	});

	test('a branded food keeps its own values: nothing is filled or recorded, and the result says so', async () => {
		const result = await parsed(
			runTaskTool('create_food', eggInput({ brand: 'Hofladen' }), ctxWithEgg())
		);
		const payload = h.handleCreateFood.mock.calls[0]![1];
		expect(payload.brand).toBe('Hofladen');
		expect(payload).toMatchObject({ sodium: 80 });
		expect(payload).not.toHaveProperty('vitaminB12');
		expect(h.recordSwissMatch).not.toHaveBeenCalled();
		expect(result.body).not.toHaveProperty('nutrientSource');
		expect(result.body.swissNotApplied).toBe(
			'A branded food keeps its label values. Nothing was filled from swissFoodId 290: the food keeps the values you passed.'
		);
	});

	test('the source as brand, in either language, is no brand of its own', async () => {
		await runTaskTool(
			'create_food',
			eggInput({ brand: 'Swiss Food Composition Database, FSVO' }),
			ctxWithEgg()
		);
		const payload = h.handleCreateFood.mock.calls[0]![1];
		expect(payload).toMatchObject({
			brand: 'Swiss Food Composition Database, FSVO',
			vitaminB12: 0.786
		});
		expect(h.recordSwissMatch).toHaveBeenCalledWith(FOOD_ID, 290);
	});

	test('a food with a barcode keeps its own values, even with a record this task did not search', async () => {
		const result = await parsed(
			runTaskTool('create_food', eggInput({ barcode: '7610000000000' }), makeCtx())
		);
		expect(result.isError).toBe(false);
		const payload = h.handleCreateFood.mock.calls[0]![1];
		expect(payload).not.toHaveProperty('vitaminB12');
		expect(payload.brand ?? null).toBeNull();
		expect(result.body.swissNotApplied).toContain('A food with a barcode is a packaged product');
		expect(h.recordSwissMatch).not.toHaveBeenCalled();
	});

	test('review mode stages the filled food and records nothing yet', async () => {
		const ctx = ctxWithEgg({ mode: 'review' });
		const created = await parsed(runTaskTool('create_food', eggInput(), ctx));
		expect(ctx.foods.get(created.body.foodId)).toMatchObject({ iodine: 23.4 });
		expect(h.recordSwissMatch).not.toHaveBeenCalled();
	});

	test('accepts only records this task searched', async () => {
		const result = await parsed(runTaskTool('create_food', eggInput(), makeCtx()));
		expect(result.isError).toBe(true);
		expect(result.body.error).toContain('did not come from search_swiss_food_database');
		expect(h.handleCreateFood).not.toHaveBeenCalled();
	});

	test('refuses a serving not given by weight', async () => {
		const result = await parsed(
			runTaskTool('create_food', eggInput({ servingUnit: 'ml' }), ctxWithEgg())
		);
		expect(result.body.error).toContain('pass swissFoodId 0');
		expect(h.handleCreateFood).not.toHaveBeenCalled();
	});

	test('refuses macros that do not match the record and returns its values', async () => {
		const result = await parsed(
			runTaskTool('create_food', eggInput({ calories: 140, fat: 9.8, protein: 12.6 }), ctxWithEgg())
		);
		expect(result.isError).toBe(true);
		expect(result.body.error).toContain('do not match record 290 "Hühnerei, ganz, roh"');
		expect(result.body.recordPerServing).toMatchObject({ calories: 84 });
	});

	test('refuses a record from both databases at once', async () => {
		const result = await parsed(
			runTaskTool('create_food', eggInput({ fdcId: 169118 }), ctxWithEgg())
		);
		expect(result.body.error).toContain('one database only');
		expect(h.getFdcFood).not.toHaveBeenCalled();
	});

	test('swissFoodId 0 and null create a plain food, named the same as before', async () => {
		const ctx = ctxWithEgg();
		await runTaskTool('create_food', eggInput({ swissFoodId: 0 }), ctx);
		await runTaskTool('create_food', eggInput({ swissFoodId: null }), ctx);
		expect(h.handleCreateFood).toHaveBeenCalledTimes(1);
		expect(h.handleCreateFood.mock.calls[0]![1]).not.toHaveProperty('vitaminB12');
		expect(h.handleCreateFood.mock.calls[0]![1].brand).toBeUndefined();
		expect(h.recordSwissMatch).not.toHaveBeenCalled();
	});

	test('the record id is a required integer in every create_food', () => {
		for (const database of [true, false]) {
			const properties = taskTools(database).find((tool) => tool.name === 'create_food')!
				.input_schema.properties as Record<string, Record<string, unknown>>;
			expect(properties.swissFoodId).toMatchObject({ type: 'integer' });
		}
	});
});
