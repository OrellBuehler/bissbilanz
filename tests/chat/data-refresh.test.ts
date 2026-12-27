import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '$lib/db';
import type { DexieFood, DexieFoodEntry } from '$lib/db/types';

const mocks = vi.hoisted(() => ({
	entryRefresh: vi.fn(),
	dayPropertiesRefresh: vi.fn(),
	fastingRefresh: vi.fn(),
	favoritesRefresh: vi.fn(),
	foodRefresh: vi.fn(),
	foodFetchById: vi.fn(),
	foodRemoveLocal: vi.fn(),
	goalsRefresh: vi.fn(),
	mealTypeRefresh: vi.fn(),
	preferencesRefresh: vi.fn(),
	recipeRefresh: vi.fn(),
	recipeRefreshById: vi.fn(),
	reminderRefresh: vi.fn(),
	sleepRefresh: vi.fn(),
	supplementRefresh: vi.fn(),
	supplementChecklist: vi.fn(),
	weightRefresh: vi.fn(),
	planRefresh: vi.fn(),
	planRefreshLoaded: vi.fn(),
	shoppingRefresh: vi.fn(),
	captureException: vi.fn(),
	addBreadcrumb: vi.fn()
}));

vi.mock('@sentry/sveltekit', () => ({
	captureException: mocks.captureException,
	addBreadcrumb: mocks.addBreadcrumb
}));
vi.mock('$lib/utils/dates', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/utils/dates')>()),
	today: () => '2026-12-19'
}));
vi.mock('$lib/services/entry-service.svelte', () => ({
	entryService: { refresh: mocks.entryRefresh }
}));
vi.mock('$lib/services/day-properties-service.svelte', () => ({
	dayPropertiesService: { refresh: mocks.dayPropertiesRefresh }
}));
vi.mock('$lib/services/fasting-service.svelte', () => ({
	fastingService: { refresh: mocks.fastingRefresh }
}));
vi.mock('$lib/services/favorites-service.svelte', () => ({
	favoritesService: { refresh: mocks.favoritesRefresh }
}));
vi.mock('$lib/services/food-service.svelte', () => ({
	foodService: {
		refresh: mocks.foodRefresh,
		fetchById: mocks.foodFetchById,
		removeLocal: mocks.foodRemoveLocal
	}
}));
vi.mock('$lib/services/goals-service.svelte', () => ({
	goalsService: { refresh: mocks.goalsRefresh }
}));
vi.mock('$lib/services/meal-type-service.svelte', () => ({
	mealTypeService: { refresh: mocks.mealTypeRefresh }
}));
vi.mock('$lib/services/preferences-service.svelte', () => ({
	preferencesService: { refresh: mocks.preferencesRefresh }
}));
vi.mock('$lib/services/recipe-service.svelte', () => ({
	recipeService: { refresh: mocks.recipeRefresh, refreshById: mocks.recipeRefreshById }
}));
vi.mock('$lib/services/reminder-service.svelte', () => ({
	reminderService: { refresh: mocks.reminderRefresh }
}));
vi.mock('$lib/services/sleep-service.svelte', () => ({
	sleepService: { refresh: mocks.sleepRefresh }
}));
vi.mock('$lib/services/supplement-service.svelte', () => ({
	supplementService: {
		refresh: mocks.supplementRefresh,
		refreshChecklist: mocks.supplementChecklist
	}
}));
vi.mock('$lib/services/weight-service.svelte', () => ({
	weightService: { refresh: mocks.weightRefresh }
}));

vi.mock('$lib/services/meal-plan-service.svelte', () => ({
	mealPlanService: { refresh: mocks.planRefresh, refreshLoaded: mocks.planRefreshLoaded }
}));
vi.mock('$lib/services/shopping-service.svelte', () => ({
	shoppingService: { refresh: mocks.shoppingRefresh }
}));

import { refreshChatChanges } from '$lib/chat/data-refresh';
import { planOf } from '$lib/chat/refresh-plan';
import { DELTA_KEY } from '$lib/services/food-delta';
import { shiftDate } from '$lib/utils/dates';

const entry = (id: string, date: string, extra: Partial<DexieFoodEntry> = {}): DexieFoodEntry =>
	({ id, date, foodId: null, recipeId: null, ...extra }) as DexieFoodEntry;

const food = (id: string): DexieFood => ({ id, name: id, kind: 'food' }) as unknown as DexieFood;

const entryDays = () => mocks.entryRefresh.mock.calls.map(([day]) => day as string).sort();

beforeEach(async () => {
	await Promise.all(db.tables.map((table) => table.clear()));
	for (const mock of Object.values(mocks)) mock.mockReset();
	mocks.foodFetchById.mockResolvedValue({
		data: undefined,
		response: new Response(null, { status: 500 })
	});
	vi.stubGlobal('navigator', { onLine: true });
});

describe('refreshChatChanges', () => {
	it('reloads the named span of the meal plan, or what was shown when no days are named', async () => {
		await refreshChatChanges(
			planOf(['mealPlan'], [{ domain: 'mealPlan', dates: ['2026-12-28', '2026-12-21'] }])
		);
		expect(mocks.planRefresh.mock.calls).toEqual([['2026-12-21', '2026-12-28']]);
		await refreshChatChanges(planOf(['mealPlan', 'shopping'], []));
		expect(mocks.planRefreshLoaded).toHaveBeenCalledTimes(1);
		expect(mocks.shoppingRefresh).toHaveBeenCalledTimes(1);
	});

	it('does nothing for an empty plan and for domains it does not know', async () => {
		await refreshChatChanges(planOf([], []));
		await refreshChatChanges(planOf(['somethingNew'], []));
		for (const [name, mock] of Object.entries(mocks)) {
			if (name !== 'captureException' && name !== 'addBreadcrumb')
				expect(mock).not.toHaveBeenCalled();
		}
	});

	it('refreshes the named days of entries and the day details, newest first', async () => {
		await refreshChatChanges(
			planOf(
				['entries', 'dayProperties'],
				[
					{ domain: 'entries', dates: ['2026-12-18', '2026-12-17'] },
					{ domain: 'dayProperties', dates: ['2026-12-16'] }
				]
			)
		);
		expect(entryDays()).toEqual(['2026-12-17', '2026-12-18']);
		expect(mocks.dayPropertiesRefresh.mock.calls).toEqual([['2026-12-16']]);
		expect(mocks.foodRefresh).not.toHaveBeenCalled();
	});

	it('refreshes today, the viewed day and the cached recent days when entries have no days', async () => {
		await db.foodEntries.bulkPut([
			entry('a', '2026-12-10'),
			entry('b', '2026-12-18'),
			entry('c', '2026-11-01')
		]);
		await refreshChatChanges(planOf(['entries'], []), ['2026-12-15']);
		expect(entryDays()).toEqual(['2026-12-10', '2026-12-15', '2026-12-18', '2026-12-19']);
	});

	it('limits a refresh to the newest 31 days', async () => {
		const dates = Array.from({ length: 40 }, (_, i) => shiftDate('2026-12-19', -i));
		await refreshChatChanges(planOf(['entries'], [{ domain: 'entries', dates }]));
		expect(mocks.entryRefresh).toHaveBeenCalledTimes(31);
		expect(entryDays()[0]).toBe(shiftDate('2026-12-19', -30));
	});

	it('refreshes the days that use a changed food or recipe, and asks for the food again', async () => {
		await db.foods.put(food('f1'));
		await db.foodEntries.bulkPut([
			entry('a', '2026-12-18', { foodId: 'f1' }),
			entry('b', '2026-12-17', { recipeId: 'r1' }),
			entry('c', '2026-12-16', { foodId: 'other' }),
			entry('d', '2026-10-01', { foodId: 'f1' })
		]);
		mocks.foodFetchById.mockResolvedValue({
			data: { food: { id: 'f1', name: 'edited' } },
			response: new Response('{}', { status: 200 })
		});
		await refreshChatChanges(
			planOf(
				['foods', 'recipes'],
				[
					{ domain: 'foods', ids: ['f1', 'unknown'] },
					{ domain: 'recipes', ids: ['r1'] }
				]
			)
		);
		expect(entryDays()).toEqual(['2026-12-17', '2026-12-18']);
		expect(mocks.foodRefresh).toHaveBeenCalledOnce();
		expect(mocks.foodFetchById.mock.calls).toEqual([['f1']]);
		expect((await db.foods.get('f1'))?.name).toBe('edited');
		expect(mocks.favoritesRefresh).toHaveBeenCalledOnce();
		expect(mocks.recipeRefresh).toHaveBeenCalledOnce();
		expect(mocks.recipeRefreshById.mock.calls).toEqual([['r1']]);
		expect(await db.syncMeta.get(DELTA_KEY)).toBeUndefined();
	});

	it('drops a food the server no longer has', async () => {
		await db.foods.put(food('gone'));
		mocks.foodFetchById.mockResolvedValue({
			data: undefined,
			response: new Response(null, { status: 404 })
		});
		await refreshChatChanges(planOf(['foods'], [{ domain: 'foods', ids: ['gone'] }]));
		expect(mocks.foodRemoveLocal.mock.calls).toEqual([[['gone']]]);
	});

	it('keeps a food whose lookup failed for another reason', async () => {
		await db.foods.put(food('kept'));
		await refreshChatChanges(planOf(['foods'], [{ domain: 'foods', ids: ['kept'] }]));
		expect(mocks.foodRemoveLocal).not.toHaveBeenCalled();
		expect(await db.foods.get('kept')).toBeDefined();
	});

	it('reconciles deletions and refreshes the recent days after an unscoped food change', async () => {
		await db.syncMeta.put({
			tableName: DELTA_KEY,
			lastSyncedAt: 1,
			deltaCursor: '2026-12-01T00:00:00.000Z',
			reconciledAt: 12345
		});
		await db.foodEntries.put(entry('a', '2026-12-17'));
		await refreshChatChanges(planOf(['foods'], []));
		expect((await db.syncMeta.get(DELTA_KEY))?.reconciledAt).toBe(0);
		expect((await db.syncMeta.get(DELTA_KEY))?.deltaCursor).toBe('2026-12-01T00:00:00.000Z');
		expect(mocks.foodFetchById).not.toHaveBeenCalled();
		expect(entryDays()).toEqual(['2026-12-17', '2026-12-19']);
		expect(mocks.recipeRefresh).not.toHaveBeenCalled();
	});

	it('refreshes foods and recipes after a label change that names neither', async () => {
		await refreshChatChanges(planOf(['labels'], []));
		expect(mocks.foodRefresh).toHaveBeenCalledOnce();
		expect(mocks.recipeRefresh).toHaveBeenCalledOnce();
		expect(mocks.recipeRefreshById).not.toHaveBeenCalled();
	});

	it('routes each of the other domains to its own refresh', async () => {
		await refreshChatChanges(
			planOf(['goals', 'weight', 'sleep', 'fasting', 'reminders', 'preferences'], [])
		);
		expect(mocks.goalsRefresh).toHaveBeenCalledOnce();
		expect(mocks.weightRefresh).toHaveBeenCalledOnce();
		expect(mocks.sleepRefresh).toHaveBeenCalledOnce();
		expect(mocks.fastingRefresh).toHaveBeenCalledOnce();
		expect(mocks.reminderRefresh).toHaveBeenCalledOnce();
		expect(mocks.preferencesRefresh).toHaveBeenCalledOnce();
		expect(mocks.mealTypeRefresh).not.toHaveBeenCalled();
	});

	it('refreshes the meal types and the preferences that hold their order', async () => {
		await refreshChatChanges(planOf(['mealTypes'], []));
		expect(mocks.mealTypeRefresh).toHaveBeenCalledOnce();
		expect(mocks.preferencesRefresh).toHaveBeenCalledOnce();
	});

	it('refreshes supplements and the checklist of today and the viewed days', async () => {
		await refreshChatChanges(planOf(['supplements'], []), ['2026-12-18']);
		expect(mocks.supplementRefresh).toHaveBeenCalledOnce();
		expect(mocks.supplementChecklist.mock.calls.map(([day]) => day).sort()).toEqual([
			'2026-12-18',
			'2026-12-19'
		]);
	});

	it('reports a failing refresh and still runs the others', async () => {
		mocks.goalsRefresh.mockRejectedValue(new Error('boom'));
		await refreshChatChanges(planOf(['goals', 'weight'], []));
		expect(mocks.weightRefresh).toHaveBeenCalledOnce();
		expect(mocks.captureException).toHaveBeenCalledWith(
			expect.objectContaining({ message: 'boom' }),
			{
				extra: { context: 'chat-data-refresh.goals' }
			}
		);
	});

	it('only leaves a breadcrumb for a refresh that failed offline', async () => {
		vi.stubGlobal('navigator', { onLine: false });
		mocks.goalsRefresh.mockRejectedValue(new TypeError('Failed to fetch'));
		await refreshChatChanges(planOf(['goals'], []));
		expect(mocks.captureException).not.toHaveBeenCalled();
		expect(mocks.addBreadcrumb).toHaveBeenCalledOnce();
	});
});
