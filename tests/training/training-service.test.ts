import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { TrainingSession } from '$lib/training/types';
import { sessionDoc, trainingItem, trainingSet } from '../helpers/training';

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
const { countFailed, retryFailed } = await import('$lib/stores/offline-queue');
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
