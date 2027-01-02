import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	closeTestDB,
	createTestDatabase,
	dropTestDatabase,
	getTestDB,
	runTestMigrations
} from '../integration-db/helpers';
import { expectResponseContract } from '../helpers/contract';
import {
	exerciseDoc,
	fullSessionDoc,
	goalDoc,
	planDoc,
	sessionDoc,
	trainingId,
	trainingItem,
	trainingSet
} from '../helpers/training';
import { trainingSessions, users, type User } from '$lib/server/schema';
import { CLIENT_EDITED_AT_HEADER } from '$lib/sync/contract';
import { request } from './server';

const DB_NAME = 'test_go_training';
let dbUrl: string;
let userA: User;
let userB: User;

const session = (patch: Record<string, unknown> = {}) => ({
	date: '2026-03-02',
	startedAt: '2026-03-02T17:00:00.000Z',
	endedAt: '2026-03-02T18:00:00.000Z',
	netKcal: 140,
	doc: fullSessionDoc(),
	...patch
});
const BODIES = {
	sessions: session(),
	plans: { name: 'Ganzkörper 💪', archived: false, doc: planDoc() },
	goals: { startDate: '2026-03-02', endDate: null, mainGoal: 'muscle', doc: goalDoc() },
	exercises: { name: 'Eigene "Übung"', archived: true, doc: exerciseDoc() },
	measurements: { kind: 'knee_to_wall', date: '2026-03-02', side: 'left', value: 10.5 }
} as Record<string, Record<string, unknown>>;
type Kind = 'sessions' | 'plans' | 'goals' | 'exercises' | 'measurements';
const KINDS = Object.keys(BODIES) as Kind[];
const KEYS: Record<Kind, string> = {
	sessions: 'session',
	plans: 'plan',
	goals: 'goal',
	exercises: 'exercise',
	measurements: 'measurement'
};

const list = (kind: Kind, user: User | null, query: Record<string, string> = {}) =>
	request(user?.id ?? null, 'GET', `/api/training/${kind}`, { query });
const rowsOf = async (kind: Kind, user: User) => (await (await list(kind, user)).json())[kind];

const edited = (at?: string): { headers?: Record<string, string> } =>
	at ? { headers: { [CLIENT_EDITED_AT_HEADER]: at } } : {};
const put = (kind: Kind, user: User | null, id: string, body: unknown, editedAt?: string) =>
	request(user?.id ?? null, 'PUT', `/api/training/${kind}/${id}`, { body, ...edited(editedAt) });
const remove = (kind: Kind, user: User | null, id: string, editedAt?: string) =>
	request(user?.id ?? null, 'DELETE', `/api/training/${kind}/${id}`, edited(editedAt));

beforeAll(async () => {
	dbUrl = await createTestDatabase(DB_NAME);
	await runTestMigrations(dbUrl);
	const db = getTestDB(dbUrl);
	vi.doMock('$lib/server/db', () => ({ getDB: () => db }));
});

afterAll(async () => {
	await closeTestDB(dbUrl);
	await dropTestDatabase(DB_NAME);
});

beforeEach(async () => {
	const db = getTestDB(dbUrl);
	await db.delete(users);
	[userA, userB] = await db
		.insert(users)
		.values([{ infomaniakSub: 'training-a' }, { infomaniakSub: 'training-b' }])
		.returning();
});

it('answers every documented operation in its documented shape', async () => {
	const id = trainingId(500);
	const write = (kind: Kind) => put(kind, userA, id, BODIES[kind]);
	await expectResponseContract('PUT', '/api/training/sessions/{id}', await write('sessions'));
	await expectResponseContract('PUT', '/api/training/plans/{id}', await write('plans'));
	await expectResponseContract('PUT', '/api/training/goals/{id}', await write('goals'));
	await expectResponseContract('PUT', '/api/training/exercises/{id}', await write('exercises'));
	await expectResponseContract(
		'PUT',
		'/api/training/measurements/{id}',
		await write('measurements')
	);
	await expectResponseContract('GET', '/api/training/sessions', await list('sessions', userA));
	await expectResponseContract('GET', '/api/training/plans', await list('plans', userA));
	await expectResponseContract('GET', '/api/training/goals', await list('goals', userA));
	await expectResponseContract('GET', '/api/training/exercises', await list('exercises', userA));
	await expectResponseContract(
		'GET',
		'/api/training/measurements',
		await list('measurements', userA)
	);
});

describe.each(KINDS)('%s', (kind) => {
	const id = trainingId(501);
	const body = BODIES[kind];
	const one = `/api/training/${kind}/{id}`;

	it('are stored as sent and given back unchanged', async () => {
		expect(await rowsOf(kind, userA)).toEqual([]);
		const response = await put(kind, userA, id, body);
		expect(response.status).toBe(200);
		const { [KEYS[kind]]: row, ...rest } = await response.json();
		expect(rest).toEqual({});
		expect(row).toMatchObject({ id, ...body });
		expect(row).not.toHaveProperty('userId');
		expect(row).not.toHaveProperty('planId');
		expect(await rowsOf(kind, userA)).toEqual([row]);
	});

	it('are replaced by the next write of their id, whatever its case', async () => {
		const first = (await (await put(kind, userA, id, body)).json())[KEYS[kind]];
		const upper = await put(kind, userA, id.toUpperCase(), { ...body, ...changed(kind) });
		expect(upper.status).toBe(200);
		const [row, ...others] = await rowsOf(kind, userA);
		expect(others).toEqual([]);
		expect(row).toMatchObject({ ...body, ...changed(kind), id, createdAt: first.createdAt });
	});

	it('of two accounts with the same id stay apart', async () => {
		await put(kind, userA, id, body);
		expect((await remove(kind, userB, id)).status).toBe(404);
		expect((await put(kind, userB, id, { ...body, ...changed(kind) })).status).toBe(200);
		expect((await remove(kind, userB, id)).status).toBe(204);
		expect(await rowsOf(kind, userA)).toMatchObject([body]);
		expect(await rowsOf(kind, userB)).toEqual([]);
	});

	it('need a signed-in user', async () => {
		for (const response of [
			await list(kind, null),
			await put(kind, null, id, body),
			await remove(kind, null, id)
		]) {
			expect(response.status).toBe(401);
		}
	});

	it('keep the later edit of two devices, whichever arrives last', async () => {
		expect((await put(kind, userA, id, body, '2026-03-02T19:00:00.000Z')).status).toBe(200);
		const lost = await put(
			kind,
			userA,
			id,
			{ ...body, ...changed(kind) },
			'2026-03-02T18:30:00.000Z'
		);
		await expectResponseContract('PUT', one, lost);
		expect(lost.status).toBe(409);
		expect(lost.headers.get('x-sync-conflict')).toBe('server-newer');
		expect(await rowsOf(kind, userA)).toMatchObject([
			{ ...body, updatedAt: '2026-03-02T19:00:00.000Z' }
		]);
		// The same edit once more is a retry, not a conflict.
		expect((await put(kind, userA, id, body, '2026-03-02T19:00:00.000Z')).status).toBe(200);
	});

	it('take the clock of the server over an edit from the future', async () => {
		const row = (await (await put(kind, userA, id, body, '2999-01-01T00:00:00Z')).json())[
			KEYS[kind]
		];
		expect(Date.parse(row.updatedAt)).toBeLessThanOrEqual(Date.now() + 10 * 60_000);
	});

	it('are deleted, but not by a delete older than the stored edit', async () => {
		await put(kind, userA, id, body, '2026-03-02T19:00:00.000Z');
		const stale = await remove(kind, userA, id, '2026-03-02T18:00:00.000Z');
		await expectResponseContract('DELETE', one, stale);
		expect(stale.status).toBe(409);
		expect(stale.headers.get('x-sync-conflict')).toBe('server-newer');
		const deleted = await remove(kind, userA, id, '2026-03-02T20:00:00.000Z');
		await expectResponseContract('DELETE', one, deleted);
		expect(deleted.status).toBe(204);
		const missing = await remove(kind, userA, id, '2026-03-02T18:00:00.000Z');
		await expectResponseContract('DELETE', one, missing);
		expect(missing.status).toBe(404);
		expect(await rowsOf(kind, userA)).toEqual([]);
	});

	it.each([
		['{', 'no JSON'],
		['null', 'null'],
		['[]', 'a list'],
		['"x"', 'a text'],
		['{}', 'nothing in it'],
		[JSON.stringify({ ...BODIES[kind], doc: null }), 'no document']
	])('refuse %s (%s)', async (text) => {
		const response = await put(kind, userA, id, text);
		expect(response.status).toBe(400);
		expect(await response.json()).toHaveProperty('error');
		expect(await rowsOf(kind, userA)).toEqual([]);
	});

	it('refuse an id that is no UUID', async () => {
		expect((await put(kind, userA, 'running', body)).status).toBe(400);
		expect((await remove(kind, userA, 'running')).status).toBe(400);
	});
});

/** Another value for one column of each kind. */
function changed(kind: Kind): Record<string, unknown> {
	return {
		sessions: { endedAt: null, netKcal: null },
		plans: { name: 'B', archived: true },
		goals: { mainGoal: 'health', endDate: '2026-03-02' },
		exercises: { name: 'B', archived: false },
		measurements: { side: null, value: 0 }
	}[kind];
}

describe('what is refused', () => {
	const doc = (patch: Parameters<typeof sessionDoc>[0]) => ({ doc: sessionDoc(patch) });
	const actual = (values: Record<string, unknown>) =>
		doc({ items: [trainingItem(trainingId(1), [trainingSet(trainingId(2), { actual: values })])] });
	const day = planDoc().days[0];
	const cases: [Kind, string, Record<string, unknown>][] = [
		['sessions', 'an end before its start', { endedAt: '2026-03-02T16:59:59Z' }],
		['sessions', 'a day that does not exist', { date: '2026-02-30' }],
		['sessions', 'a start without a time zone', { startedAt: '2026-03-02T17:00:00' }],
		['sessions', 'half a calorie', { netKcal: 1.5 }],
		[
			'sessions',
			'an activity that is no slug',
			{ doc: { ...sessionDoc(), activity: 'Trail Run' } }
		],
		['sessions', 'a weight nobody lifts', actual({ kg: 2001, reps: 1 })],
		['sessions', 'more repetitions than possible', actual({ kg: 20, reps: 10_001 })],
		['sessions', 'a set longer than two days', actual({ seconds: 172_801 })],
		[
			'sessions',
			'two sets with one id',
			doc({
				items: [1, 2].map((n) => trainingItem(trainingId(n), [trainingSet(trainingId(9))]))
			})
		],
		[
			'sessions',
			'two exercises with one id',
			doc({ items: [trainingItem(trainingId(1), []), trainingItem(trainingId(1), [])] })
		],
		['plans', 'a name of spaces', { name: '   ' }],
		['plans', 'a name of 101 characters', { name: 'x'.repeat(101) }],
		['plans', 'two days with one id', { doc: planDoc({ days: [day, { ...day, items: [] }] }) }],
		[
			'plans',
			'two exercises with one id',
			{ doc: planDoc({ days: [day, { ...day, id: trainingId(950) }] }) }
		],
		['goals', 'a start that is no Monday', { startDate: '2026-03-03' }],
		['goals', 'an end before its start', { endDate: '2026-03-01' }],
		['goals', 'an unknown goal', { mainGoal: 'fame' }],
		['exercises', 'a third of a muscle', { doc: exerciseDoc({ contributions: { quads: 0.3 } }) }],
		['measurements', 'more than 200', { value: 200.1 }],
		['measurements', 'a side there is not', { side: 'both' }]
	];

	it.each(cases)('%s: %s', async (kind, _what, patch) => {
		const response = await put(kind, userA, trainingId(507), { ...BODIES[kind], ...patch });
		expect(response.status).toBe(400);
		expect(await rowsOf(kind, userA)).toEqual([]);
	});

	it('a document above 128 KB, counted in bytes', async () => {
		const long = (note: string) =>
			session(
				doc({
					items: Array.from({ length: 45 }, (_, i) =>
						trainingItem(trainingId(100 + i), [], { note })
					)
				})
			);
		expect((await put('sessions', userA, trainingId(1), long('ü'.repeat(900)))).status).toBe(200);
		const refused = await put('sessions', userA, trainingId(1), long('€'.repeat(1000)));
		expect(refused.status).toBe(400);
		expect(JSON.stringify(await refused.json())).toContain('larger than 128 KB');
	});
});

describe('a workout', () => {
	const id = trainingId(505);
	const write = async (patch: Record<string, unknown>) =>
		(await (await put('sessions', userA, id, session(patch))).json()).session;

	it('is sent while it runs, then finished', async () => {
		expect(await write({ endedAt: null, netKcal: null })).toMatchObject({
			endedAt: null,
			netKcal: null
		});
		expect((await write({})).endedAt).toBe('2026-03-02T18:00:00.000Z');
		expect(await rowsOf('sessions', userA)).toHaveLength(1);
	});

	it('keeps its instants whatever zone and precision they were sent in', async () => {
		expect(
			await write({
				startedAt: '2026-03-02T23:30:00.1234567+13:45',
				endedAt: '2026-03-02T09:45:00.123Z'
			})
		).toMatchObject({
			startedAt: '2026-03-02T09:45:00.123Z',
			endedAt: '2026-03-02T09:45:00.123Z'
		});
	});

	it('gets what the client left out, and its ids in lower case', async () => {
		const set = trainingId(12).replace('7a', 'ab');
		const own = trainingId(77).replace('7a', 'cd');
		const response = await put('sessions', userA, id, {
			date: '2026-03-02',
			startedAt: '2026-03-02T17:00:00Z',
			doc: {
				activity: 'strength',
				items: [
					{
						id: trainingId(1),
						exerciseId: own.toUpperCase(),
						name: ' Curl ',
						mode: 'reps',
						restSec: 90,
						sets: [{ id: set.toUpperCase(), kind: 'work', status: 'open' }]
					}
				]
			}
		});
		await expectResponseContract('PUT', '/api/training/sessions/{id}', response);
		expect((await response.json()).session.doc).toEqual(
			sessionDoc({
				rev: 0,
				items: [
					trainingItem(
						trainingId(1),
						[trainingSet(set, { target: null, actual: null, status: 'open', doneAt: null })],
						{ exerciseId: own, name: 'Curl', restSec: 90, weightStepKg: null }
					)
				]
			})
		);
	});

	it('of a newer app keeps its version, without what this server does not know', async () => {
		const stored = await write({
			fromTomorrow: 1,
			doc: { ...sessionDoc(), schemaVersion: 7, fromTomorrow: { a: 1 } }
		});
		expect(stored).not.toHaveProperty('fromTomorrow');
		expect(stored.doc).toEqual(sessionDoc({ schemaVersion: 7 }));
	});

	it('notes its plan in a column of its own', async () => {
		await write({ doc: sessionDoc({ planId: trainingId(900).toUpperCase() }) });
		const [row] = await getTestDB(dbUrl).select().from(trainingSessions);
		expect(row).toMatchObject({ planId: trainingId(900), doc: { planId: trainingId(900) } });
	});
});

describe('the pages of the workout history', () => {
	const SHARED = '2026-03-04T06:00:00.000Z';
	const starts = {
		1: '2026-03-01T06:00:00.000Z',
		2: '2026-03-02T06:00:00.123Z',
		3: SHARED,
		4: SHARED,
		5: SHARED,
		6: '2026-03-05T06:00:00.000Z'
	};
	const page = async (query: Record<string, string>) => {
		const response = await list('sessions', userA, query);
		await expectResponseContract('GET', '/api/training/sessions', response);
		const { sessions, nextBefore } = await response.json();
		const ids = sessions.map(({ id }: { id: string }) => Number(id.slice(-3)));
		return [ids, nextBefore];
	};

	beforeEach(async () => {
		await getTestDB(dbUrl)
			.insert(trainingSessions)
			.values(
				Object.entries(starts).map(([n, at]) => ({
					userId: userA.id,
					id: trainingId(Number(n)),
					date: at.slice(0, 10),
					startedAt: new Date(at),
					doc: sessionDoc()
				}))
			);
	});

	it('come newest first and name where the next one starts, also between equal starts', async () => {
		expect(await page({ limit: '2' })).toEqual([[6, 5], `${SHARED}_${trainingId(5)}`]);
		expect(await page({ limit: '2', before: `${SHARED}_${trainingId(5)}` })).toEqual([
			[4, 3],
			`${SHARED}_${trainingId(3)}`
		]);
		expect(await page({ limit: '2', before: `${SHARED}_${trainingId(3)}` })).toEqual([
			[2, 1],
			null
		]);
		expect(await page({ limit: '6' })).toEqual([[6, 5, 4, 3, 2, 1], null]);
		expect((await page({}))[0]).toHaveLength(6);
	});

	it('hold 100 workouts when nobody asks for a number', async () => {
		await getTestDB(dbUrl)
			.insert(trainingSessions)
			.values(
				Array.from({ length: 100 }, (_, n) => ({
					userId: userA.id,
					id: trainingId(1000 + n),
					date: '2025-01-01',
					startedAt: new Date(Date.UTC(2025, 0, 1, 0, n)),
					doc: sessionDoc()
				}))
			);
		const [ids, next] = await page({});
		expect(ids).toHaveLength(100);
		expect(next).toBe(`2025-01-01T00:06:00.000Z_${trainingId(1006)}`);
	});

	it('can be limited to days and start at a plain instant', async () => {
		expect((await page({ from: '2026-03-02', to: '2026-03-04' }))[0]).toEqual([5, 4, 3, 2]);
		expect((await page({ from: '2026-03-02', to: '2026-03-04', limit: '2' }))[0]).toEqual([5, 4]);
		expect((await page({ before: SHARED }))[0]).toEqual([2, 1]);
		expect((await page({ before: '2026-03-02' }))[0]).toEqual([1]);
		expect((await page({ before: '', limit: ' 3 ', unknown: 'x' }))[0]).toEqual([6, 5, 4]);
	});

	it.each<Record<string, string>>([
		{ from: '' },
		{ from: '2026-02-30' },
		{ to: 'x' },
		{ limit: '' },
		{ limit: '0' },
		{ limit: '201' },
		{ limit: '1.5' },
		{ limit: 'x' },
		{ before: 'yesterday' },
		{ before: `${SHARED}_` },
		{ before: `${SHARED}_1 or 1` },
		{ before: `${SHARED}_${'-'.repeat(36)}` },
		{ before: `${SHARED}_${trainingId(4)}_more` },
		{ before: `_${trainingId(4)}` },
		{ before: 'x'.repeat(101) }
	])('refuse %o', async (query) => {
		expect((await list('sessions', userA, query)).status).toBe(400);
	});
});

it('sorts the lists that have no pages', async () => {
	for (const [n, name] of ['b', 'a', 'ä', 'Z', 'a'].entries()) {
		for (const kind of ['plans', 'exercises'] as const) {
			await put(kind, userA, trainingId(n), { ...BODIES[kind], name });
		}
		await put('measurements', userA, trainingId(n), {
			...BODIES.measurements,
			date: `2026-03-0${(n % 3) + 1}`
		});
		await put(
			'goals',
			userA,
			trainingId(n),
			{ ...BODIES.goals, startDate: n % 2 > 0 ? '2026-03-02' : '2026-03-09' },
			`2026-04-0${9 - n}T00:00:00Z`
		);
	}
	const order = async (kind: Kind) =>
		(await rowsOf(kind, userA)).map(({ id }: { id: string }) => Number(id.slice(-3)));
	expect(await order('plans')).toEqual([1, 4, 2, 0, 3]);
	expect(await order('exercises')).toEqual([1, 4, 2, 0, 3]);
	expect(await order('measurements')).toEqual([2, 4, 1, 3, 0]);
	expect(await order('goals')).toEqual([0, 2, 4, 1, 3]);
});
