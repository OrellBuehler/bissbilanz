/**
 * The offline queue's side of the sync contract. Every write fixture the server generated
 * (tests/fixtures/sync) is replayed through syncQueue() under a client-generated id, and
 * property-based runs check the queue invariants: no op lost or applied twice, order kept
 * per entity, temp ids fully replaced once the server answered, idempotent replay.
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
	setAuthRequired: vi.fn()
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

const { db } = await import('$lib/db');
const { enqueue } = await import('$lib/stores/offline-queue');
const { syncQueue } = await import('$lib/stores/sync');
const { extractCreatedId } = await import('$lib/sync/temp-ids');
const { IDEMPOTENCY_KEY_HEADER } = await import('$lib/sync/contract');

type Sent = { method: string; url: string; body: string | undefined; key: string | null };

const ROW_TABLES = [
	'foods',
	'foodEntries',
	'recipes',
	'supplements',
	'weightEntries',
	'sleepEntries',
	'customMealTypes'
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
	}
};

function concreteUrl(operation: string, c: SyncCase) {
	const [method, template] = operation.split(' ');
	const url = template.replace(/\{(\w+)\}/g, (_, name: string) => c.request.path![name]);
	return { method, url };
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

const json = (status: number, body: unknown) =>
	status === 204 || body === null
		? new Response(null, { status })
		: new Response(JSON.stringify(body), {
				status,
				headers: { 'content-type': 'application/json' }
			});

const table = (name: string) => (db as unknown as Record<string, any>)[name];

beforeEach(async () => {
	vi.stubGlobal('navigator', { onLine: true });
	h.reported.length = 0;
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
});

for (const [file, write] of Object.entries(writes)) {
	const fixture = loadSyncFixture(file);
	describe(`replay ${file}`, () => {
		test.each(fixture.cases.map((c) => [c.name, c] as const))('%s', async (_, c) => {
			const { method, url } = concreteUrl(fixture.operation, c);
			const created = method === 'POST' && !!write.dependent;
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
				recordingFetch(sent, (i) => (i === 0 ? json(c.status, c.body) : json(200, {})))
			);

			await syncQueue();

			expect(h.reported).toEqual([]);
			expect(await db.syncQueue.count()).toBe(0);
			expect(sent[0]).toMatchObject({ method, url });
			if (method !== 'DELETE') expect(JSON.parse(sent[0].body!)).toEqual(c.request.body ?? {});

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
type Fault = 'ok' | 'lost' | 'unavailable';

const TEMP_PREFIX = 'aaaaaaaa-';
const SERVER_PREFIX = '5e000000-';
const uuid = (prefix: string, n: number) =>
	`${prefix}0000-4000-8000-${String(n).padStart(12, '0')}`;

/** A server that applies each idempotency key once and answers a replay with the first reply. */
function fakeServer(faults: Fault[]) {
	const applied: { key: string; method: string; url: string; body: string }[] = [];
	const replies = new Map<string, { status: number; body: unknown }>();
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

	const fetch = vi.fn(async (url: string, init: RequestInit) => {
		const fault = faults.shift() ?? 'ok';
		if (fault === 'unavailable') return json(503, { error: 'unavailable' });
		const key = new Headers(init.headers).get(IDEMPOTENCY_KEY_HEADER)!;
		const body = typeof init.body === 'string' ? init.body : '';
		let reply = replies.get(key);
		if (!reply) {
			reply = apply(init.method!, url, body);
			replies.set(key, reply);
			applied.push({ key, method: init.method!, url, body });
		}
		if (fault === 'lost') throw new TypeError('fetch failed');
		return json(reply.status, reply.body);
	});

	return { fetch, applied, leaks };
}

const opArb = fc.record({
	kind: fc.constantFrom('create', 'edit', 'delete', 'log'),
	entity: fc.integer({ min: 0, max: 2 })
}) as fc.Arbitrary<Op>;
const faultArb = fc.constantFrom<Fault>('ok', 'ok', 'lost', 'unavailable');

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

async function drainCompletely() {
	for (let pass = 0; pass < 40; pass++) {
		if ((await db.syncQueue.count()) === 0) return;
		await db.syncQueue.toCollection().modify({ nextAttemptAt: 0 });
		await syncQueue();
	}
}

describe('offline queue invariants', () => {
	test('no op lost or applied twice, order kept per entity, temp ids replaced, replay idempotent', async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.array(opArb, { minLength: 1, maxLength: 10 }),
				fc.array(faultArb, { maxLength: 4 }),
				async (ops, faults) => {
					await Promise.all(db.tables.map((t) => t.clear()));
					const keys = await queueOps(ops);
					const server = fakeServer([...faults]);
					vi.stubGlobal('fetch', server.fetch);

					await drainCompletely();

					expect(await db.syncQueue.count()).toBe(0);
					expect(server.applied.map((a) => a.key)).toEqual(keys.map((k) => k.key));
					expect(server.leaks).toEqual([]);
					for (const entity of new Set(keys.map((k) => k.entity))) {
						const queued = keys.filter((k) => k.entity === entity).map((k) => k.key);
						const order = server.applied.map((a) => a.key).filter((k) => queued.includes(k));
						expect(order).toEqual(queued);
					}
					const ids = [
						...((await db.foods.toCollection().primaryKeys()) as string[]),
						...(await db.foodEntries.toArray()).flatMap((e) => [e.id, e.foodId])
					];
					expect(ids.filter((id) => id?.startsWith(TEMP_PREFIX))).toEqual([]);

					const before = server.fetch.mock.calls.length;
					await syncQueue();
					expect(server.fetch.mock.calls.length).toBe(before);
				}
			),
			{ numRuns: 60 }
		);
	});
});
