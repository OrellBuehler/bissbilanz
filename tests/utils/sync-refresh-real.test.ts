/**
 * The refresh a drain triggers, run through the real reminder, entry and day-properties
 * services against a mocked API client: the touched data is re-read from the server, a
 * row with a write still queued keeps its local value, and a row with nothing queued
 * takes the server copy.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, test, vi, type Mock } from 'vitest';
import type { DexieDayProperties, DexieFoodEntry, DexieReminder } from '$lib/db/types';

vi.mock('@sentry/sveltekit', () => ({
	captureException: vi.fn(),
	captureMessage: vi.fn(),
	addBreadcrumb: vi.fn()
}));
vi.mock('$lib/stores/sync-state.svelte', () => ({
	setSyncing: vi.fn(),
	setPendingCount: vi.fn(),
	setFailedCount: vi.fn(),
	setLastSyncedAt: vi.fn(),
	addSyncError: vi.fn(),
	clearSyncErrors: vi.fn(),
	addSyncConflict: vi.fn(),
	setAuthRequired: vi.fn(),
	setServerDown: vi.fn(),
	getSyncState: () => ({ serverDown: false })
}));
vi.mock('$lib/paraglide/messages', () => ({
	sync_conflict_superseded: () => 'superseded',
	sync_conflict_deleted: () => 'deleted',
	sync_error_item: ({ reason }: { reason: string }) => `rejected: ${reason}`,
	sync_error_gave_up: () => 'gave up',
	sync_error_dependency: () => 'dependency'
}));
vi.mock('$lib/api/client', () => ({ api: { GET: vi.fn() } }));
vi.mock('$lib/services/food-service.svelte', () => ({ foodService: { refresh: vi.fn() } }));
vi.mock('$lib/services/recipe-service.svelte', () => ({ recipeService: { refresh: vi.fn() } }));
vi.mock('$lib/services/goals-service.svelte', () => ({ goalsService: { refresh: vi.fn() } }));
vi.mock('$lib/services/preferences-service.svelte', () => ({
	preferencesService: { refresh: vi.fn() }
}));
vi.mock('$lib/services/supplement-service.svelte', () => ({
	supplementService: { refresh: vi.fn() }
}));
vi.mock('$lib/services/weight-service.svelte', () => ({ weightService: { refresh: vi.fn() } }));
vi.mock('$lib/services/meal-type-service.svelte', () => ({
	mealTypeService: { refresh: vi.fn() }
}));
vi.mock('$lib/services/favorites-service.svelte', () => ({
	favoritesService: { refresh: vi.fn() }
}));
vi.mock('$lib/services/sleep-service.svelte', () => ({ sleepService: { refresh: vi.fn() } }));
vi.mock('$lib/services/fasting-service.svelte', () => ({
	fastingService: { refresh: vi.fn() }
}));

const state = await import('$lib/stores/sync-state.svelte');
const { api } = await import('$lib/api/client');
const { db } = await import('$lib/db');
const { enqueue } = await import('$lib/stores/offline-queue');
const { syncQueue } = await import('$lib/stores/sync');
const { SYNC_CONFLICT_HEADER, SYNC_CONFLICT_SERVER_NEWER } = await import('$lib/sync/contract');
const { dayPropertiesService } = await import('$lib/services/day-properties-service.svelte');

const T0 = Date.UTC(2026, 2, 2, 12, 0, 0);
const DAY = '2026-03-01';
const IN_BACKOFF = { retryCount: 1, nextAttemptAt: T0 + 60_000 };

type Server = {
	reminders: DexieReminder[];
	entries: DexieFoodEntry[];
	dayProperties: DexieDayProperties | null;
};
let server: Server;
let sent: string[];

const reminder = (id: string, time: string): DexieReminder => ({
	id,
	userId: 'u1',
	kind: 'weight',
	mealType: null,
	time,
	weekdays: [0, 1, 2, 3, 4, 5, 6],
	enabled: true,
	createdAt: null,
	updatedAt: null
});

const entry = (id: string, servings: number): DexieFoodEntry => ({
	id,
	foodId: 'f1',
	recipeId: null,
	date: DAY,
	mealType: 'Breakfast',
	servings,
	notes: null,
	foodName: 'Oats',
	calories: 380,
	protein: 13,
	carbs: 60,
	fat: 7,
	fiber: 10,
	servingSize: 100,
	servingUnit: 'g',
	createdAt: null
});

const dayProperties = (waterMl: number, notes: string | null = null): DexieDayProperties => ({
	date: DAY,
	isFastingDay: false,
	notes,
	waterMl,
	activityCalories: null,
	activityCaloriesSource: null,
	activityNote: null
});

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json', ...headers }
	});

const answers = {
	applied: () => json(200, {}),
	superseded: () =>
		json(409, { error: 'superseded' }, { [SYNC_CONFLICT_HEADER]: SYNC_CONFLICT_SERVER_NEWER })
};

function serve(answer: () => Response) {
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string, init: RequestInit) => {
			sent.push(`${init.method} ${url}`);
			return answer();
		})
	);
}

async function settle() {
	for (let i = 0; i < 300; i++) await new Promise<void>((resolve) => setImmediate(resolve));
}

const reads = () => (api.GET as Mock).mock.calls.map(([path, opts]) => [path, opts?.params?.query]);

beforeEach(async () => {
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
	vi.setSystemTime(T0);
	vi.clearAllMocks();
	vi.stubGlobal('navigator', { onLine: true });
	sent = [];
	server = { reminders: [], entries: [], dayProperties: null };
	(api.GET as Mock).mockImplementation(async (path: string) => {
		if (path === '/api/reminders') return { data: { reminders: server.reminders } };
		if (path === '/api/entries') return { data: { entries: server.entries } };
		return { data: { properties: server.dayProperties } };
	});
	await Promise.all(db.tables.map((t) => t.clear()));
});

afterEach(() => {
	vi.clearAllTimers();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('reminders', () => {
	test.each(Object.keys(answers) as (keyof typeof answers)[])(
		'edit A %s while edit B of the same reminder waits out its backoff: the list is re-read and the row keeps B',
		async (answer) => {
			await db.reminders.put(reminder('r1', '09:00'));
			await enqueue(
				'PATCH',
				'/api/reminders/r1',
				{ time: '08:00' },
				{ affectedTable: 'reminders', affectedId: 'r1' }
			);
			await enqueue(
				'PATCH',
				'/api/reminders/r1',
				{ time: '09:00' },
				{ affectedTable: 'reminders', affectedId: 'r1', ...IN_BACKOFF }
			);
			server.reminders = [reminder('r1', '08:00'), reminder('r2', '20:00')];
			serve(answers[answer]);

			await syncQueue();
			await settle();

			expect(sent).toEqual(['PATCH /api/reminders/r1']);
			expect(reads()).toEqual([['/api/reminders', undefined]]);
			expect((await db.reminders.get('r1'))?.time).toBe('09:00');
			expect(await db.reminders.get('r2')).toEqual(reminder('r2', '20:00'));
			expect((await db.syncQueue.toArray()).map((q) => q.body)).toEqual(['{"time":"09:00"}']);
		}
	);

	test.each(Object.keys(answers) as (keyof typeof answers)[])(
		'edit A %s with nothing else queued: the row takes the server copy',
		async (answer) => {
			await db.reminders.put(reminder('r1', '08:00'));
			await enqueue(
				'PATCH',
				'/api/reminders/r1',
				{ time: '08:00' },
				{ affectedTable: 'reminders', affectedId: 'r1' }
			);
			server.reminders = [reminder('r1', '07:30')];
			serve(answers[answer]);

			await syncQueue();
			await settle();

			expect(await db.reminders.toArray()).toEqual([reminder('r1', '07:30')]);
			expect(await db.syncQueue.count()).toBe(0);
		}
	);

	test('a superseded edit tells the user its value was replaced', async () => {
		await db.reminders.put(reminder('r1', '08:00'));
		await enqueue(
			'PATCH',
			'/api/reminders/r1',
			{ time: '08:00' },
			{ affectedTable: 'reminders', affectedId: 'r1' }
		);
		server.reminders = [reminder('r1', '07:30')];
		serve(answers.superseded);

		await syncQueue();

		expect(state.addSyncConflict).toHaveBeenCalledWith('superseded');
	});
});

describe('entries', () => {
	test("an applied edit re-reads its day; another entry's edit still in backoff keeps its value", async () => {
		await db.foodEntries.bulkPut([entry('e1', 2), entry('e2', 5)]);
		await enqueue(
			'PATCH',
			'/api/entries/e1',
			{ servings: 2 },
			{ affectedTable: 'foodEntries', affectedId: 'e1' }
		);
		await enqueue(
			'PATCH',
			'/api/entries/e2',
			{ servings: 5 },
			{ affectedTable: 'foodEntries', affectedId: 'e2', ...IN_BACKOFF }
		);
		server.entries = [entry('e1', 2), entry('e2', 1), entry('e3', 1)];
		serve(answers.applied);

		await syncQueue();
		await settle();

		expect(reads()).toEqual([['/api/entries', { date: DAY }]]);
		expect((await db.foodEntries.get('e2'))?.servings).toBe(5);
		expect(await db.foodEntries.get('e3')).toEqual(entry('e3', 1));
	});

	test('a superseded edit with nothing else queued takes the server copy', async () => {
		await db.foodEntries.put(entry('e1', 2));
		await enqueue(
			'PATCH',
			'/api/entries/e1',
			{ servings: 2 },
			{ affectedTable: 'foodEntries', affectedId: 'e1' }
		);
		server.entries = [entry('e1', 3)];
		serve(answers.superseded);

		await syncQueue();
		await settle();

		expect(await db.foodEntries.toArray()).toEqual([entry('e1', 3)]);
	});
});

describe('day properties', () => {
	test.each(Object.keys(answers) as (keyof typeof answers)[])(
		'write A %s while write B for the same day waits out its backoff: the day is re-read and keeps B',
		async (answer) => {
			await db.dayProperties.put(dayProperties(1500));
			await enqueue(
				'PUT',
				'/api/day-properties',
				{ date: DAY, waterMl: 1000 },
				{ affectedTable: 'dayProperties', affectedId: DAY }
			);
			await enqueue(
				'PUT',
				'/api/day-properties',
				{ date: DAY, waterMl: 1500 },
				{ affectedTable: 'dayProperties', affectedId: DAY, ...IN_BACKOFF }
			);
			server.dayProperties = dayProperties(1000, 'from the phone');
			serve(answers[answer]);

			await syncQueue();
			await settle();

			expect(reads()).toEqual([['/api/day-properties', { date: DAY }]]);
			expect(await db.dayProperties.get(DAY)).toEqual(dayProperties(1500));
		}
	);

	test.each(Object.keys(answers) as (keyof typeof answers)[])(
		'write A %s with nothing else queued: the day takes the server copy',
		async (answer) => {
			await db.dayProperties.put(dayProperties(1000));
			await enqueue(
				'PUT',
				'/api/day-properties',
				{ date: DAY, waterMl: 1000 },
				{ affectedTable: 'dayProperties', affectedId: DAY }
			);
			server.dayProperties = dayProperties(1250, 'from the phone');
			serve(answers[answer]);

			await syncQueue();
			await settle();

			expect(await db.dayProperties.get(DAY)).toEqual(dayProperties(1250, 'from the phone'));
		}
	);

	test('a refresh keeps a day with a queued write even when the server has none, and says what is shown', async () => {
		await db.dayProperties.put(dayProperties(500));
		await enqueue(
			'PUT',
			'/api/day-properties',
			{ date: DAY, waterMl: 500 },
			{ affectedTable: 'dayProperties', affectedId: DAY }
		);

		expect(await dayPropertiesService.refresh(DAY)).toEqual(dayProperties(500));
		expect(await db.dayProperties.get(DAY)).toEqual(dayProperties(500));
	});

	test('a refresh of a day with only a queued write and no local row says there is none', async () => {
		await enqueue(
			'PUT',
			'/api/day-properties',
			{ date: DAY, waterMl: 500 },
			{ affectedTable: 'dayProperties', affectedId: DAY }
		);
		server.dayProperties = dayProperties(250);

		expect(await dayPropertiesService.refresh(DAY)).toBeNull();
		expect(await db.dayProperties.get(DAY)).toBeUndefined();
	});

	test('a parked write does not hold the day: the refresh clears what the server no longer has', async () => {
		await db.dayProperties.put(dayProperties(500));
		await db.syncQueue.add({
			method: 'PUT',
			url: '/api/day-properties',
			body: JSON.stringify({ date: DAY, waterMl: 500 }),
			createdAt: 1,
			affectedTable: 'dayProperties',
			affectedId: DAY,
			failedAt: 1,
			failureReason: 'HTTP 400'
		});

		expect(await dayPropertiesService.refresh(DAY)).toBeNull();
		expect(await db.dayProperties.get(DAY)).toBeUndefined();
	});
});
