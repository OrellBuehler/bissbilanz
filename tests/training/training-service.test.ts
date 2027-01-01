import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Observable } from 'dexie';
import type { TrainingExercise, TrainingSession } from '$lib/training/types';
import { exerciseDoc, sessionDoc, trainingItem, trainingSet } from '../helpers/training';

const reloadForUpdate = vi.fn(async () => {});
vi.mock('$lib/utils/client-version', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/utils/client-version')>()),
	reloadForUpdate
}));

type Call = { method: string; path: string; key: string | null; body: string };
let calls: Call[];
let answer: (call: Call) => Promise<Response> | Response;

vi.mock('$lib/api/client', () => ({
	api: {
		GET: async (path: string, init?: { params?: { query?: Record<string, unknown> } }) => {
			const query = Object.entries(init?.params?.query ?? {})
				.filter(([, value]) => value !== undefined)
				.map(([name, value]) => `${name}=${value}`);
			const call = { method: 'GET', path: `${path}?${query.join('&')}`, key: null, body: '' };
			calls.push(call);
			const response = await answer(call);
			return response.ok ? { data: await response.json() } : { error: {} };
		}
	}
}));

const { db } = await import('$lib/db');
const { countFailed, discardFailed, retryFailed } = await import('$lib/stores/offline-queue');
const { syncQueue } = await import('$lib/stores/sync');
const { trainingService } = await import('$lib/services/training-service.svelte');

const row = (id: string, patch: Partial<TrainingSession> = {}): TrainingSession => ({
	id,
	date: '2026-03-02',
	startedAt: '2026-03-02T17:00:00.000Z',
	endedAt: '2026-03-02T18:00:00.000Z',
	netKcal: 120,
	doc: sessionDoc({ items: [trainingItem('i', [trainingSet('a')])] }),
	...patch
});
const note = (id: string, notes: string) => row(id, { doc: sessionDoc({ notes }) });

const json = (status: number, body: unknown = {}) =>
	new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

beforeEach(async () => {
	await Promise.all(db.tables.map((t) => t.clear()));
	calls = [];
	answer = () => json(200, { success: true });
	vi.stubGlobal('navigator', { onLine: true });
	vi.stubGlobal('location', { origin: 'http://localhost', href: 'http://localhost/' });
	vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
		const request =
			input instanceof Request
				? input
				: new Request(new URL(String(input), 'http://localhost'), init);
		const url = new URL(request.url);
		const call = {
			method: request.method,
			path: url.pathname + url.search,
			key: request.headers.get('Idempotency-Key'),
			body: await request.clone().text()
		};
		calls.push(call);
		return answer(call);
	});
});

afterEach(() => vi.unstubAllGlobals());

const puts = () => calls.filter((c) => c.method === 'PUT');

describe('writing a workout', () => {
	test('a newer copy takes the place of the queued one, under a new key', async () => {
		await trainingService.saveSession(note('s1', 'one'));
		const [first] = await db.syncQueue.toArray();
		await trainingService.saveSession(note('s1', 'two'));
		await trainingService.saveSession(note('s2', 'other'));

		const queue = await db.syncQueue.toArray();
		expect(queue.map((q) => [q.url, JSON.parse(q.body).doc.notes])).toEqual([
			['/api/training/sessions/s1', 'two'],
			['/api/training/sessions/s2', 'other']
		]);
		expect(queue[0].idempotencyKey).not.toBe(first.idempotencyKey);
		expect(JSON.parse(queue[0].body)).not.toHaveProperty('id');
	});

	test('two changes at once both stay', async () => {
		await trainingService.saveSession(note('s1', ''));
		const add = (text: string) =>
			trainingService.changeSession(
				's1',
				(stored) => stored && note('s1', stored.doc.notes + text)
			);
		await Promise.all([add('one '), add('two ')]);
		const [queued] = await db.syncQueue.toArray();
		expect((await db.trainingSessions.get('s1'))?.doc.notes).toBe('one two ');
		expect(JSON.parse(queued.body).doc.notes).toBe('one two ');
	});

	test('a change to a workout that is gone writes nothing', async () => {
		await trainingService.changeSession('s1', (stored) => stored);
		expect(await db.trainingSessions.count()).toBe(0);
		expect(await db.syncQueue.count()).toBe(0);
	});

	test('a document of a later version is written with the version of this build', async () => {
		const later = row('s1');
		Object.assign(later.doc, { schemaVersion: 2, later: 'kept' });
		await trainingService.saveSession(later);
		const [queued] = await db.syncQueue.toArray();
		const stored = await db.trainingSessions.get('s1');
		for (const doc of [JSON.parse(queued.body).doc, stored?.doc])
			expect(doc).toMatchObject({ schemaVersion: 1, later: 'kept' });
	});

	test('a delete replaces the queued write and removes the row', async () => {
		await trainingService.saveSession(row('s1'));
		await trainingService.deleteSession('s1');
		expect(await db.trainingSessions.count()).toBe(0);
		expect((await db.syncQueue.toArray()).map((q) => q.method)).toEqual(['DELETE']);
	});

	test('a copy replaced while the queue is being sent does not go out', async () => {
		await trainingService.saveSession(note('s1', 'first'));
		await trainingService.saveSession(note('s2', 'old'));
		answer = async (call) => {
			if (call.path.endsWith('/s1') && call.method === 'PUT')
				await trainingService.saveSession(note('s2', 'new'));
			return json(200, { sessions: [], nextBefore: null });
		};
		await syncQueue();
		await syncQueue();
		const notes = puts().map((c) => JSON.parse(c.body).doc.notes);
		expect(notes).toEqual(['first', 'new']);
	});

	test('a server that does not know the routes yet parks the write, nothing is lost', async () => {
		await trainingService.saveSession(row('s1'));
		answer = () => json(404, { error: 'Not found' });
		await syncQueue();
		expect(await countFailed()).toBe(1);
		expect(await db.trainingSessions.get('s1')).toBeDefined();

		answer = (call) =>
			call.method === 'GET' ? json(200, { sessions: [], nextBefore: null }) : json(200, {});
		await trainingService.refreshSessions();
		expect(await db.trainingSessions.get('s1')).toBeDefined();

		await retryFailed();
		await syncQueue();
		expect(puts()).toHaveLength(2);
		expect(await db.syncQueue.count()).toBe(0);
	});

	test('a delete the server no longer knows is done', async () => {
		await trainingService.deleteSession('s1');
		answer = () => json(404, { error: 'Not found' });
		await syncQueue();
		expect(await countFailed()).toBe(0);
		expect(await db.syncQueue.count()).toBe(0);
	});
});

describe('reading workouts', () => {
	test('the first refresh reads every page, later ones the last 90 days', async () => {
		answer = (call) =>
			json(
				200,
				call.path.includes('before=')
					? { sessions: [row('old', { date: '2020-01-01' })], nextBefore: null }
					: { sessions: [row('new')], nextBefore: 'cursor' }
			);
		await trainingService.refreshSessions();
		expect(calls).toHaveLength(2);
		expect(calls[0].path).not.toContain('from=');
		expect((await db.trainingSessions.toCollection().primaryKeys()).sort()).toEqual(['new', 'old']);

		calls = [];
		answer = () => json(200, { sessions: [], nextBefore: null });
		await trainingService.refreshSessions();
		expect(calls[0].path).toContain('from=');
		expect(await db.trainingSessions.get('old')).toBeDefined();
	});

	test('once a week the whole history is read again, for old workouts of other devices', async () => {
		const day = 86_400_000;
		const read = async (daysAgo: number) => {
			const at = Date.now() - daysAgo * day;
			await db.syncMeta.put({ tableName: 'trainingHistory', lastSyncedAt: at });
			calls = [];
			await trainingService.refreshSessions();
			const kept = (await db.syncMeta.get('trainingHistory'))?.lastSyncedAt === at;
			return { everything: !calls[0].path.includes('from='), kept };
		};
		await db.trainingSessions.put(row('deleted', { date: '2020-01-01' }) as never);
		answer = () =>
			json(200, { sessions: [row('merged', { date: '2020-02-01' })], nextBefore: null });
		expect(await read(6)).toEqual({ everything: false, kept: true });
		expect(await db.trainingSessions.get('deleted')).toBeDefined();
		expect(await read(8)).toEqual({ everything: true, kept: false });
		expect(await db.trainingSessions.toCollection().primaryKeys()).toEqual(['merged']);
	});

	test('an upload before the first refresh does not hide the older workouts', async () => {
		answer = () => json(200, { success: true });
		await trainingService.saveSession(row('s1'));
		await syncQueue();
		calls = [];
		answer = () => json(200, { sessions: [row('s1')], nextBefore: null });
		await trainingService.refreshSessions();
		expect(calls[0].path).not.toContain('from=');
	});

	test('what is written and sent while the server is asked survives its older answer', async () => {
		await db.trainingSessions.put(row('deleted') as never);
		answer = async (call) => {
			if (call.method !== 'GET') return json(200, { success: true });
			await trainingService.saveSession(row('finished'));
			await trainingService.deleteSession('deleted');
			await db.syncQueue.clear();
			return json(200, { sessions: [row('deleted')], nextBefore: null });
		};
		await trainingService.refreshSessions();
		expect(await db.trainingSessions.toCollection().primaryKeys()).toEqual(['finished']);
	});

	test('a write sent before the answer arrives is not taken back', async () => {
		await trainingService.saveSession(row('queued'));
		answer = async () => {
			await db.syncQueue.clear();
			return json(200, { sessions: [], nextBefore: null });
		};
		await trainingService.refreshSessions();
		expect(await db.trainingSessions.get('queued')).toBeDefined();
	});

	test.each([
		['the server refused and the user gave up', 400, {}],
		['that lost to a newer one', 409, { 'x-sync-conflict': 'server-newer' }]
	])('a change %s brings the copy of the server back, however old', async (_, status, headers) => {
		const old = { date: '2020-01-01', startedAt: '2020-01-01T17:00:00.000Z' };
		const theirs = row('s1', { ...old, doc: sessionDoc({ notes: 'theirs' }) });
		await db.syncMeta.put({ tableName: 'trainingHistory', lastSyncedAt: Date.now() });
		await trainingService.saveSession({ ...note('s1', 'mine'), ...old });
		answer = (call) =>
			call.method === 'GET'
				? json(200, { sessions: call.path.includes('from=') ? [] : [theirs], nextBefore: null })
				: new Response('{}', { status, headers });
		await syncQueue();
		await discardFailed();
		expect(await countFailed()).toBe(0);
		await trainingService.refreshSessions();
		expect((await db.trainingSessions.get('s1'))?.doc.notes).toBe('theirs');
	});

	test('last time is the newest finished workout with a done set of the exercise', async () => {
		const squat = (kg: number) =>
			sessionDoc({ items: [trainingItem('i', [trainingSet('a', { actual: { kg, reps: 5 } })])] });
		await db.trainingSessions.bulkPut([
			row('a', { startedAt: '2026-03-01T17:00:00.000Z', doc: squat(100) }),
			row('b', { startedAt: '2026-03-03T17:00:00.000Z', doc: squat(105) }),
			row('c', { startedAt: '2026-03-05T17:00:00.000Z', endedAt: null, doc: squat(200) })
		]);
		const kg = async (except?: string) =>
			(await trainingService.lastTime('barbell-back-squat', except))?.sets[0].actual.kg;
		expect(await kg()).toBe(105);
		expect(await kg('b')).toBe(100);
		expect(await trainingService.lastTime('bench-press')).toBeNull();
	});
});

describe('own exercises', () => {
	const sled = (patch: Partial<TrainingExercise> = {}): TrainingExercise => ({
		id: 'e1',
		name: 'Sled drag',
		archived: false,
		doc: exerciseDoc(),
		...patch
	});

	test('are stored here, queued without their id, and the newest version goes out', async () => {
		await trainingService.saveExercise(sled());
		await trainingService.saveExercise(sled({ archived: true }));
		expect(await db.trainingExercises.get('e1')).toMatchObject({ archived: true });
		const queue = await db.syncQueue.toArray();
		expect(queue).toMatchObject([{ method: 'PUT', url: '/api/training/exercises/e1' }]);
		expect(JSON.parse(queue[0].body)).toEqual({
			name: 'Sled drag',
			archived: true,
			doc: exerciseDoc()
		});
	});

	test('a refresh takes over the list of the server but keeps what is not sent yet', async () => {
		await db.trainingExercises.bulkPut([sled({ id: 'gone' }), sled({ id: 'changed' })] as never[]);
		await trainingService.saveExercise(sled({ id: 'e1', name: 'Mine' }));
		answer = (call) =>
			call.method === 'GET'
				? json(200, {
						exercises: [sled({ name: 'Theirs' }), sled({ id: 'changed', name: 'New name' })],
						sessions: [],
						nextBefore: null
					})
				: json(500);
		await trainingService.refresh();
		const names = (await db.trainingExercises.toArray()).map((e) => [e.id, e.name]);
		expect(Object.fromEntries(names)).toEqual({ e1: 'Mine', changed: 'New name' });
	});

	test('a server that does not answer changes nothing', async () => {
		await db.trainingExercises.put(sled() as never);
		await db.trainingSessions.put(row('s1') as never);
		answer = () => json(503);
		await trainingService.refresh();
		expect(await db.trainingExercises.count()).toBe(1);
		expect(await db.trainingSessions.count()).toBe(1);
		expect(await db.syncMeta.get('trainingHistory')).toBeUndefined();
	});
});

describe('what the screens watch', () => {
	const first = <T>(query: Observable<T>): Promise<T> =>
		new Promise((resolve, reject) => {
			const subscription = query.subscribe({
				next: (value) => {
					resolve(value);
					queueMicrotask(() => subscription.unsubscribe());
				},
				error: reject
			});
		});

	test('workouts come newest first, one by its id', async () => {
		await db.trainingSessions.bulkPut([
			row('a', { startedAt: '2026-03-01T17:00:00.000Z' }),
			row('b', { startedAt: '2026-03-03T17:00:00.000Z' })
		] as never[]);
		expect((await first(trainingService.sessions())).map((s) => s.id)).toEqual(['b', 'a']);
		expect((await first(trainingService.session('a')))?.id).toBe('a');
		expect(await first(trainingService.session('none'))).toBeUndefined();
		expect(await first(trainingService.exercises())).toEqual([]);
	});

	test('the body weight of a day is the newest one up to it', async () => {
		await db.weightEntries.bulkAdd([
			{ id: 'w1', weightKg: 71, entryDate: '2026-02-20' },
			{ id: 'w2', weightKg: 72, entryDate: '2026-03-02' }
		] as never[]);
		expect(await trainingService.bodyWeightOn('2026-03-02')).toBe(72);
		expect(await trainingService.bodyWeightOn('2026-03-01')).toBe(71);
		expect(await trainingService.bodyWeightOn('2026-01-01')).toBeNull();
	});
});
