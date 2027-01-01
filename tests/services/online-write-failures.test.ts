/**
 * An online write the server does not take must never vanish without a word. When the
 * same request can still go through (no connection, 5xx, 408/425/429, 401) it is queued
 * under the idempotency key and edit time the failed attempt carried, so a write that did
 * reach the database is replayed rather than applied twice. When the server refuses it as
 * it is (400, 403, 404, 409, 410, 422) the server's copy replaces the optimistic one and
 * the user sees the notice the queue shows. While an earlier write still waits in the
 * queue, a new one joins it instead of overtaking it. Every write goes through the real
 * service, withOfflineFallback, apiFetch, offline queue and sync loop; only fetch is
 * stubbed.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({ reported: [] as unknown[] }));

vi.mock('@sentry/sveltekit', () => ({
	captureException: (err: unknown) => {
		h.reported.push(err);
	},
	captureMessage: (message: string) => {
		h.reported.push(message);
	},
	addBreadcrumb: () => {}
}));
vi.mock('$lib/stores/sync-state.svelte', () => ({
	addSyncConflict: vi.fn(),
	addSyncError: vi.fn(),
	setSyncing: vi.fn(),
	setPendingCount: vi.fn(),
	setFailedCount: vi.fn(),
	setLastSyncedAt: vi.fn(),
	clearSyncErrors: vi.fn(),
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
// The generated client builds a Request from a relative URL, which only a browser can
// resolve. This one sends the same method, path and JSON body through the real apiFetch.
vi.mock('$lib/api/client', async () => {
	const { apiFetch } = await import('$lib/utils/api');
	const call =
		(method: string) =>
		async (
			path: string,
			opts: {
				params?: { path?: Record<string, string>; query?: Record<string, unknown> };
				body?: unknown;
			} = {}
		) => {
			let url = path.replace(/\{(\w+)\}/g, (_, name: string) => opts.params!.path![name]);
			if (opts.params?.query) {
				url += `?${new URLSearchParams(opts.params.query as Record<string, string>)}`;
			}
			const response = await apiFetch(url, {
				method,
				headers: { 'content-type': 'application/json' },
				body: opts.body === undefined ? undefined : JSON.stringify(opts.body)
			});
			const text = await response.text();
			const isJson = response.headers.get('content-type')?.includes('json');
			const parsed = text && isJson ? JSON.parse(text) : text || undefined;
			return response.ok ? { data: parsed, response } : { error: parsed, response };
		};
	return {
		api: {
			GET: call('GET'),
			POST: call('POST'),
			PUT: call('PUT'),
			PATCH: call('PATCH'),
			DELETE: call('DELETE')
		}
	};
});

const { db } = await import('$lib/db');
const { addSyncConflict, addSyncError } = await import('$lib/stores/sync-state.svelte');
const { IDEMPOTENCY_KEY_HEADER, CLIENT_EDITED_AT_HEADER } = await import('$lib/sync/contract');
const { entryService } = await import('$lib/services/entry-service.svelte');
const { foodService } = await import('$lib/services/food-service.svelte');
const { recipeService } = await import('$lib/services/recipe-service.svelte');
const { supplementService } = await import('$lib/services/supplement-service.svelte');
const { weightService } = await import('$lib/services/weight-service.svelte');
const { sleepService } = await import('$lib/services/sleep-service.svelte');
const { reminderService } = await import('$lib/services/reminder-service.svelte');
const { fastingService } = await import('$lib/services/fasting-service.svelte');
const { goalsService } = await import('$lib/services/goals-service.svelte');
const { preferencesService } = await import('$lib/services/preferences-service.svelte');
const { dayPropertiesService } = await import('$lib/services/day-properties-service.svelte');
const { syncQueue } = await import('$lib/stores/sync');

const DAY = '2026-03-02';
const ENTRY = 'e0000000-0000-4000-8000-000000000001';
const FOOD = 'f0000000-0000-4000-8000-000000000001';
const RECIPE = 'c0000000-0000-4000-8000-000000000001';
const SUPPLEMENT = '50000000-0000-4000-8000-000000000001';
const WEIGHT = 'a0000000-0000-4000-8000-000000000001';
const SLEEP = 'b0000000-0000-4000-8000-000000000001';
const REMINDER = 'd0000000-0000-4000-8000-000000000001';
const FAST = '90000000-0000-4000-8000-000000000001';

type Sent = {
	method: string;
	url: string;
	key: string | null;
	editedAt: string | null;
	body: string | null;
};
let sent: Sent[];
let answer: (method: string, url: string) => Response | Promise<Response>;

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json', ...headers }
	});
const notFound = () => json(404, { error: 'not found' });
const requests = () => sent.map((s) => `${s.method} ${s.url}`);
const writesSent = () => sent.filter((s) => s.method !== 'GET');
const settle = async () => {
	for (let i = 0; i < 100; i++) await new Promise<void>((resolve) => setImmediate(resolve));
};

beforeEach(async () => {
	sent = [];
	h.reported.length = 0;
	vi.mocked(addSyncConflict).mockClear();
	vi.mocked(addSyncError).mockClear();
	vi.stubGlobal('navigator', { onLine: true });
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string, init: RequestInit) => {
			if (url === '/api/health') return json(200, { status: 'ok' });
			const headers = new Headers(init.headers);
			const method = init.method ?? 'GET';
			sent.push({
				method,
				url,
				key: headers.get(IDEMPOTENCY_KEY_HEADER),
				editedAt: headers.get(CLIENT_EDITED_AT_HEADER),
				body: typeof init.body === 'string' ? init.body : null
			});
			return answer(method, url);
		})
	);
	await Promise.all(db.tables.map((t) => t.clear()));
});

afterEach(() => {
	vi.unstubAllGlobals();
});

type Write = {
	name: string;
	seed?: () => Promise<unknown>;
	run: () => Promise<unknown>;
	/** The write's request, `METHOD /path`. */
	write: string;
	/** The read that puts the server's copy back after a rejection. */
	reload?: string;
	/** Rows of the optimistic create still in Dexie after a rejection: must be none. */
	left?: () => Promise<number>;
	/** The caller reports a rejection itself. */
	quiet?: true;
};

const seedEntry = () => db.foodEntries.put({ id: ENTRY, date: DAY, servings: 1 } as never);
const seedFood = () => db.foods.put({ id: FOOD, name: 'Skyr', kind: 'food' } as never);
const seedRecipe = () =>
	db.recipes.put({ id: RECIPE, name: 'Soup', totalServings: 2, stepCount: 0 } as never);
const seedSupplement = () =>
	db.supplements.put({ id: SUPPLEMENT, name: 'Iron', isActive: true, sortOrder: 0 } as never);

const writes: Write[] = [
	{
		name: 'entry create',
		run: () =>
			entryService.create({
				mealType: 'Lunch',
				servings: 1,
				date: DAY,
				quickName: 'Soup',
				quickCalories: 300
			}),
		write: 'POST /api/entries',
		reload: `GET /api/entries?date=${DAY}`
	},
	{
		name: 'entry update',
		seed: seedEntry,
		run: () => entryService.update(ENTRY, { servings: 2 }),
		write: `PATCH /api/entries/${ENTRY}`,
		reload: `GET /api/entries?date=${DAY}`
	},
	{
		name: 'entry delete',
		seed: seedEntry,
		run: () => entryService.delete(ENTRY),
		write: `DELETE /api/entries/${ENTRY}`,
		reload: `GET /api/entries?date=${DAY}`
	},
	{
		name: 'food create',
		run: () => foodService.create({ name: 'Skyr', calories: 60 } as never),
		write: 'POST /api/foods',
		left: () => db.foods.count()
	},
	{
		name: 'food update',
		seed: seedFood,
		run: () => foodService.update(FOOD, { name: 'Quark' }),
		write: `PATCH /api/foods/${FOOD}`,
		reload: `GET /api/foods/${FOOD}`
	},
	{
		name: 'food labels',
		seed: seedFood,
		run: () => foodService.setLabels(FOOD, ['yogurt']),
		write: `PUT /api/foods/${FOOD}/labels`,
		reload: `GET /api/foods/${FOOD}`
	},
	{
		name: 'food delete',
		seed: seedFood,
		run: () => foodService.delete(FOOD),
		write: `DELETE /api/foods/${FOOD}`,
		reload: `GET /api/foods/${FOOD}`
	},
	{
		name: 'recipe create',
		run: () => recipeService.create({ name: 'Stew', totalServings: 2, ingredients: [] }),
		write: 'POST /api/recipes',
		left: () => db.recipes.count(),
		quiet: true
	},
	{
		name: 'recipe duplicate',
		seed: seedRecipe,
		run: () => recipeService.duplicate(RECIPE, 'Soup (copy)'),
		write: 'POST /api/recipes',
		left: async () => (await db.recipes.count()) - 1,
		quiet: true
	},
	{
		name: 'recipe update',
		seed: seedRecipe,
		run: () => recipeService.update(RECIPE, { name: 'Broth' }),
		write: `PATCH /api/recipes/${RECIPE}`,
		reload: `GET /api/recipes/${RECIPE}`,
		quiet: true
	},
	{
		name: 'recipe labels',
		seed: seedRecipe,
		run: () => recipeService.setLabels(RECIPE, ['soup']),
		write: `PUT /api/recipes/${RECIPE}/labels`,
		reload: `GET /api/recipes/${RECIPE}`
	},
	{
		name: 'supplement create',
		run: () => supplementService.create({ name: 'Iron', scheduleType: 'daily' } as never),
		write: 'POST /api/supplements',
		left: () => db.supplements.count()
	},
	{
		name: 'supplement update',
		seed: seedSupplement,
		run: () => supplementService.update(SUPPLEMENT, { name: 'Zinc' } as never),
		write: `PATCH /api/supplements/${SUPPLEMENT}`,
		reload: 'GET /api/supplements?all=true'
	},
	{
		name: 'supplement delete',
		seed: seedSupplement,
		run: () => supplementService.delete(SUPPLEMENT),
		write: `DELETE /api/supplements/${SUPPLEMENT}`,
		reload: 'GET /api/supplements?all=true'
	},
	{
		name: 'supplement log',
		seed: seedSupplement,
		run: () => supplementService.log(SUPPLEMENT, DAY),
		write: `POST /api/supplements/${SUPPLEMENT}/log`,
		reload: `GET /api/supplements/${DAY}/checklist`,
		left: () => db.supplementLogs.count()
	},
	{
		name: 'supplement unlog',
		seed: seedSupplement,
		run: () => supplementService.unlog(SUPPLEMENT, DAY),
		write: `DELETE /api/supplements/${SUPPLEMENT}/log/${DAY}`,
		reload: `GET /api/supplements/${DAY}/checklist`
	},
	{
		name: 'weight create',
		run: () => weightService.create({ weightKg: 70, entryDate: DAY }),
		write: 'POST /api/weight',
		reload: 'GET /api/weight'
	},
	{
		name: 'weight update',
		run: () => weightService.update(WEIGHT, { weightKg: 71 } as never),
		write: `PATCH /api/weight/${WEIGHT}`,
		reload: 'GET /api/weight'
	},
	{
		name: 'weight delete',
		run: () => weightService.delete(WEIGHT),
		write: `DELETE /api/weight/${WEIGHT}`,
		reload: 'GET /api/weight'
	},
	{
		name: 'sleep create',
		run: () => sleepService.create({ durationMinutes: 420, quality: 7, entryDate: DAY }),
		write: 'POST /api/sleep',
		reload: 'GET /api/sleep'
	},
	{
		name: 'sleep update',
		run: () => sleepService.update(SLEEP, { quality: 8 }),
		write: `PATCH /api/sleep/${SLEEP}`,
		reload: 'GET /api/sleep'
	},
	{
		name: 'sleep delete',
		run: () => sleepService.delete(SLEEP),
		write: `DELETE /api/sleep/${SLEEP}`,
		reload: 'GET /api/sleep'
	},
	{
		name: 'reminder create',
		run: () => reminderService.create({ kind: 'weight', time: '07:30' }),
		write: 'POST /api/reminders',
		reload: 'GET /api/reminders'
	},
	{
		name: 'reminder update',
		run: () => reminderService.update(REMINDER, { time: '08:00' }),
		write: `PATCH /api/reminders/${REMINDER}`,
		reload: 'GET /api/reminders'
	},
	{
		name: 'reminder delete',
		run: () => reminderService.delete(REMINDER),
		write: `DELETE /api/reminders/${REMINDER}`,
		reload: 'GET /api/reminders'
	},
	{
		name: 'fast complete',
		run: () =>
			fastingService.complete({
				id: FAST,
				startedAt: '2026-03-01T20:00:00.000Z',
				endedAt: '2026-03-02T12:00:00.000Z',
				targetHours: 16
			}),
		write: 'POST /api/fasts',
		reload: 'GET /api/fasts?limit=20'
	},
	{
		name: 'fast update',
		run: () => fastingService.update(FAST, { targetHours: 18 }),
		write: `PATCH /api/fasts/${FAST}`,
		reload: 'GET /api/fasts?limit=20'
	},
	{
		name: 'fast delete',
		run: () => fastingService.delete(FAST),
		write: `DELETE /api/fasts/${FAST}`,
		reload: 'GET /api/fasts?limit=20'
	},
	{
		name: 'goals save',
		run: () =>
			goalsService.save({
				calorieGoal: 2000,
				proteinGoal: 150,
				carbGoal: 250,
				fatGoal: 70,
				fiberGoal: 30
			}),
		write: 'POST /api/goals',
		reload: 'GET /api/goals'
	},
	{
		name: 'preferences update',
		run: () => preferencesService.update({ waterGoalMl: 2500 }),
		write: 'PATCH /api/preferences',
		reload: 'GET /api/preferences'
	},
	{
		name: 'day properties update',
		run: () => dayPropertiesService.update(DAY, { waterMl: 500 }),
		write: 'PUT /api/day-properties',
		left: () => db.dayProperties.count()
	}
];

describe('a write the server could still take later', () => {
	test.each(writes)('$name answered 503 is queued under the key it was sent with', async (w) => {
		await w.seed?.();
		answer = (method) => (method === 'GET' ? notFound() : json(503, { error: 'unavailable' }));
		const before = Date.now();

		await w.run();

		expect(requests()).toEqual([w.write]);
		const [attempt] = sent;
		const [item, ...more] = await db.syncQueue.toArray();
		expect(more).toEqual([]);
		expect(`${item.method} ${item.url}`).toBe(w.write.replace(/\?.*$/, ''));
		expect(item.idempotencyKey).toBe(attempt.key);
		expect(item.clientEditedAt).toBe(attempt.editedAt);
		expect(item.retryCount).toBe(1);
		expect(item.nextAttemptAt).toBeGreaterThanOrEqual(before + 2000);
		expect(item.failedAt).toBeUndefined();
		expect(vi.mocked(addSyncError).mock.calls).toEqual([]);
		expect(vi.mocked(addSyncConflict).mock.calls).toEqual([]);
	});

	test.each([500, 502, 504, 408, 425, 429, 401])(
		'an entry answered %i is queued and its row kept',
		async (status) => {
			answer = () => json(status, { error: 'later' });

			await entryService.create({ mealType: 'Lunch', servings: 1, date: DAY, quickName: 'Soup' });

			const [item] = await db.syncQueue.toArray();
			const [row] = await db.foodEntries.toArray();
			expect(item).toMatchObject({ url: '/api/entries', affectedId: row.id, retryCount: 1 });
			expect(item.idempotencyKey).toBe(sent[0].key);
		}
	);

	test('an entry whose request never got an answer is queued under the key it was sent with', async () => {
		answer = () => {
			throw new TypeError('fetch failed');
		};

		await entryService.create({ mealType: 'Lunch', servings: 1, date: DAY, quickName: 'Soup' });

		const [item] = await db.syncQueue.toArray();
		expect(item.idempotencyKey).toBe(sent[0].key);
		expect(item.clientEditedAt).toBe(sent[0].editedAt);
		expect(item.retryCount).toBe(1);
		expect(await db.foodEntries.count()).toBe(1);
	});

	test('the callers that report a failure hear success for a queued write', async () => {
		answer = () => json(502, {});

		expect(await recipeService.create({ name: 'Stew', totalServings: 2 })).toEqual({
			status: 'queued'
		});
		expect(
			await goalsService.save({
				calorieGoal: 2000,
				proteinGoal: 150,
				carbGoal: 250,
				fatGoal: 70,
				fiberGoal: 30
			})
		).toBe(true);
		expect(await dayPropertiesService.update(DAY, { waterMl: 500 })).toBe(true);
		expect((await db.dayProperties.get(DAY))?.waterMl).toBe(500);
	});
});

describe('a write the server refuses', () => {
	test.each(writes)('$name answered 400 puts the server copy back and says so', async (w) => {
		await w.seed?.();
		answer = (method) => (method === 'GET' ? notFound() : json(400, { error: 'invalid' }));

		await w.run();

		expect(requests()[0]).toBe(w.write);
		expect(await db.syncQueue.count()).toBe(0);
		if (w.reload) expect(requests().slice(1)).toContain(w.reload);
		if (w.left) expect(await w.left()).toBe(0);
		expect(vi.mocked(addSyncError).mock.calls).toEqual(w.quiet ? [] : [['rejected: invalid']]);
		expect(vi.mocked(addSyncConflict).mock.calls).toEqual([]);
	});

	test('an edit that lost last-write-wins shows the server version and says it was replaced', async () => {
		await db.reminders.put({ id: REMINDER, kind: 'weight', time: '07:30' } as never);
		answer = (method) =>
			method === 'GET'
				? json(200, { reminders: [{ id: REMINDER, kind: 'weight', time: '06:45' }] })
				: json(409, { error: 'conflict_server_newer' }, { 'x-sync-conflict': 'server-newer' });

		await reminderService.update(REMINDER, { time: '08:00' });

		expect((await db.reminders.get(REMINDER))?.time).toBe('06:45');
		expect(vi.mocked(addSyncConflict).mock.calls).toEqual([['superseded']]);
		expect(vi.mocked(addSyncError).mock.calls).toEqual([]);
		expect(h.reported).toEqual([]);
	});

	test('an edit of a row deleted elsewhere removes it and says so', async () => {
		await db.weightEntries.put({ id: WEIGHT, weightKg: 70, entryDate: DAY } as never);
		answer = (method) => (method === 'GET' ? json(200, { entries: [] }) : notFound());

		await weightService.update(WEIGHT, { weightKg: 71 } as never);

		expect(await db.weightEntries.count()).toBe(0);
		expect(vi.mocked(addSyncConflict).mock.calls).toEqual([['deleted']]);
	});

	test('a delete of a row that is already gone is done, not refused', async () => {
		answer = (method) => (method === 'GET' ? json(200, { entries: [] }) : json(410, {}));

		await weightService.delete(WEIGHT);

		expect(requests()).toEqual([`DELETE /api/weight/${WEIGHT}`]);
		expect(vi.mocked(addSyncConflict).mock.calls).toEqual([]);
		expect(vi.mocked(addSyncError).mock.calls).toEqual([]);
	});

	test('a forbidden write is refused, not kept for a sign-in that cannot lift it', async () => {
		answer = (method) =>
			method === 'GET' ? json(200, { entries: [] }) : json(403, { error: 'forbidden' });

		await entryService.create({ mealType: 'Lunch', servings: 1, date: DAY, quickName: 'Soup' });

		expect(await db.syncQueue.count()).toBe(0);
		expect(await db.foodEntries.count()).toBe(0);
		expect(vi.mocked(addSyncError).mock.calls).toEqual([['rejected: forbidden']]);
	});

	test('a refused entry is removed from its day once the server has no such entry', async () => {
		answer = (method) =>
			method === 'GET' ? json(200, { entries: [] }) : json(422, { error: 'unknown food' });

		await entryService.create({ foodId: FOOD, mealType: 'Lunch', servings: 1, date: DAY });

		expect(await db.foodEntries.count()).toBe(0);
		expect(vi.mocked(addSyncError).mock.calls).toEqual([['rejected: unknown food']]);
		expect(h.reported).toEqual(['Online write rejected by the server']);
	});

	test('moving an entry to another day reloads both days when refused', async () => {
		await seedEntry();
		answer = (method) => (method === 'GET' ? json(200, { entries: [] }) : json(400, {}));

		await entryService.update(ENTRY, { date: '2026-03-05' });

		expect(requests().slice(1)).toEqual([
			'GET /api/entries?date=2026-03-05',
			`GET /api/entries?date=${DAY}`
		]);
	});

	test('a duplicate is reported with its reason but not as an error to Sentry', async () => {
		await seedFood();
		answer = (method) =>
			method === 'GET' ? notFound() : json(409, { error: 'duplicate barcode' });

		await foodService.update(FOOD, { barcode: '4000000000001' });

		expect(vi.mocked(addSyncError).mock.calls).toEqual([['rejected: duplicate barcode']]);
		expect(h.reported).toEqual([]);
	});

	test('a refusal without a JSON body is reported with its status', async () => {
		await seedFood();
		answer = (method) => (method === 'GET' ? notFound() : new Response('nope', { status: 400 }));

		await foodService.update(FOOD, { name: 'Quark' });

		expect(vi.mocked(addSyncError).mock.calls).toEqual([['rejected: HTTP 400']]);
	});

	test('a reload that fails is reported and the refusal still shown', async () => {
		await seedFood();
		answer = (method) => {
			if (method === 'GET') throw new TypeError('fetch failed');
			return json(400, { error: 'invalid' });
		};

		await foodService.update(FOOD, { name: 'Quark' });

		expect(vi.mocked(addSyncError).mock.calls).toEqual([['rejected: invalid']]);
		expect(h.reported).toEqual([expect.any(TypeError), 'Online write rejected by the server']);
	});

	test('the callers that report a failure still hear it', async () => {
		answer = (method) => (method === 'GET' ? notFound() : json(400, { error: 'invalid' }));

		expect(await recipeService.create({ name: 'Stew', totalServings: 2 })).toEqual({
			status: 'failed'
		});
		expect(await preferencesService.update({ waterGoalMl: -1 })).toBe(false);
		await db.dayProperties.put({ date: DAY, waterMl: 250 } as never);
		expect(await dayPropertiesService.update(DAY, { waterMl: -5 })).toBe(false);
		expect((await db.dayProperties.get(DAY))?.waterMl).toBe(250);
	});
});

describe('a write made while an earlier one waits in the queue', () => {
	const soup = { mealType: 'Lunch', servings: 1, date: DAY, quickName: 'Soup' };
	const firstCreateFails = (key: string, id: string) => {
		let attempts = 0;
		return () => (++attempts === 1 ? json(503, {}) : json(201, { [key]: { id } }));
	};
	const drain = async () => {
		await db.syncQueue.toCollection().modify({ nextAttemptAt: 0 });
		await syncQueue();
		await settle();
	};
	const writeLines = () => writesSent().map((s) => `${s.method} ${s.url}`);

	test('a delete of an entry whose create waits goes out after it, to the server id', async () => {
		const create = firstCreateFails('entry', ENTRY);
		answer = (method) => {
			if (method === 'GET') return json(200, { entries: [] });
			return method === 'POST' ? create() : new Response(null, { status: 204 });
		};
		await entryService.create(soup);
		const [row] = await db.foodEntries.toArray();

		await entryService.delete(row.id);

		expect(requests()).toEqual(['POST /api/entries']);
		expect(await db.foodEntries.count()).toBe(0);
		await drain();
		expect(writeLines()).toEqual([
			'POST /api/entries',
			'POST /api/entries',
			`DELETE /api/entries/${ENTRY}`
		]);
		expect(sent[1].key).toBe(sent[0].key);
		expect(await db.syncQueue.count()).toBe(0);
	});

	test('an edit of an entry whose create waits goes out after it, to the server id', async () => {
		const create = firstCreateFails('entry', ENTRY);
		answer = (method, url) => {
			if (method === 'GET') return json(200, { entries: [] });
			if (method === 'POST') return create();
			return url === `/api/entries/${ENTRY}` ? json(200, { entry: { id: ENTRY } }) : notFound();
		};
		await entryService.create(soup);
		const [row] = await db.foodEntries.toArray();

		await entryService.update(row.id, { servings: 3 });

		expect(requests()).toEqual(['POST /api/entries']);
		expect((await db.foodEntries.get(row.id))?.servings).toBe(3);
		await drain();
		const [, , edit] = writesSent();
		expect(writeLines()).toEqual([
			'POST /api/entries',
			'POST /api/entries',
			`PATCH /api/entries/${ENTRY}`
		]);
		expect(JSON.parse(edit.body!)).toEqual({ servings: 3 });
		expect(vi.mocked(addSyncConflict).mock.calls).toEqual([]);
		expect(await db.syncQueue.count()).toBe(0);
	});

	test('an entry of a food whose create waits goes out after it, with the server id', async () => {
		const create = firstCreateFails('food', FOOD);
		answer = (method, url) => {
			if (method === 'GET') return json(200, { entries: [] });
			if (url === '/api/foods') return create();
			const { foodId } = JSON.parse(writesSent().at(-1)!.body!);
			return foodId === FOOD
				? json(201, { entry: { id: ENTRY } })
				: json(422, { error: 'unknown food' });
		};
		await foodService.create({ name: 'Skyr', calories: 60 } as never);
		const [food] = await db.foods.toArray();

		await entryService.create({ foodId: food.id, mealType: 'Lunch', servings: 1, date: DAY });

		expect(requests()).toEqual(['POST /api/foods']);
		expect(await db.foodEntries.count()).toBe(1);
		await drain();
		const [, , entry] = writesSent();
		expect(writeLines()).toEqual(['POST /api/foods', 'POST /api/foods', 'POST /api/entries']);
		expect(JSON.parse(entry.body!).foodId).toBe(FOOD);
		expect(vi.mocked(addSyncError).mock.calls).toEqual([]);
		expect(await db.syncQueue.count()).toBe(0);
	});

	test('a parked write holds nothing back', async () => {
		await db.syncQueue.add({
			method: 'POST',
			url: '/api/foods',
			body: '{}',
			createdAt: 1,
			failedAt: 1,
			failureReason: 'invalid'
		});
		answer = (method) =>
			method === 'GET' ? json(200, { entries: [] }) : json(201, { entry: { id: ENTRY } });

		const result = await entryService.create(soup);

		expect(result.status).toBe('applied');
		expect(requests()[0]).toBe('POST /api/entries');
		expect(await db.syncQueue.count()).toBe(1);
	});

	test('a recipe delete is queued behind the waiting write and nothing is sent', async () => {
		await seedRecipe();
		await db.syncQueue.add({
			method: 'POST',
			url: '/api/foods',
			body: '{}',
			createdAt: 1,
			nextAttemptAt: Date.now() + 60_000
		});
		answer = () => new Response(null, { status: 204 });

		expect(await recipeService.delete(RECIPE)).toEqual({ status: 'queued' });

		expect(sent).toEqual([]);
		expect(await db.recipes.count()).toBe(0);
		const queue = await db.syncQueue.orderBy('createdAt').toArray();
		expect(queue.map((q) => `${q.method} ${q.url}`)).toEqual([
			'POST /api/foods',
			`DELETE /api/recipes/${RECIPE}`
		]);
	});

	test('a write whose request is still open keeps its place ahead of one made meanwhile', async () => {
		const T0 = Date.UTC(2026, 2, 2, 12, 0, 0);
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(T0);
		try {
			let fail!: (err: Error) => void;
			answer = () => new Promise<Response>((_, reject) => (fail = reject));
			const first = entryService.create({ ...soup, quickName: 'First' });
			await settle();
			expect(requests()).toEqual(['POST /api/entries']);

			vi.stubGlobal('navigator', { onLine: false });
			vi.setSystemTime(T0 + 5000);
			await entryService.create({ ...soup, quickName: 'Second' });
			vi.setSystemTime(T0 + 10_000);
			fail(new TypeError('fetch failed'));

			expect((await first).status).toBe('queued');
		} finally {
			vi.useRealTimers();
		}
		const queue = await db.syncQueue.orderBy('createdAt').toArray();
		expect(queue.map((q) => JSON.parse(q.body).quickName)).toEqual(['First', 'Second']);
		expect(queue[0].createdAt).toBe(T0);
		expect(queue[0].idempotencyKey).toBe(sent[0].key);
	});
});

describe('deleting a recipe', () => {
	test('a 503 drops it locally and queues the delete under the key it was sent with', async () => {
		await seedRecipe();
		answer = () => json(503, {});

		expect(await recipeService.delete(RECIPE)).toEqual({ status: 'queued' });

		const [item] = await db.syncQueue.toArray();
		expect(item).toMatchObject({ method: 'DELETE', url: `/api/recipes/${RECIPE}`, retryCount: 1 });
		expect(item.idempotencyKey).toBe(sent[0].key);
		expect(await db.recipes.count()).toBe(0);
	});

	test('a recipe already gone on the server is deleted', async () => {
		await seedRecipe();
		answer = () => notFound();

		expect(await recipeService.delete(RECIPE)).toEqual({ status: 'deleted' });
		expect(await db.recipes.count()).toBe(0);
		expect(await db.syncQueue.count()).toBe(0);
	});

	test('a delete that lost last-write-wins keeps the server copy and says so', async () => {
		await seedRecipe();
		answer = (method) =>
			method === 'GET'
				? json(200, { recipes: [{ id: RECIPE, name: 'Soup v2', totalServings: 2 }] })
				: json(409, { error: 'conflict_server_newer' }, { 'x-sync-conflict': 'server-newer' });

		await recipeService.delete(RECIPE);

		expect((await db.recipes.get(RECIPE))?.name).toBe('Soup v2');
		expect(await db.syncQueue.count()).toBe(0);
		expect(vi.mocked(addSyncConflict).mock.calls).toEqual([['superseded']]);
	});

	test('a recipe still in use is blocked as before', async () => {
		await seedRecipe();
		answer = () => json(409, { error: 'has_entries', entryCount: 3 });

		expect(await recipeService.delete(RECIPE)).toEqual({ status: 'blocked', entryCount: 3 });
		expect(await db.recipes.count()).toBe(1);
	});

	test('a delete that never got an answer is queued under the key it was sent with', async () => {
		await seedRecipe();
		answer = () => {
			throw new TypeError('fetch failed');
		};

		expect(await recipeService.delete(RECIPE)).toEqual({ status: 'queued' });

		const [item] = await db.syncQueue.toArray();
		expect(item.idempotencyKey).toBe(sent[0].key);
		expect(item.retryCount).toBe(1);
	});
});

describe('a quick log hears what became of its entry', () => {
	const log = () =>
		entryService.create({ recipeId: RECIPE, mealType: 'Lunch', servings: 1, date: DAY });

	test('logged: the server id, so the entry can be undone', async () => {
		answer = (method) =>
			method === 'GET' ? json(200, { entries: [] }) : json(201, { entry: { id: ENTRY } });

		const result = await log();

		expect(result.status).toBe('applied');
		expect(result.status === 'applied' && result.data?.entry.id).toBe(ENTRY);
	});

	test('kept for later: queued, with the row in place', async () => {
		answer = () => json(503, {});

		expect((await log()).status).toBe('queued');
		expect(await db.foodEntries.count()).toBe(1);
	});

	test('behind a write still waiting: queued, with no undo until it goes out', async () => {
		await db.syncQueue.add({
			method: 'POST',
			url: '/api/foods',
			body: '{}',
			createdAt: 1,
			nextAttemptAt: Date.now() + 60_000
		});
		answer = () => json(201, { entry: { id: ENTRY } });

		expect((await log()).status).toBe('queued');
		expect(sent).toEqual([]);
		expect(await db.foodEntries.count()).toBe(1);
	});

	test('refused: an error, already reported', async () => {
		answer = (method) =>
			method === 'GET' ? json(200, { entries: [] }) : json(422, { error: 'unknown recipe' });

		expect((await log()).status).toBe('error');
		expect(vi.mocked(addSyncError).mock.calls).toEqual([['rejected: unknown recipe']]);
	});
});
