/**
 * syncQueue() against the real offline queue in Dexie: what a queued write sends, what
 * each server answer leaves in the queue, what the user is told, which tables refresh,
 * and when the next pass runs. Time is faked (setTimeout + Date) so backoff gates and
 * retry timers are exact; IndexedDB keeps its real setImmediate scheduling.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, test, vi, type Mock } from 'vitest';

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
	sync_error_gave_up: ({ retries, reason }: { retries: number; reason: string }) =>
		`gave up after ${retries}: ${reason}`,
	sync_error_dependency: () => 'dependency'
}));
vi.mock('$lib/utils/client-version', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/utils/client-version')>()),
	reloadForUpdate: vi.fn(async () => {})
}));
vi.mock('$lib/services/food-service.svelte', () => ({
	foodService: { refresh: vi.fn(), refreshById: vi.fn() }
}));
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
vi.mock('$lib/services/reminder-service.svelte', () => ({
	reminderService: { refresh: vi.fn() }
}));
vi.mock('$lib/services/sleep-service.svelte', () => ({ sleepService: { refresh: vi.fn() } }));
vi.mock('$lib/services/fasting-service.svelte', () => ({
	fastingService: { refresh: vi.fn() }
}));
vi.mock('$lib/services/entry-service.svelte', () => ({ entryService: { refresh: vi.fn() } }));
vi.mock('$lib/services/day-properties-service.svelte', () => ({
	dayPropertiesService: { refresh: vi.fn() }
}));

const Sentry = await import('@sentry/sveltekit');
const state = await import('$lib/stores/sync-state.svelte');
const { db } = await import('$lib/db');
const { enqueue, markFailed, DEPENDENCY_FAILED_REASON } = await import('$lib/stores/offline-queue');
const { drainEverything, syncQueue, refreshPendingCount } = await import('$lib/stores/sync');
const { IDEMPOTENCY_KEY_HEADER, CLIENT_EDITED_AT_HEADER } = await import('$lib/sync/contract');
const { entryService } = await import('$lib/services/entry-service.svelte');
const { foodService } = await import('$lib/services/food-service.svelte');
const { dayPropertiesService } = await import('$lib/services/day-properties-service.svelte');

const refreshes: Record<string, Mock> = {
	foods: (await import('$lib/services/food-service.svelte')).foodService.refresh as Mock,
	recipes: (await import('$lib/services/recipe-service.svelte')).recipeService.refresh as Mock,
	userGoals: (await import('$lib/services/goals-service.svelte')).goalsService.refresh as Mock,
	userPreferences: (await import('$lib/services/preferences-service.svelte')).preferencesService
		.refresh as Mock,
	supplements: (await import('$lib/services/supplement-service.svelte')).supplementService
		.refresh as Mock,
	weightEntries: (await import('$lib/services/weight-service.svelte')).weightService
		.refresh as Mock,
	customMealTypes: (await import('$lib/services/meal-type-service.svelte')).mealTypeService
		.refresh as Mock,
	favorites: (await import('$lib/services/favorites-service.svelte')).favoritesService
		.refresh as Mock,
	reminders: (await import('$lib/services/reminder-service.svelte')).reminderService
		.refresh as Mock,
	sleepEntries: (await import('$lib/services/sleep-service.svelte')).sleepService.refresh as Mock,
	fastingSessions: (await import('$lib/services/fasting-service.svelte')).fastingService
		.refresh as Mock
};

const T0 = Date.UTC(2026, 2, 2, 12, 0, 0);
const TEMP = 'aaaaaaaa-0000-4000-8000-000000000001';

type Sent = { method: string; url: string; body: unknown; headers: Headers };
let sent: Sent[] = [];
let network: { onLine: boolean };
/** What /api/health answers; asked before a write is given up on. */
let health: () => Response;

function serve(answer: (request: Sent) => Response) {
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string, init: RequestInit) => {
			if (url === '/api/health') return health();
			const request = {
				method: init.method!,
				url,
				body: init.body,
				headers: new Headers(init.headers)
			};
			sent.push(request);
			return answer(request);
		})
	);
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json', ...headers }
	});

/** Lets a pass started by a timer or an event run to its end (IndexedDB is real-async). */
async function settle() {
	for (let i = 0; i < 300; i++) await new Promise<void>((resolve) => setImmediate(resolve));
}

const queued = () => db.syncQueue.orderBy('createdAt').toArray();
const calls = (fn: unknown) => (fn as Mock).mock.calls;

beforeEach(async () => {
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
	vi.setSystemTime(T0);
	vi.clearAllMocks();
	vi.spyOn(Math, 'random').mockReturnValue(0);
	network = { onLine: true };
	vi.stubGlobal('navigator', network);
	sent = [];
	health = () => json(200, { status: 'ok' });
	await Promise.all(db.tables.map((t) => t.clear()));
});

afterEach(() => {
	vi.clearAllTimers();
	vi.useRealTimers();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe('what a queued write sends', () => {
	test('the stored idempotency key and edit time, and no body with a delete', async () => {
		await enqueue(
			'PATCH',
			'/api/foods/f1',
			{ name: 'Skyr' },
			{ idempotencyKey: 'key-1', clientEditedAt: '2026-03-01T08:00:00.000Z' }
		);
		await enqueue('DELETE', '/api/foods/f2', {}, { idempotencyKey: 'key-2' });
		serve(() => json(200, {}));

		await syncQueue();

		expect(sent.map((s) => [s.method, s.url, s.body])).toEqual([
			['PATCH', '/api/foods/f1', '{"name":"Skyr"}'],
			['DELETE', '/api/foods/f2', undefined]
		]);
		expect(sent[0].headers.get('content-type')).toBe('application/json');
		expect(sent[0].headers.get(IDEMPOTENCY_KEY_HEADER)).toBe('key-1');
		expect(sent[0].headers.get(CLIENT_EDITED_AT_HEADER)).toBe('2026-03-01T08:00:00.000Z');
		expect(sent[1].headers.get(IDEMPOTENCY_KEY_HEADER)).toBe('key-2');
		expect(sent[1].headers.get(CLIENT_EDITED_AT_HEADER)).toBe(new Date(T0).toISOString());
	});

	test('a write queued before keys existed goes out without them', async () => {
		await db.syncQueue.add({
			method: 'POST',
			url: '/api/weight',
			body: '{"weightKg":80}',
			createdAt: 1
		});
		serve(() => json(201, { entry: { id: 'w1' } }));

		await syncQueue();

		expect(sent[0].headers.has(IDEMPOTENCY_KEY_HEADER)).toBe(false);
		expect(sent[0].headers.has(CLIENT_EDITED_AT_HEADER)).toBe(false);
		expect(await db.syncQueue.count()).toBe(0);
	});
});

describe('drainEverything', () => {
	test('sends more than one batch, and what a running pass has not read', async () => {
		serve(() => json(200, {}));
		for (let i = 0; i < 3; i++) await enqueue('PATCH', `/api/foods/f${i}`, {});
		const running = syncQueue();
		await enqueue('PATCH', '/api/foods/late', {});
		await drainEverything();
		await running;
		expect(sent.map((s) => s.url)).toContain('/api/foods/late');
		expect(await db.syncQueue.count()).toBe(0);
	});

	test('gives up when nothing moves', async () => {
		await enqueue('PATCH', '/api/foods/f1', {});
		serve(() => json(502, {}));
		await drainEverything();
		expect(await db.syncQueue.count()).toBe(1);
	});
});

describe('after a pass', () => {
	test.each(Object.keys(refreshes))(
		'a synced %s write refreshes that table once',
		async (table) => {
			await enqueue('PATCH', '/api/x/1', {}, { affectedTable: table, affectedId: '1' });
			serve(() => json(200, {}));

			expect(await syncQueue()).toBe(1);

			for (const [name, refresh] of Object.entries(refreshes)) {
				expect(refresh).toHaveBeenCalledTimes(name === table ? 1 : 0);
			}
			expect(await db.syncMeta.get(table)).toEqual({ tableName: table, lastSyncedAt: T0 });
			expect(calls(state.setLastSyncedAt)).toEqual([[T0]]);
		}
	);

	test('an edit that lost last-write-wins refreshes its table so the server version shows', async () => {
		await enqueue(
			'PATCH',
			'/api/reminders/r1',
			{ time: '08:00' },
			{
				affectedTable: 'reminders',
				affectedId: 'r1'
			}
		);
		serve(() =>
			json(409, { error: 'conflict_server_newer' }, { 'x-sync-conflict': 'server-newer' })
		);

		expect(await syncQueue()).toBe(1);

		expect(await db.syncQueue.count()).toBe(0);
		expect(calls(state.addSyncConflict)).toEqual([['superseded']]);
		expect(refreshes.reminders).toHaveBeenCalledTimes(1);
		expect(calls(state.addSyncError)).toEqual([]);
	});

	test('entry and day-properties writes refresh the days they belong to', async () => {
		await db.foodEntries.bulkPut([
			{ id: 'e1', date: '2026-03-01' },
			{ id: TEMP, date: '2026-03-02' }
		] as never[]);
		await enqueue(
			'PATCH',
			'/api/entries/e1',
			{},
			{ affectedTable: 'foodEntries', affectedId: 'e1' }
		);
		await enqueue(
			'POST',
			'/api/entries',
			{ quickName: 'Soup', date: '2026-03-02' },
			{ affectedTable: 'foodEntries', affectedId: TEMP }
		);
		await enqueue(
			'PATCH',
			'/api/entries/e1',
			{},
			{ affectedTable: 'foodEntries', affectedId: 'e1' }
		);
		await enqueue(
			'DELETE',
			'/api/entries/gone',
			{},
			{ affectedTable: 'foodEntries', affectedId: 'gone' }
		);
		await enqueue('POST', '/api/entries/copy', {}, { affectedTable: 'foodEntries' });
		await enqueue(
			'PUT',
			'/api/day-properties',
			{ date: '2026-03-03', waterMl: 500 },
			{ affectedTable: 'dayProperties', affectedId: '2026-03-03' }
		);
		serve((request) =>
			request.method === 'POST' && request.url === '/api/entries'
				? json(201, { entry: { id: 'e2' } })
				: json(200, {})
		);

		expect(await syncQueue()).toBe(6);

		expect(calls(entryService.refresh)).toEqual([['2026-03-01'], ['2026-03-02']]);
		expect(calls(dayPropertiesService.refresh)).toEqual([['2026-03-03']]);
	});

	test('an entry edit that lost last-write-wins refreshes its day', async () => {
		await db.foodEntries.put({ id: 'e1', date: '2026-03-01' } as never);
		await enqueue(
			'PATCH',
			'/api/entries/e1',
			{},
			{ affectedTable: 'foodEntries', affectedId: 'e1' }
		);
		serve(() =>
			json(409, { error: 'conflict_server_newer' }, { 'x-sync-conflict': 'server-newer' })
		);

		await syncQueue();

		expect(calls(state.addSyncConflict)).toEqual([['superseded']]);
		expect(calls(entryService.refresh)).toEqual([['2026-03-01']]);
	});

	test('an entry write that backs off refreshes no day', async () => {
		await db.foodEntries.put({ id: 'e1', date: '2026-03-01' } as never);
		await enqueue(
			'PATCH',
			'/api/entries/e1',
			{},
			{ affectedTable: 'foodEntries', affectedId: 'e1' }
		);
		serve(() => json(503, { error: 'unavailable' }));

		await syncQueue();

		expect(calls(entryService.refresh)).toEqual([]);
	});

	test('a pass that only backs off refreshes nothing and records no sync', async () => {
		await enqueue('PATCH', '/api/foods/f1', {}, { affectedTable: 'foods', affectedId: 'f1' });
		serve(() => json(503, { error: 'unavailable' }));

		expect(await syncQueue()).toBe(0);

		expect(refreshes.foods).not.toHaveBeenCalled();
		expect(await db.syncMeta.count()).toBe(0);
		expect(calls(state.setLastSyncedAt)).toEqual([]);
	});

	test('the pending count goes down as writes go out', async () => {
		for (const name of ['a', 'b', 'c']) await enqueue('POST', '/api/goals', { name });
		serve(() => json(200, {}));

		await syncQueue();

		expect(calls(state.setPendingCount).map(([n]) => n)).toEqual([3, 2, 1, 0, 0]);
		expect(calls(state.setFailedCount)).toEqual([[0]]);
		expect(calls(state.setSyncing)).toEqual([[true], [false]]);
	});

	test('refreshPendingCount reports live and parked writes separately', async () => {
		for (const name of ['a', 'b', 'c']) await enqueue('POST', '/api/goals', { name });
		const [first] = await queued();
		await markFailed(first.id!, 'HTTP 400');

		await refreshPendingCount();

		expect(calls(state.setPendingCount)).toEqual([[2]]);
		expect(calls(state.setFailedCount)).toEqual([[1]]);
	});
});

describe('server answers', () => {
	test.each([404, 410])('a %s to an edit drops it and says the row is gone', async (status) => {
		await enqueue('PATCH', '/api/foods/f1', {}, { affectedTable: 'foods', affectedId: 'f1' });
		serve(() => json(status, { error: 'not found' }));

		expect(await syncQueue()).toBe(1);

		expect(await db.syncQueue.count()).toBe(0);
		expect(calls(state.addSyncConflict)).toEqual([['deleted']]);
		expect(refreshes.foods).toHaveBeenCalledTimes(1);
	});

	test.each([404, 410])('a %s to a delete counts as done', async (status) => {
		await enqueue('DELETE', '/api/foods/f1', {}, { affectedTable: 'foods', affectedId: 'f1' });
		serve(() => json(status, { error: 'not found' }));

		expect(await syncQueue()).toBe(1);

		expect(await db.syncQueue.count()).toBe(0);
		expect(calls(state.addSyncConflict)).toEqual([]);
	});

	test("a rejected write is parked with the server's reason and reported", async () => {
		await enqueue('POST', '/api/entries', { servings: -1 });
		serve(() => json(422, { error: 'invalid servings' }));

		expect(await syncQueue()).toBe(1);

		const [item] = await queued();
		expect(item).toMatchObject({ failureReason: 'invalid servings' });
		expect(item.failedAt).toBe(T0);
		expect(calls(state.addSyncError)).toEqual([['rejected: invalid servings']]);
		expect(Sentry.captureMessage).toHaveBeenCalledWith(
			'Offline queue request rejected by the server',
			{
				level: 'warning',
				extra: { status: 422, method: 'POST', reason: 'invalid servings' }
			}
		);
		expect(calls(state.setFailedCount)).toEqual([[1]]);
	});

	test('a rejection without a JSON body is reported with its status', async () => {
		await enqueue('POST', '/api/entries', {});
		serve(() => new Response('Bad Request', { status: 400 }));

		await syncQueue();

		expect((await queued())[0].failureReason).toBe('HTTP 400');
		expect(calls(state.addSyncError)).toEqual([['rejected: HTTP 400']]);
	});

	test('a rejected edit of a food leaves the entries logging it to go out', async () => {
		await enqueue(
			'PATCH',
			'/api/foods/f1',
			{ barcode: '4000000000001' },
			{ affectedTable: 'foods', affectedId: 'f1' }
		);
		await enqueue(
			'POST',
			'/api/entries',
			{ foodId: 'f1', servings: 1, date: '2026-03-02' },
			{ affectedTable: 'foodEntries', affectedId: 'e1' }
		);
		await enqueue(
			'PUT',
			'/api/day-properties',
			{ date: '2026-03-02', waterMl: -5 },
			{ affectedTable: 'dayProperties', affectedId: '2026-03-02' }
		);
		await enqueue(
			'POST',
			'/api/weight',
			{ weightKg: 70, entryDate: '2026-03-02' },
			{ affectedTable: 'weightEntries', affectedId: 'w1' }
		);
		serve((request) => {
			if (request.method === 'POST') return json(201, { created: { id: `srv-${request.url}` } });
			return request.method === 'PATCH'
				? json(409, { error: 'duplicate barcode' })
				: json(400, { error: 'invalid water' });
		});

		expect(await syncQueue()).toBe(4);

		expect(sent.map((s) => `${s.method} ${s.url}`)).toEqual([
			'PATCH /api/foods/f1',
			'POST /api/entries',
			'PUT /api/day-properties',
			'POST /api/weight'
		]);
		expect((await queued()).map((q) => q.url)).toEqual(['/api/foods/f1', '/api/day-properties']);
		expect(calls(state.addSyncError)).toEqual([
			['rejected: duplicate barcode'],
			['rejected: invalid water']
		]);
		// The foods feed would not list the food again: nothing about it changed on the server.
		expect(calls(foodService.refreshById)).toEqual([['f1']]);
	});

	test('a rejected create parks the writes that depend on it without sending them', async () => {
		await enqueue(
			'POST',
			'/api/foods',
			{ name: 'Skyr' },
			{ affectedTable: 'foods', affectedId: TEMP }
		);
		await enqueue(
			'PATCH',
			`/api/foods/${TEMP}`,
			{ name: 'Quark' },
			{
				affectedTable: 'foods',
				affectedId: TEMP
			}
		);
		await enqueue(
			'POST',
			'/api/entries',
			{ foodId: TEMP, servings: 1 },
			{
				affectedTable: 'foodEntries',
				affectedId: 'e1'
			}
		);
		serve(() => json(400, { error: 'duplicate barcode' }));

		expect(await syncQueue()).toBe(3);

		expect(sent).toHaveLength(1);
		expect((await queued()).map((q) => q.failureReason)).toEqual([
			'duplicate barcode',
			DEPENDENCY_FAILED_REASON,
			DEPENDENCY_FAILED_REASON
		]);
		expect(calls(state.addSyncError)).toEqual([['rejected: duplicate barcode'], ['dependency']]);
		expect(calls(state.setPendingCount).map(([n]) => n)).toEqual([3, 2, 1, 0, 0]);
		expect(calls(state.setFailedCount)).toEqual([[3]]);
	});

	test.each([408, 425, 429])('a %s backs off instead of parking', async (status) => {
		await enqueue('POST', '/api/entries', {});
		serve(() => json(status, { error: 'slow down' }));

		expect(await syncQueue()).toBe(0);

		const [item] = await queued();
		expect(item).toMatchObject({ retryCount: 1, nextAttemptAt: T0 + 2000 });
		expect(item.failedAt).toBeUndefined();
		expect(calls(state.addSyncError)).toEqual([]);
	});

	test('a 401 stops the pass and keeps every write for after sign-in', async () => {
		await enqueue('POST', '/api/entries', { a: 1 });
		await enqueue('POST', '/api/entries', { a: 2 });
		serve(() => json(401, { error: 'unauthorized' }));

		expect(await syncQueue()).toBe(0);

		expect(sent).toHaveLength(1);
		expect((await queued()).map((q) => [q.retryCount, q.failedAt])).toEqual([
			[0, undefined],
			[0, undefined]
		]);
		expect(calls(state.setAuthRequired)).toEqual([[false], [true]]);
		expect(calls(state.setPendingCount).at(-1)).toEqual([2]);
	});

	test('a 403 parks that write and lets the rest go out, without asking to sign in', async () => {
		await enqueue('PATCH', '/api/foods/f1', { a: 1 }, { affectedTable: 'foods', affectedId: 'f1' });
		await enqueue('POST', '/api/entries', { a: 2 });
		serve((request) =>
			request.url === '/api/foods/f1' ? json(403, { error: 'forbidden' }) : json(201, {})
		);

		expect(await syncQueue()).toBe(2);

		expect(sent.map((s) => s.url)).toEqual(['/api/foods/f1', '/api/entries']);
		expect((await queued()).map((q) => [q.url, q.failureReason])).toEqual([
			['/api/foods/f1', 'forbidden']
		]);
		expect(calls(state.setAuthRequired)).toEqual([[false]]);
		expect(calls(state.addSyncError)).toEqual([['rejected: forbidden']]);
		expect(calls(Sentry.captureMessage)).toEqual([
			[
				'Offline queue request rejected by the server',
				{ level: 'warning', extra: { status: 403, method: 'PATCH', reason: 'forbidden' } }
			]
		]);
	});

	test('a pass that gets through clears the sign-in prompt', async () => {
		await enqueue('POST', '/api/entries', {});
		serve(() => json(201, {}));

		await syncQueue();

		expect(calls(state.setAuthRequired)).toEqual([[false]]);
	});

	test('a server that cannot be reached while online is tried again by a timer', async () => {
		await enqueue('POST', '/api/entries', { a: 1 });
		await enqueue('POST', '/api/entries', { a: 2 });
		serve(() => {
			throw new TypeError('fetch failed');
		});

		expect(await syncQueue()).toBe(0);

		expect(sent).toHaveLength(1);
		expect((await queued()).map((q) => [q.retryCount, q.nextAttemptAt])).toEqual([
			[1, T0 + 2000],
			[0, 0]
		]);
		expect(Sentry.captureException).not.toHaveBeenCalled();

		serve(() => json(201, {}));
		await vi.advanceTimersByTimeAsync(2050);
		await settle();
		expect(await db.syncQueue.count()).toBe(0);
	});

	test('an unexpected error while sending is reported and the write kept', async () => {
		await enqueue('POST', '/api/entries', { a: 1 });
		const error = new Error('boom');
		serve(() => {
			throw error;
		});

		await syncQueue();

		expect((await queued())[0]).toMatchObject({ retryCount: 1, nextAttemptAt: T0 + 2000 });
		expect(Sentry.captureException).toHaveBeenCalledWith(error, {
			extra: { context: 'sync.syncQueue', url: '/api/entries' }
		});
	});

	test('going offline in the middle of a pass is not reported', async () => {
		await enqueue('POST', '/api/entries', {});
		serve(() => {
			network.onLine = false;
			throw new TypeError('fetch failed');
		});

		await syncQueue();

		expect(await db.syncQueue.count()).toBe(1);
		expect(Sentry.captureException).not.toHaveBeenCalled();
	});

	test('a create answered without a readable body keeps its local id', async () => {
		await db.foods.put({ id: TEMP, name: 'Skyr' } as never);
		await enqueue(
			'POST',
			'/api/foods',
			{ name: 'Skyr' },
			{ affectedTable: 'foods', affectedId: TEMP }
		);
		serve(() => new Response('created', { status: 201 }));

		expect(await syncQueue()).toBe(1);

		expect(await db.syncQueue.count()).toBe(0);
		expect(await db.foods.get(TEMP)).toMatchObject({ name: 'Skyr' });
		expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), { level: 'warning' });
	});

	test('nothing is sent while offline', async () => {
		await enqueue('POST', '/api/entries', {});
		network.onLine = false;
		serve(() => json(201, {}));

		expect(await syncQueue()).toBe(0);

		expect(sent).toEqual([]);
		expect(await db.syncQueue.count()).toBe(1);
	});

	test('a second pass started while one runs sends nothing twice', async () => {
		await enqueue('POST', '/api/entries', { a: 1 });
		await enqueue('POST', '/api/entries', { a: 2 });
		serve(() => json(201, {}));

		expect(await Promise.all([syncQueue(), syncQueue()])).toEqual([2, 0]);

		expect(sent).toHaveLength(2);
	});
});

describe('retrying', () => {
	const failTimes = async (answer: () => Response, backoffs: number[]) => {
		await enqueue('POST', '/api/weight', { weightKg: 80 }, { affectedTable: 'weightEntries' });
		serve(answer);
		await syncQueue();
		for (const [index, backoff] of backoffs.entries()) {
			const [item] = await queued();
			expect(item).toMatchObject({ retryCount: index + 1, nextAttemptAt: Date.now() + backoff });
			expect(vi.getTimerCount()).toBe(1);
			await vi.advanceTimersByTimeAsync(backoff + 49);
			await settle();
			expect(sent).toHaveLength(index + 1);
			await vi.advanceTimersByTimeAsync(1);
			await settle();
			expect(sent).toHaveLength(index + 2);
		}
	};

	test.each([502, 503, 504])(
		'an outage (%s) is waited out, however long it takes',
		async (status) => {
			await failTimes(
				() => json(status, { error: 'unavailable' }),
				[2000, 4000, 8000, 16_000, 32_000, 60_000, 60_000]
			);

			const [item] = await queued();
			expect(item.failedAt).toBeUndefined();
			expect(calls(state.addSyncError)).toEqual([]);

			serve(() => json(201, {}));
			await vi.advanceTimersByTimeAsync(60_050);
			await settle();
			expect(await db.syncQueue.count()).toBe(0);
		}
	);

	test('a server error is retried after 2, 4, 8 and 16 s, then parked on the fifth failure', async () => {
		await failTimes(() => json(500, { error: 'boom' }), [2000, 4000, 8000, 16_000]);

		const [parked] = await queued();
		expect(parked).toMatchObject({
			failureReason: 'HTTP 500 after 5 retries',
			failedAt: Date.now()
		});
		expect(calls(state.addSyncError)).toEqual([['gave up after 5: HTTP 500']]);
		await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
		await settle();
		expect(sent).toHaveLength(5);
	});

	test.each([
		['is not well either', () => json(503, { status: 'degraded' })],
		[
			'does not answer its health check',
			() => {
				throw new TypeError('fetch failed');
			}
		]
	])('a server error is no reason to give up while the server %s', async (_, answer) => {
		health = answer;
		await failTimes(() => json(500, { error: 'boom' }), [2000, 4000, 8000, 16_000, 32_000]);

		expect((await queued())[0].failedAt).toBeUndefined();
		expect(calls(state.addSyncError)).toEqual([]);
	});

	test('failures of an outage do not count against a write once the server is back', async () => {
		await enqueue('POST', '/api/weight', { weightKg: 80 });
		await db.syncQueue.toCollection().modify({ retryCount: 20 });
		serve(() => json(500, { error: 'boom' }));

		await syncQueue();

		const [item] = await queued();
		expect(item).toMatchObject({ retryCount: 21, serverErrors: 1, nextAttemptAt: T0 + 60_000 });
		expect(item.failedAt).toBeUndefined();
	});

	test('adds up to a second of jitter to the backoff', async () => {
		vi.spyOn(Math, 'random').mockReturnValue(0.9995);
		await enqueue('POST', '/api/weight', { weightKg: 80 });
		serve(() => json(500, { error: 'boom' }));

		await syncQueue();

		expect((await queued())[0].nextAttemptAt).toBe(T0 + 2000 + 999);
	});

	test('a new pass re-arms the one retry timer', async () => {
		await enqueue('POST', '/api/weight', { weightKg: 80 });
		serve(() => json(500, { error: 'boom' }));
		await syncQueue();

		await vi.advanceTimersByTimeAsync(1000);
		await syncQueue();

		expect(sent).toHaveLength(1);
		expect(vi.getTimerCount()).toBe(1);
		await vi.advanceTimersByTimeAsync(1049);
		await settle();
		expect(sent).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(1);
		await settle();
		expect(sent).toHaveLength(2);
	});

	test('giving up on a create parks the writes that depend on it without sending them', async () => {
		await enqueue(
			'POST',
			'/api/foods',
			{ name: 'Skyr' },
			{ affectedTable: 'foods', affectedId: TEMP }
		);
		await enqueue(
			'PATCH',
			`/api/foods/${TEMP}`,
			{ name: 'Quark' },
			{
				affectedTable: 'foods',
				affectedId: TEMP
			}
		);
		const [create] = await queued();
		await db.syncQueue.update(create.id!, { retryCount: 4, serverErrors: 4 });
		serve(() => json(500, { error: 'boom' }));

		expect(await syncQueue()).toBe(2);

		expect(sent).toHaveLength(1);
		expect((await queued()).map((q) => q.failureReason)).toEqual([
			'HTTP 500 after 5 retries',
			DEPENDENCY_FAILED_REASON
		]);
		expect(calls(state.addSyncError)).toEqual([['gave up after 5: HTTP 500'], ['dependency']]);
	});

	test('a full batch is followed by another pass for the rest', async () => {
		await db.syncQueue.bulkAdd(
			Array.from({ length: 51 }, (_, i) => ({
				method: 'PATCH',
				url: `/api/foods/f${i}`,
				body: '{}',
				createdAt: i,
				affectedTable: 'foods',
				affectedId: `f${i}`
			}))
		);
		serve(() => json(200, {}));

		expect(await syncQueue()).toBe(50);
		expect(await db.syncQueue.count()).toBe(1);

		await vi.advanceTimersByTimeAsync(0);
		await settle();

		expect(await db.syncQueue.count()).toBe(0);
		expect(sent.map((s) => s.url)).toEqual(
			Array.from({ length: 51 }, (_, i) => `/api/foods/f${i}`)
		);
	});

	test('a full batch the server refuses does not start another pass', async () => {
		await db.syncQueue.bulkAdd(
			Array.from({ length: 51 }, (_, i) => ({
				method: 'PATCH',
				url: `/api/foods/f${i}`,
				body: '{}',
				createdAt: i
			}))
		);
		serve(() => json(401, { error: 'unauthorized' }));

		expect(await syncQueue()).toBe(0);
		await vi.advanceTimersByTimeAsync(60_000);
		await settle();

		expect(sent).toHaveLength(1);
		expect(await db.syncQueue.count()).toBe(51);
	});

	test('a pass that leaves nothing waiting schedules no other pass', async () => {
		await enqueue('POST', '/api/entries', { a: 1 });
		await enqueue('POST', '/api/entries', { a: 2 });
		serve((request) =>
			request.body === '{"a":1}' ? json(400, { error: 'invalid' }) : json(201, {})
		);

		await syncQueue();
		await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
		await settle();

		expect(sent).toHaveLength(2);
		expect(calls(state.setSyncing)).toEqual([[true], [false]]);
		expect(calls(state.clearSyncErrors)).toHaveLength(1);
		expect(calls(state.addSyncError)).toEqual([['rejected: invalid']]);
	});

	test('a pass with nothing due yet leaves the notices up', async () => {
		await enqueue('POST', '/api/entries', {}, { retryCount: 1, nextAttemptAt: T0 + 2000 });
		serve(() => json(201, {}));

		expect(await syncQueue()).toBe(0);

		expect(sent).toEqual([]);
		expect(calls(state.clearSyncErrors)).toEqual([]);
	});
});
