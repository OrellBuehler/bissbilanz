import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createMockDB } from '../helpers/mock-db';
import { createMockEvent } from '../helpers/mock-request-event';
import { expectResponseContract } from '../helpers/contract';
import { TEST_USER } from '../helpers/fixtures';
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

const { db, setResult, reset, getCalls } = createMockDB();
vi.mock('$lib/server/db', () => ({ getDB: () => db }));

type Handler = (event: any) => Response | Promise<Response>;
const routes: Record<string, { list: { GET: Handler }; one: { PUT: Handler; DELETE: Handler } }> = {
	sessions: {
		list: await import('../../src/routes/api/training/sessions/+server'),
		one: await import('../../src/routes/api/training/sessions/[id]/+server')
	},
	plans: {
		list: await import('../../src/routes/api/training/plans/+server'),
		one: await import('../../src/routes/api/training/plans/[id]/+server')
	},
	goals: {
		list: await import('../../src/routes/api/training/goals/+server'),
		one: await import('../../src/routes/api/training/goals/[id]/+server')
	},
	exercises: {
		list: await import('../../src/routes/api/training/exercises/+server'),
		one: await import('../../src/routes/api/training/exercises/[id]/+server')
	},
	measurements: {
		list: await import('../../src/routes/api/training/measurements/+server'),
		one: await import('../../src/routes/api/training/measurements/[id]/+server')
	}
};

const ID = trainingId(1);
const at = new Date('2026-03-02T18:00:00.000Z');
const stamps = { createdAt: at, updatedAt: at };

const session = {
	date: '2026-03-02',
	startedAt: '2026-03-02T17:00:00.000Z',
	endedAt: '2026-03-02T18:00:00.000Z',
	netKcal: 240,
	doc: fullSessionDoc()
};
const sessionRow = (id = ID, startedAt = session.startedAt) => ({
	...session,
	...stamps,
	id,
	userId: TEST_USER.id,
	planId: session.doc.planId,
	startedAt: new Date(startedAt),
	endedAt: new Date(session.endedAt)
});

const cases = [
	{ kind: 'sessions', key: 'session', body: session, stored: sessionRow() },
	{ kind: 'plans', key: 'plan', body: { name: 'Plan', archived: false, doc: planDoc() } },
	{
		kind: 'goals',
		key: 'goal',
		body: { startDate: '2026-03-02', endDate: null, mainGoal: 'muscle', doc: goalDoc() }
	},
	{
		kind: 'exercises',
		key: 'exercise',
		body: { name: 'Schlitten', archived: false, doc: exerciseDoc() }
	},
	{
		kind: 'measurements',
		key: 'measurement',
		body: {
			kind: 'knee_to_wall',
			date: '2026-03-02',
			side: 'left',
			value: 11.5,
			doc: { schemaVersion: 1, note: null }
		}
	}
].map((c) => ({
	...c,
	stored: c.stored ?? { ...c.body, ...stamps, id: ID, userId: TEST_USER.id }
})) as { kind: string; key: string; body: Record<string, any>; stored: Record<string, any> }[];

const callsOf = (method: string) => getCalls().filter((c) => c.method === method);
const signedIn = (options: Parameters<typeof createMockEvent>[0] = {}) =>
	createMockEvent({ user: TEST_USER, params: { id: ID }, ...options });

beforeEach(reset);

describe.each(cases)('api/training/$kind', ({ kind, key, body, stored }) => {
	const path = `/api/training/${kind}`;
	const { list, one } = routes[kind];

	test('asks for a signed-in user', async () => {
		const listed = await list.GET(createMockEvent());
		await expectResponseContract('GET', path, listed);
		const put = await one.PUT(createMockEvent({ params: { id: ID }, body, method: 'PUT' }));
		await expectResponseContract('PUT', `${path}/{id}`, put);
		const deleted = await one.DELETE(createMockEvent({ params: { id: ID }, method: 'DELETE' }));
		await expectResponseContract('DELETE', `${path}/{id}`, deleted);
		expect([listed.status, put.status, deleted.status]).toEqual([401, 401, 401]);
		expect(getCalls()).toEqual([]);
	});

	test('lists the rows without the owner', async () => {
		setResult([stored]);
		const response = await list.GET(signedIn());
		await expectResponseContract('GET', path, response);
		const data = await response.json();
		expect(response.status).toBe(200);
		expect(data[kind]).toHaveLength(1);
		expect(data[kind][0].id).toBe(ID);
		expect(data[kind][0]).not.toHaveProperty('userId');
		expect(data[kind][0]).not.toHaveProperty('planId');
	});

	test('stores the whole document under the id of the client', async () => {
		setResult([stored]);
		const response = await one.PUT(signedIn({ body, method: 'PUT' }));
		await expectResponseContract('PUT', `${path}/{id}`, response);
		expect(response.status).toBe(200);
		expect((await response.json())[key].doc).toEqual(body.doc);
		const [values] = callsOf('values')[0].args;
		expect(values).toMatchObject({ id: ID, userId: TEST_USER.id, doc: body.doc });
		expect(callsOf('onConflictDoUpdate')[0].args[0].setWhere).toBeUndefined();
	});

	test('an edit that is older than the stored one answers with a conflict', async () => {
		setResult([]);
		const response = await one.PUT(
			signedIn({ body, method: 'PUT', headers: { 'x-client-edited-at': '2026-03-01T00:00:00Z' } })
		);
		await expectResponseContract('PUT', `${path}/{id}`, response);
		expect(response.status).toBe(409);
		expect(response.headers.get('X-Sync-Conflict')).toBe('server-newer');
		expect(callsOf('onConflictDoUpdate')[0].args[0].setWhere).toBeDefined();
	});

	test('refuses a body it cannot read', async () => {
		const response = await one.PUT(signedIn({ body: { doc: 'nothing' }, method: 'PUT' }));
		// Not asserted: details is ZodError#format()'s recursive tree (see shared.ts).
		expect(response.status).toBe(400);
		expect(callsOf('insert')).toEqual([]);
	});

	test('deletes a row, and says when there is none', async () => {
		setResult([{ id: ID }]);
		const deleted = await one.DELETE(signedIn({ method: 'DELETE' }));
		await expectResponseContract('DELETE', `${path}/{id}`, deleted);
		expect(deleted.status).toBe(204);
		setResult([]);
		const missing = await one.DELETE(signedIn({ method: 'DELETE' }));
		await expectResponseContract('DELETE', `${path}/{id}`, missing);
		expect(missing.status).toBe(404);
	});

	test('keeps a row that was changed after the delete was tapped', async () => {
		setResult([{ updatedAt: at }]);
		const response = await one.DELETE(
			signedIn({ method: 'DELETE', headers: { 'x-client-edited-at': '2026-03-01T00:00:00Z' } })
		);
		await expectResponseContract('DELETE', `${path}/{id}`, response);
		expect(response.status).toBe(409);
		expect(callsOf('delete')).toEqual([]);
	});
});

describe('the pages of the workout history', () => {
	const { GET } = routes.sessions.list;
	const page = [3, 2, 1].map((n) => sessionRow(trainingId(n), `2026-03-0${n}T17:00:00.000Z`));

	test('a full page names where the next one starts', async () => {
		setResult(page);
		const response = await GET(signedIn({ searchParams: { limit: '2', from: '2026-01-01' } }));
		await expectResponseContract('GET', '/api/training/sessions', response);
		const data = await response.json();
		expect(data.sessions.map((s: { id: string }) => s.id)).toEqual([trainingId(3), trainingId(2)]);
		expect(data.nextBefore).toBe(`2026-03-02T17:00:00.000Z_${trainingId(2)}`);
		expect(callsOf('limit')[0].args).toEqual([3]);
	});

	test('the last page has no next one', async () => {
		setResult(page);
		const before = `2026-03-04T17:00:00.000Z_${trainingId(4)}`;
		const response = await GET(signedIn({ searchParams: { before, to: '2026-03-31' } }));
		expect((await response.json()).nextBefore).toBeNull();
		expect(callsOf('limit')[0].args).toEqual([101]);
	});

	test('a page can start at a plain instant', async () => {
		const response = await GET(signedIn({ searchParams: { before: '2026-03-04T17:00:00.000Z' } }));
		expect(await response.json()).toEqual({ sessions: [], nextBefore: null });
	});

	test.each<Record<string, string>>([
		{ before: 'yesterday' },
		{ before: '2026-03-04T17:00:00.000Z_1 or 1' },
		{ limit: '0' },
		{ limit: '201' },
		{ from: '2026-02-30' }
	])('refuses %o', async (searchParams) => {
		const response = await GET(signedIn({ searchParams }));
		expect(response.status).toBe(400);
		expect(getCalls().filter((c) => c.method === 'limit')).toEqual([]);
	});
});

describe('what a workout may hold', () => {
	const { PUT } = routes.sessions.one;
	const put = async (patch: Record<string, unknown>) => {
		setResult([sessionRow()]);
		return PUT(signedIn({ body: { ...session, ...patch }, method: 'PUT' }));
	};
	const withSet = (actual: Record<string, unknown>) => ({
		doc: sessionDoc({
			items: [trainingItem(trainingId(1), [trainingSet(trainingId(11), { actual })])]
		})
	});

	test('a running workout has no end', async () => {
		expect((await put({ endedAt: null })).status).toBe(200);
		expect(callsOf('values')[0].args[0].endedAt).toBeNull();
	});

	test.each([
		['an end before its start', { endedAt: '2026-03-02T16:59:00.000Z' }],
		['a day that does not exist', { date: '2026-02-30' }],
		['a weight nobody lifts', withSet({ kg: 2001, reps: 1 })],
		['more repetitions than possible', withSet({ kg: 20, reps: 10_001 })],
		['a set longer than two days', withSet({ seconds: 172_801 })],
		[
			'two sets with the same id',
			{
				doc: sessionDoc({
					items: [
						trainingItem(trainingId(1), [trainingSet(trainingId(11)), trainingSet(trainingId(11))])
					]
				})
			}
		],
		[
			'two exercises with the same id',
			{ doc: sessionDoc({ items: [trainingItem(ID, []), trainingItem(ID, [])] }) }
		],
		[
			'a document above the size limit',
			{
				doc: sessionDoc({
					items: Array.from({ length: 100 }, (_, i) =>
						trainingItem(
							trainingId(i),
							Array.from({ length: 6 }, (_, s) => trainingSet(trainingId(1000 + i * 10 + s))),
							{ note: 'x'.repeat(1000) }
						)
					)
				})
			}
		]
	])('refuses %s', async (_what, patch) => {
		const response = await put(patch);
		expect(response.status).toBe(400);
		expect(callsOf('insert')).toEqual([]);
	});

	test('refuses an id that is no UUID', async () => {
		const response = await PUT(
			signedIn({ body: session, method: 'PUT', params: { id: 'running' } })
		);
		expect(response.status).toBe(400);
	});
});

describe('plans and goals', () => {
	test.each([
		['two days with the same id', { days: [planDoc().days[0], planDoc().days[0]] }],
		[
			'two exercises with the same id',
			{ days: [planDoc().days[0], { ...planDoc().days[0], id: trainingId(950) }] }
		]
	])('refuses a plan with %s', async (_what, patch) => {
		const response = await routes.plans.one.PUT(
			signedIn({ body: { name: 'Plan', doc: planDoc(patch) }, method: 'PUT' })
		);
		expect(response.status).toBe(400);
	});

	test.each([
		['that does not start on a Monday', { startDate: '2026-03-03' }],
		['that ends before it starts', { startDate: '2026-03-02', endDate: '2026-03-01' }]
	])('refuses a goal period %s', async (_what, patch) => {
		const response = await routes.goals.one.PUT(
			signedIn({ body: { mainGoal: 'muscle', doc: goalDoc(), ...patch }, method: 'PUT' })
		);
		expect(response.status).toBe(400);
	});

	test('refuses an exercise that works a muscle by a third', async () => {
		const response = await routes.exercises.one.PUT(
			signedIn({
				body: { name: 'Schlitten', doc: exerciseDoc({ contributions: { quads: 0.3 } }) },
				method: 'PUT'
			})
		);
		expect(response.status).toBe(400);
	});
});
