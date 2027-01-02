/**
 * The offline queue's side of the sync contract. Every write fixture the server generated
 * (tests/fixtures/sync) is replayed through syncQueue() under a client-generated id; its
 * error responses (404, 409, 400) must end as ERROR_OUTCOMES says. Property-based runs,
 * with faults anywhere in the drain, last-write-wins conflicts and refused edits, check the
 * queue invariants: no op lost or applied twice, order kept per entity, a refused edit
 * parked without holding anything else back, temp ids fully replaced once the server
 * answered, each conflict reported, and a replay of every acknowledged write applies
 * nothing again.
 */
import 'fake-indexeddb/auto';
import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { loadSyncFixture, syncFixtureFiles, type SyncCase } from './helpers';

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
	sync_error_item: () => 'error item',
	sync_error_gave_up: () => 'gave up',
	sync_error_dependency: () => 'dependency'
}));
vi.mock('$lib/utils/client-version', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/utils/client-version')>()),
	reloadForUpdate: vi.fn(async () => {})
}));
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
vi.mock('$lib/services/reminder-service.svelte', () => ({
	reminderService: { refresh: vi.fn() }
}));
vi.mock('$lib/services/sleep-service.svelte', () => ({ sleepService: { refresh: vi.fn() } }));
vi.mock('$lib/services/fasting-service.svelte', () => ({
	fastingService: { refresh: vi.fn() }
}));
vi.mock('$lib/services/training-service.svelte', async (importOriginal) => {
	const { isTrainingWrite } =
		await importOriginal<typeof import('$lib/services/training-service.svelte')>();
	const trainingService = { refreshSessions: vi.fn(), refreshExercises: vi.fn() };
	return { isTrainingWrite, trainingService };
});
vi.mock('$lib/services/entry-service.svelte', () => ({ entryService: { refresh: vi.fn() } }));
vi.mock('$lib/services/meal-plan-service.svelte', () => ({
	mealPlanService: { refreshLoaded: vi.fn() }
}));
vi.mock('$lib/services/shopping-service.svelte', () => ({ shoppingService: { refresh: vi.fn() } }));
vi.mock('$lib/services/day-properties-service.svelte', () => ({
	dayPropertiesService: { refresh: vi.fn() }
}));

const { db } = await import('$lib/db');
const { enqueue } = await import('$lib/stores/offline-queue');
const { syncQueue } = await import('$lib/stores/sync');
const { extractCreatedId } = await import('$lib/sync/temp-ids');
const { IDEMPOTENCY_KEY_HEADER } = await import('$lib/sync/contract');
const { addSyncConflict, addSyncError } = await import('$lib/stores/sync-state.svelte');

type Sent = { method: string; url: string; body: string | undefined; key: string | null };

const ROW_TABLES = [
	'foods',
	'foodEntries',
	'recipes',
	'supplements',
	'weightEntries',
	'sleepEntries',
	'customMealTypes',
	'fastingSessions',
	'reminders',
	'plannedMeals',
	'shoppingItems',
	'trainingSessions',
	'trainingExercises'
];

const TEMP_ID = 'aaaaaaaa-0000-4000-8000-000000000001';

type Write = {
	table: string;
	affectedId?: (c: SyncCase) => string;
	/** A later queued write naming the created row, which must follow it to the server id. */
	dependent?: (id: string) => { method: string; url: string; body: object; table: string };
};

const pathId = (c: SyncCase) => c.request.path!.id;
const entryOf = (key: 'foodId' | 'recipeId') => (id: string) => ({
	method: 'POST',
	url: '/api/entries',
	body: { [key]: id, mealType: 'Lunch', servings: 1, date: '2026-03-02' },
	table: 'foodEntries'
});
const editOf = (path: string, table: string) => (id: string) => ({
	method: 'PATCH',
	url: `${path}/${id}`,
	body: { notes: 'edited offline' },
	table
});

const writes: Record<string, Write> = {
	'sync-response-delete-api-entries-id.json': { table: 'foodEntries', affectedId: pathId },
	'sync-response-delete-api-foods-id.json': { table: 'foods', affectedId: pathId },
	'sync-response-post-api-entries.json': {
		table: 'foodEntries',
		dependent: editOf('/api/entries', 'foodEntries')
	},
	'sync-response-patch-api-entries-id.json': { table: 'foodEntries', affectedId: pathId },
	'sync-response-post-api-foods.json': { table: 'foods', dependent: entryOf('foodId') },
	'sync-response-patch-api-foods-id.json': { table: 'foods', affectedId: pathId },
	'sync-response-post-api-recipes.json': { table: 'recipes', dependent: entryOf('recipeId') },
	'sync-response-post-api-weight.json': {
		table: 'weightEntries',
		dependent: editOf('/api/weight', 'weightEntries')
	},
	'sync-response-post-api-sleep.json': {
		table: 'sleepEntries',
		dependent: editOf('/api/sleep', 'sleepEntries')
	},
	'sync-response-post-api-meal-types.json': {
		table: 'customMealTypes',
		dependent: editOf('/api/meal-types', 'customMealTypes')
	},
	'sync-response-post-api-supplements-id-log.json': { table: 'supplements', affectedId: pathId },
	'sync-response-put-api-day-properties.json': {
		table: 'dayProperties',
		affectedId: (c) => c.request.body.date
	},
	'sync-response-post-api-goals.json': { table: 'userGoals' },
	'sync-response-patch-api-preferences.json': { table: 'userPreferences' },
	'sync-response-post-api-fasts.json': {
		table: 'fastingSessions',
		affectedId: (c) => c.request.body.id
	},
	'sync-response-put-api-foods-id-labels.json': { table: 'foods', affectedId: pathId },
	'sync-response-put-api-recipes-id-labels.json': { table: 'recipes', affectedId: pathId },
	'sync-response-patch-api-recipes-id.json': { table: 'recipes', affectedId: pathId },
	'sync-response-delete-api-recipes-id.json': { table: 'recipes', affectedId: pathId },
	'sync-response-patch-api-weight-id.json': { table: 'weightEntries', affectedId: pathId },
	'sync-response-delete-api-weight-id.json': { table: 'weightEntries', affectedId: pathId },
	'sync-response-patch-api-sleep-id.json': { table: 'sleepEntries', affectedId: pathId },
	'sync-response-delete-api-sleep-id.json': { table: 'sleepEntries', affectedId: pathId },
	'sync-response-patch-api-fasts-id.json': { table: 'fastingSessions', affectedId: pathId },
	'sync-response-delete-api-fasts-id.json': { table: 'fastingSessions', affectedId: pathId },
	'sync-response-post-api-supplements.json': {
		table: 'supplements',
		dependent: editOf('/api/supplements', 'supplements')
	},
	'sync-response-patch-api-supplements-id.json': { table: 'supplements', affectedId: pathId },
	'sync-response-delete-api-supplements-id.json': { table: 'supplements', affectedId: pathId },
	'sync-response-delete-api-supplements-id-log-date.json': {
		table: 'supplements',
		affectedId: pathId
	},
	'sync-response-delete-api-day-properties.json': {
		table: 'dayProperties',
		affectedId: (c) => c.request.query!.date
	},
	'sync-response-post-api-reminders.json': {
		table: 'reminders',
		dependent: editOf('/api/reminders', 'reminders')
	},
	'sync-response-patch-api-reminders-id.json': { table: 'reminders', affectedId: pathId },
	'sync-response-delete-api-reminders-id.json': { table: 'reminders', affectedId: pathId },
	'sync-response-post-api-meal-plan.json': {
		table: 'plannedMeals',
		affectedId: (c) => c.request.body.id
	},
	'sync-response-patch-api-meal-plan-id.json': { table: 'plannedMeals', affectedId: pathId },
	'sync-response-delete-api-meal-plan-id.json': { table: 'plannedMeals', affectedId: pathId },
	'sync-response-post-api-shopping-items.json': {
		table: 'shoppingItems',
		affectedId: (c) => c.request.body.id
	},
	'sync-response-patch-api-shopping-items-id.json': { table: 'shoppingItems', affectedId: pathId },
	'sync-response-delete-api-shopping-items-id.json': { table: 'shoppingItems', affectedId: pathId },
	'sync-response-put-api-shopping-prefs.json': {
		table: 'shoppingPrefs',
		affectedId: (c) => c.request.body.key
	},
	'sync-response-put-api-training-sessions-id.json': {
		table: 'trainingSessions',
		affectedId: pathId
	},
	'sync-response-put-api-training-exercises-id.json': {
		table: 'trainingExercises',
		affectedId: pathId
	},
	'sync-response-delete-api-training-sessions-id.json': {
		table: 'trainingSessions',
		affectedId: pathId
	}
};

/** How each generated error response must end in the queue, as `file case`. */
const ERROR_OUTCOMES: Record<
	string,
	{ queue: 'parked' | 'removed'; conflict?: true; reported?: true }
> = {
	'sync-response-post-api-entries.json invalid': { queue: 'parked', reported: true },
	'sync-response-delete-api-recipes-id.json in_use': { queue: 'parked' },
	'sync-response-delete-api-weight-id.json already_deleted': { queue: 'removed' },
	'sync-response-patch-api-reminders-id.json stale': { queue: 'removed', conflict: true },
	'sync-response-patch-api-meal-plan-id.json stale_409': { queue: 'removed', conflict: true },
	'sync-response-delete-api-meal-plan-id.json already_deleted': { queue: 'removed' },
	'sync-response-put-api-training-sessions-id.json stale': { queue: 'removed', conflict: true },
	'sync-response-delete-api-training-sessions-id.json already_deleted': { queue: 'removed' }
};

function concreteUrl(operation: string, c: SyncCase) {
	const [method, template] = operation.split(' ');
	const path = template.replace(/\{(\w+)\}/g, (_, name: string) => c.request.path![name]);
	const query = c.request.query ? `?${new URLSearchParams(c.request.query)}` : '';
	return { method, url: path + query };
}

function recordingFetch(sent: Sent[], answer: (index: number) => Response) {
	return vi.fn(async (url: string, init: RequestInit) => {
		sent.push({
			method: init.method ?? 'GET',
			url,
			body: typeof init.body === 'string' ? init.body : undefined,
			key: new Headers(init.headers).get(IDEMPOTENCY_KEY_HEADER)
		});
		return answer(sent.length - 1);
	});
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
	status === 204 || body === null
		? new Response(null, { status, headers })
		: new Response(JSON.stringify(body), {
				status,
				headers: { 'content-type': 'application/json', ...headers }
			});

const table = (name: string) => (db as unknown as Record<string, any>)[name];

beforeEach(async () => {
	vi.stubGlobal('navigator', { onLine: true });
	h.reported.length = 0;
	vi.mocked(addSyncConflict).mockClear();
	vi.mocked(addSyncError).mockClear();
	await Promise.all(db.tables.map((t) => t.clear()));
});

afterEach(() => {
	vi.unstubAllGlobals();
});

test('every generated write fixture is replayed through the queue', () => {
	const writeFiles = syncFixtureFiles().filter(
		(file) => !loadSyncFixture(file).operation.startsWith('GET ')
	);
	expect(writeFiles.filter((file) => !writes[file])).toEqual([]);
	expect(Object.keys(writes).filter((file) => !writeFiles.includes(file))).toEqual([]);
	const errorCases = writeFiles.flatMap((file) =>
		loadSyncFixture(file)
			.cases.filter((c) => c.status >= 400)
			.map((c) => `${file} ${c.name}`)
	);
	expect(errorCases.sort()).toEqual(Object.keys(ERROR_OUTCOMES).sort());
});

for (const [file, write] of Object.entries(writes)) {
	const fixture = loadSyncFixture(file);
	describe(`replay ${file}`, () => {
		test.each(fixture.cases.map((c) => [c.name, c] as const))('%s', async (_, c) => {
			const { method, url } = concreteUrl(fixture.operation, c);
			const failed = ERROR_OUTCOMES[`${file} ${c.name}`];
			const created = method === 'POST' && !!write.dependent && !failed;
			const affectedId = created ? TEMP_ID : write.affectedId?.(c);
			if (affectedId && ROW_TABLES.includes(write.table)) {
				await table(write.table).put({ id: affectedId });
			}
			await enqueue(method, url, c.request.body ?? {}, {
				affectedTable: write.table,
				affectedId
			});
			const dependent = created ? write.dependent!(TEMP_ID) : null;
			if (dependent) {
				await enqueue(dependent.method, dependent.url, dependent.body, {
					affectedTable: dependent.table
				});
			}
			const sent: Sent[] = [];
			vi.stubGlobal(
				'fetch',
				recordingFetch(sent, (i) => (i === 0 ? json(c.status, c.body, c.headers) : json(200, {})))
			);

			await syncQueue();

			expect(sent[0]).toMatchObject({ method, url });
			if (method !== 'DELETE') expect(JSON.parse(sent[0].body!)).toEqual(c.request.body ?? {});
			if (failed) {
				const left = await db.syncQueue.toArray();
				expect(left.map((item) => !!item.failedAt)).toEqual(
					failed.queue === 'parked' ? [true] : []
				);
				expect(vi.mocked(addSyncConflict).mock.calls.length > 0).toBe(!!failed.conflict);
				expect(vi.mocked(addSyncError).mock.calls.length > 0).toBe(failed.queue === 'parked');
				expect(h.reported).toEqual(
					failed.reported ? ['Offline queue request rejected by the server'] : []
				);
				return;
			}
			expect(h.reported).toEqual([]);
			expect(await db.syncQueue.count()).toBe(0);

			if (!dependent) {
				if (affectedId && ROW_TABLES.includes(write.table)) {
					expect(await table(write.table).get(affectedId)).toBeDefined();
				}
				return;
			}
			const serverId = extractCreatedId(c.body);
			expect(serverId).toMatch(/^[0-9a-f-]{36}$/);
			expect(await table(write.table).get(TEMP_ID)).toBeUndefined();
			expect(await table(write.table).get(serverId)).toMatchObject({ id: serverId });
			expect(sent).toHaveLength(2);
			expect(sent[1].url + (sent[1].body ?? '')).toContain(serverId);
			expect(sent.map((s) => s.url + (s.body ?? '')).join()).not.toContain(TEMP_ID);
		});
	});
}

type Op =
	| { kind: 'create'; entity: number }
	| { kind: 'edit'; entity: number }
	| { kind: 'delete'; entity: number }
	| { kind: 'log'; entity: number };
type Fault = 'ok' | 'lost' | 'unavailable' | 'stale' | 'invalid';

const TEMP_PREFIX = 'aaaaaaaa-';
const SERVER_PREFIX = '5e000000-';
const uuid = (prefix: string, n: number) =>
	`${prefix}0000-4000-8000-${String(n).padStart(12, '0')}`;

/** A server that applies each idempotency key once and answers a replay with the first reply. */
function fakeServer(faults: Fault[]) {
	const applied: { key: string; method: string; url: string; body: string }[] = [];
	const replies = new Map<
		string,
		{ status: number; body: unknown; headers?: Record<string, string> }
	>();
	const live = new Set<string>();
	const leaks: string[] = [];
	let created = 0;

	function apply(method: string, url: string, body: string) {
		if (`${url}${body}`.includes(TEMP_PREFIX)) leaks.push(`${method} ${url} ${body}`);
		const id = url.split('/')[3];
		if (method === 'POST' && url === '/api/foods') {
			const foodId = uuid(SERVER_PREFIX, ++created);
			live.add(foodId);
			return { status: 201, body: { food: { id: foodId } } };
		}
		if (method === 'POST' && url === '/api/entries') {
			const { foodId } = JSON.parse(body);
			if (!live.has(foodId)) return { status: 400, body: { error: `unknown food ${foodId}` } };
			return { status: 201, body: { entry: { id: uuid(SERVER_PREFIX, ++created) } } };
		}
		if (!live.has(id)) return { status: 404, body: { error: 'not found' } };
		if (method === 'DELETE') {
			live.delete(id);
			return { status: 204, body: null };
		}
		return { status: 200, body: { food: { id } } };
	}

	const superseded: string[] = [];
	const rejected: string[] = [];

	const fetch = vi.fn(async (url: string, init: RequestInit) => {
		const fault = faults.shift() ?? 'ok';
		if (fault === 'unavailable') return json(503, { error: 'unavailable' });
		const key = new Headers(init.headers).get(IDEMPOTENCY_KEY_HEADER)!;
		const body = typeof init.body === 'string' ? init.body : '';
		let reply = replies.get(key);
		// A newer edit from another device won last-write-wins: the server keeps its row
		// and answers every replay of this key the same way.
		if (!reply && fault === 'stale' && init.method === 'PATCH') {
			reply = {
				status: 409,
				body: { error: 'conflict_server_newer' },
				headers: { 'x-sync-conflict': 'server-newer' }
			};
			replies.set(key, reply);
			superseded.push(key);
		}
		// The edit is refused as it is (a duplicate barcode, say): nothing changes, and
		// every replay of this key gets the same answer.
		if (!reply && fault === 'invalid' && init.method === 'PATCH') {
			reply = { status: 400, body: { error: 'invalid' } };
			replies.set(key, reply);
			rejected.push(key);
		}
		if (!reply) {
			reply = apply(init.method!, url, body);
			replies.set(key, reply);
			applied.push({ key, method: init.method!, url, body });
		}
		if (fault === 'lost') throw new TypeError('fetch failed');
		return json(reply.status, reply.body, reply.headers);
	});

	return { fetch, applied, leaks, superseded, rejected };
}

const opArb = fc.record({
	kind: fc.constantFrom('create', 'edit', 'delete', 'log'),
	entity: fc.integer({ min: 0, max: 2 })
}) as fc.Arbitrary<Op>;
const faultArb = fc.constantFrom<Fault>(
	'ok',
	'ok',
	'ok',
	'lost',
	'unavailable',
	'stale',
	'invalid'
);
// syncQueue parks a write after five transient failures, so no run may hold five 503s.
const faultsArb = fc
	.array(faultArb, { maxLength: 16 })
	.filter((faults) => faults.filter((fault) => fault === 'unavailable').length < 5);

/** Queues the ops as the services would offline; an op on an entity that does not exist yet creates it. */
async function queueOps(ops: Op[]) {
	const local = new Map<number, string>();
	const keys: { key: string; entity: number }[] = [];
	let temp = 0;
	for (const op of ops) {
		let id = local.get(op.entity);
		if (!id || op.kind === 'create') {
			id = uuid(TEMP_PREFIX, ++temp);
			local.set(op.entity, id);
			await db.foods.put({ id, name: `Food ${op.entity}` } as never);
			await enqueue(
				'POST',
				'/api/foods',
				{ name: `Food ${op.entity}` },
				{
					affectedTable: 'foods',
					affectedId: id
				}
			);
		} else if (op.kind === 'edit') {
			await enqueue(
				'PATCH',
				`/api/foods/${id}`,
				{ name: `Edited ${op.entity}` },
				{
					affectedTable: 'foods',
					affectedId: id
				}
			);
		} else if (op.kind === 'delete') {
			await db.foods.delete(id);
			local.delete(op.entity);
			await enqueue('DELETE', `/api/foods/${id}`, {}, { affectedTable: 'foods', affectedId: id });
		} else {
			const entryId = uuid(TEMP_PREFIX, ++temp);
			await db.foodEntries.put({ id: entryId, foodId: id, date: '2026-03-02' } as never);
			await enqueue(
				'POST',
				'/api/entries',
				{ foodId: id, mealType: 'Lunch', servings: 1, date: '2026-03-02' },
				{ affectedTable: 'foodEntries', affectedId: entryId }
			);
		}
		const last = await db.syncQueue.orderBy('id').last();
		keys.push({ key: last!.idempotencyKey!, entity: op.entity });
	}
	return keys;
}

const liveCount = () => db.syncQueue.filter((item) => !item.failedAt).count();

async function drainCompletely() {
	for (let pass = 0; pass < 40; pass++) {
		if ((await liveCount()) === 0) return;
		await db.syncQueue.toCollection().modify({ nextAttemptAt: 0 });
		await syncQueue();
	}
}

describe('offline queue invariants', () => {
	test('no op lost or applied twice, order kept per entity, refused edits strand nothing, temp ids replaced, conflicts reported, replay idempotent', async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.array(opArb, { minLength: 1, maxLength: 10 }),
				faultsArb,
				async (ops, faults) => {
					await Promise.all(db.tables.map((t) => t.clear()));
					vi.mocked(addSyncConflict).mockClear();
					const keys = await queueOps(ops);
					const server = fakeServer([...faults]);
					vi.stubGlobal('fetch', (url: string, init: RequestInit) =>
						url === '/api/health' ? Promise.resolve(Response.json({})) : server.fetch(url, init)
					);

					await drainCompletely();

					expect(await liveCount()).toBe(0);
					const parked = (await db.syncQueue.toArray()).map((item) => item.idempotencyKey);
					expect(parked.sort()).toEqual([...server.rejected].sort());
					const won = keys.filter(
						(k) => !server.superseded.includes(k.key) && !server.rejected.includes(k.key)
					);
					expect(server.applied.map((a) => a.key)).toEqual(won.map((k) => k.key));
					expect(server.leaks).toEqual([]);
					expect(vi.mocked(addSyncConflict).mock.calls).toHaveLength(server.superseded.length);
					for (const entity of new Set(won.map((k) => k.entity))) {
						const queued = won.filter((k) => k.entity === entity).map((k) => k.key);
						const order = server.applied.map((a) => a.key).filter((k) => queued.includes(k));
						expect(order).toEqual(queued);
					}
					const ids = [
						...((await db.foods.toCollection().primaryKeys()) as string[]),
						...(await db.foodEntries.toArray()).flatMap((e) => [e.id, e.foodId])
					];
					expect(ids.filter((id) => id?.startsWith(TEMP_PREFIX))).toEqual([]);

					// Replay every acknowledged write as if its acknowledgement had been lost:
					// the server must answer each from its first reply and apply nothing again.
					const sent = server.fetch.mock.calls.map(([url, init]) => ({
						url,
						method: init.method!,
						body: typeof init.body === 'string' ? init.body : undefined,
						key: new Headers(init.headers).get(IDEMPOTENCY_KEY_HEADER)!
					}));
					const acknowledged = [...new Map(sent.map((s) => [s.key, s])).values()];
					expect(acknowledged.length).toBeGreaterThan(0);
					await db.syncQueue.clear();
					for (const request of acknowledged) {
						await enqueue(request.method, request.url, JSON.parse(request.body ?? '{}'), {
							idempotencyKey: request.key
						});
					}
					const appliedBefore = server.applied.length;
					const callsBefore = server.fetch.mock.calls.length;
					await drainCompletely();
					expect(await liveCount()).toBe(0);
					expect(server.fetch.mock.calls.length).toBeGreaterThanOrEqual(
						callsBefore + acknowledged.length
					);
					expect(server.applied).toHaveLength(appliedBefore);
				}
			),
			{
				numRuns: 60,
				// Random runs rarely hold these: a conflict, and a refused edit of a food that
				// is logged and deleted after it.
				examples: [
					[
						[
							{ kind: 'create', entity: 0 },
							{ kind: 'edit', entity: 0 }
						],
						['ok', 'stale']
					],
					[
						[
							{ kind: 'create', entity: 0 },
							{ kind: 'edit', entity: 0 },
							{ kind: 'log', entity: 0 },
							{ kind: 'delete', entity: 0 }
						],
						['ok', 'invalid']
					]
				]
			}
		);
	}, 30_000);
});
