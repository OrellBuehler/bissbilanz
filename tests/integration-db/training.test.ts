import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { strFromU8, unzipSync } from 'fflate';
import {
	closeTestDB,
	createTestDatabase,
	dropTestDatabase,
	getTestDB,
	runTestMigrations
} from './helpers';
import { createMockEvent } from '../helpers/mock-request-event';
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
import {
	trainingExercises,
	trainingGoals,
	trainingMeasurements,
	trainingPlans,
	trainingSessions,
	users,
	type User
} from '$lib/server/schema';
import { CLIENT_EDITED_AT_HEADER } from '$lib/sync/contract';

const DB_NAME = 'test_training';
let dbUrl: string;
let userA: User;
let userB: User;

type Handler = (event: never) => Response | Promise<Response>;
type Route = Partial<Record<'GET' | 'PUT' | 'DELETE', Handler>>;

const COLLECTIONS = {
	sessions: () => import('../../src/routes/api/training/sessions/+server'),
	plans: () => import('../../src/routes/api/training/plans/+server'),
	goals: () => import('../../src/routes/api/training/goals/+server'),
	exercises: () => import('../../src/routes/api/training/exercises/+server'),
	measurements: () => import('../../src/routes/api/training/measurements/+server')
};
const ITEMS = {
	sessions: () => import('../../src/routes/api/training/sessions/[id]/+server'),
	plans: () => import('../../src/routes/api/training/plans/[id]/+server'),
	goals: () => import('../../src/routes/api/training/goals/[id]/+server'),
	exercises: () => import('../../src/routes/api/training/exercises/[id]/+server'),
	measurements: () => import('../../src/routes/api/training/measurements/[id]/+server')
};
type Kind = keyof typeof COLLECTIONS;

const list = async (kind: Kind, user: User | null, searchParams: Record<string, string> = {}) =>
	((await COLLECTIONS[kind]()) as Route).GET!(createMockEvent({ user, searchParams }) as never);

const send = async (
	kind: Kind,
	method: 'PUT' | 'DELETE',
	user: User | null,
	id: string,
	opts: { body?: Record<string, unknown>; editedAt?: string } = {}
) =>
	((await ITEMS[kind]()) as Route)[method]!(
		createMockEvent({
			user,
			method,
			params: { id },
			body: opts.body,
			headers: opts.editedAt ? { [CLIENT_EDITED_AT_HEADER]: opts.editedAt } : {}
		}) as never
	);

const sessionBody = (patch: Record<string, unknown> = {}) => ({
	date: '2026-03-02',
	startedAt: '2026-03-02T17:00:00.000Z',
	endedAt: '2026-03-02T18:00:00.000Z',
	netKcal: 140,
	doc: fullSessionDoc(),
	...patch
});
const BODIES: Record<Kind, Record<string, unknown>> = {
	sessions: sessionBody(),
	plans: { name: 'Ganzkörper', archived: false, doc: planDoc() },
	goals: { startDate: '2026-03-02', endDate: null, mainGoal: 'muscle', doc: goalDoc() },
	exercises: { name: 'Eigene Übung', archived: false, doc: exerciseDoc() },
	measurements: { kind: 'knee_to_wall', date: '2026-03-02', side: 'left', value: 10.5 }
};
const KINDS = Object.keys(BODIES) as Kind[];
const SINGULAR: Record<Kind, string> = {
	sessions: 'session',
	plans: 'plan',
	goals: 'goal',
	exercises: 'exercise',
	measurements: 'measurement'
};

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

describe('training routes', () => {
	it('answers every documented operation in its documented shape', async () => {
		const id = trainingId(500);
		const put = (kind: Kind) => send(kind, 'PUT', userA, id, { body: BODIES[kind] });
		await expectResponseContract('PUT', '/api/training/sessions/{id}', await put('sessions'));
		await expectResponseContract('PUT', '/api/training/plans/{id}', await put('plans'));
		await expectResponseContract('PUT', '/api/training/goals/{id}', await put('goals'));
		await expectResponseContract('PUT', '/api/training/exercises/{id}', await put('exercises'));
		await expectResponseContract(
			'PUT',
			'/api/training/measurements/{id}',
			await put('measurements')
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

		const remove = (kind: Kind) => send(kind, 'DELETE', userA, id);
		await expectResponseContract('DELETE', '/api/training/sessions/{id}', await remove('sessions'));
		await expectResponseContract('DELETE', '/api/training/plans/{id}', await remove('plans'));
		await expectResponseContract('DELETE', '/api/training/goals/{id}', await remove('goals'));
		await expectResponseContract(
			'DELETE',
			'/api/training/exercises/{id}',
			await remove('exercises')
		);
		await expectResponseContract(
			'DELETE',
			'/api/training/measurements/{id}',
			await remove('measurements')
		);
	});

	it.each(KINDS)('stores %s as sent and gives them back unchanged', async (kind) => {
		const id = trainingId(501);
		const response = await send(kind, 'PUT', userA, id, { body: BODIES[kind] });
		expect(response.status).toBe(200);
		const row = (await response.json())[SINGULAR[kind]];
		expect(row).toMatchObject({ id, ...BODIES[kind] });
		expect(row).not.toHaveProperty('userId');

		const listed = (await (await list(kind, userA)).json())[kind];
		expect(listed).toEqual([row]);
	});

	it.each(KINDS)('keeps %s of two accounts with the same id apart', async (kind) => {
		const id = trainingId(502);
		await send(kind, 'PUT', userA, id, { body: BODIES[kind] });
		expect((await send(kind, 'DELETE', userB, id)).status).toBe(404);
		expect((await send(kind, 'PUT', userB, id, { body: BODIES[kind] })).status).toBe(200);
		expect((await send(kind, 'DELETE', userB, id)).status).toBe(204);
		expect((await (await list(kind, userA)).json())[kind]).toHaveLength(1);
		expect((await (await list(kind, userB)).json())[kind]).toHaveLength(0);
	});

	it.each(KINDS)('needs a signed-in user for %s', async (kind) => {
		expect((await list(kind, null)).status).toBe(401);
		expect((await send(kind, 'PUT', null, trainingId(1), { body: BODIES[kind] })).status).toBe(401);
		expect((await send(kind, 'DELETE', null, trainingId(1))).status).toBe(401);
	});

	it('lets the later edit of two devices win, whichever arrives last', async () => {
		const id = trainingId(503);
		const edit = (notes: string, editedAt: string) =>
			send('sessions', 'PUT', userA, id, {
				body: sessionBody({ doc: sessionDoc({ notes }) }),
				editedAt
			});
		expect((await edit('phone', '2026-03-02T19:00:00.000Z')).status).toBe(200);
		const lost = await edit('watch', '2026-03-02T18:30:00.000Z');
		await expectResponseContract('PUT', '/api/training/sessions/{id}', lost);
		expect(lost.status).toBe(409);
		expect(lost.headers.get('x-sync-conflict')).toBe('server-newer');

		const [stored] = (await (await list('sessions', userA)).json()).sessions;
		expect(stored.doc.notes).toBe('phone');
		expect(stored.updatedAt).toBe('2026-03-02T19:00:00.000Z');

		expect((await edit('phone again', '2026-03-02T19:00:00.000Z')).status).toBe(200);
	});

	it('refuses a delete older than the stored edit', async () => {
		const id = trainingId(504);
		await send('sessions', 'PUT', userA, id, {
			body: sessionBody(),
			editedAt: '2026-03-02T19:00:00.000Z'
		});
		const stale = await send('sessions', 'DELETE', userA, id, {
			editedAt: '2026-03-02T18:00:00.000Z'
		});
		await expectResponseContract('DELETE', '/api/training/sessions/{id}', stale);
		expect(stale.status).toBe(409);
		const newer = await send('sessions', 'DELETE', userA, id, {
			editedAt: '2026-03-02T20:00:00.000Z'
		});
		expect(newer.status).toBe(204);
		expect((await send('sessions', 'DELETE', userA, id)).status).toBe(404);
	});

	it('takes a running workout, then its finished copy', async () => {
		const id = trainingId(505);
		const running = await send('sessions', 'PUT', userA, id, {
			body: sessionBody({ endedAt: null, netKcal: null })
		});
		expect((await running.json()).session).toMatchObject({ endedAt: null, netKcal: null });
		const finished = await send('sessions', 'PUT', userA, id, { body: sessionBody() });
		expect((await finished.json()).session.endedAt).toBe('2026-03-02T18:00:00.000Z');
		expect((await (await list('sessions', userA)).json()).sessions).toHaveLength(1);
	});

	it('fills what a client leaves out and lowercases ids', async () => {
		const set = trainingId(12).replace('7a', 'ab');
		const own = trainingId(77).replace('7a', 'cd');
		const response = await send('sessions', 'PUT', userA, trainingId(506), {
			body: {
				date: '2026-03-02',
				startedAt: '2026-03-02T17:00:00Z',
				doc: {
					activity: 'strength',
					items: [
						{
							id: trainingId(1),
							exerciseId: own.toUpperCase(),
							name: 'Curl',
							mode: 'reps',
							restSec: 90,
							sets: [{ id: set.toUpperCase(), kind: 'work', status: 'open' }]
						}
					]
				}
			}
		});
		await expectResponseContract('PUT', '/api/training/sessions/{id}', response);
		const { session } = await response.json();
		expect(session.doc).toEqual(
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

	it('pages workouts newest first, also when two started together', async () => {
		const start = (n: number) => `2026-03-0${n}T10:00:00.000Z`;
		for (const [index, day] of [1, 2, 2, 3].entries()) {
			await send('sessions', 'PUT', userA, trainingId(600 + index), {
				body: sessionBody({
					date: `2026-03-0${day}`,
					startedAt: start(day),
					endedAt: null,
					doc: sessionDoc()
				})
			});
		}
		const ids: string[] = [];
		let before: string | null = null;
		do {
			const page: { sessions: { id: string }[]; nextBefore: string | null } = await (
				await list('sessions', userA, { limit: '1', ...(before ? { before } : {}) })
			).json();
			ids.push(...page.sessions.map((session) => session.id));
			before = page.nextBefore;
		} while (before);
		expect(ids).toEqual([603, 602, 601, 600].map(trainingId));

		const range = await (
			await list('sessions', userA, { from: '2026-03-02', to: '2026-03-02' })
		).json();
		expect(range.sessions).toHaveLength(2);
		const bad = await list('sessions', userA, { before: 'yesterday' });
		await expectResponseContract('GET', '/api/training/sessions', bad);
		expect(bad.status).toBe(400);
		expect((await list('sessions', userA, { from: '2026-02-30' })).status).toBe(400);
	});

	it.each([
		['sessions', sessionBody({ endedAt: '2026-03-02T16:59:59.000Z' })],
		['sessions', sessionBody({ date: '2026-02-30' })],
		['goals', { ...BODIES.goals, startDate: '2026-03-03' }],
		['goals', { ...BODIES.goals, endDate: '2026-03-01' }],
		['goals', { ...BODIES.goals, mainGoal: 'bigger' }],
		['plans', { ...BODIES.plans, name: ' ' }],
		['exercises', { ...BODIES.exercises, doc: exerciseDoc({ contributions: { quads: 0.25 } }) }],
		['measurements', { ...BODIES.measurements, value: 201 }]
	] as [Kind, Record<string, unknown>][])('refuses invalid %s', async (kind, body) => {
		const response = await send(kind, 'PUT', userA, trainingId(507), { body });
		expect(response.status).toBe(400);
		expect((await (await list(kind, userA)).json())[kind]).toHaveLength(0);
	});
});

describe('training in the account', () => {
	const rows = async (user: User) => {
		const db = getTestDB(dbUrl);
		return {
			sessions: await db
				.select()
				.from(trainingSessions)
				.where(eq(trainingSessions.userId, user.id)),
			plans: await db.select().from(trainingPlans).where(eq(trainingPlans.userId, user.id)),
			goals: await db.select().from(trainingGoals).where(eq(trainingGoals.userId, user.id)),
			exercises: await db
				.select()
				.from(trainingExercises)
				.where(eq(trainingExercises.userId, user.id)),
			measurements: await db
				.select()
				.from(trainingMeasurements)
				.where(eq(trainingMeasurements.userId, user.id))
		};
	};
	const seed = async () => {
		for (const [index, kind] of KINDS.entries()) {
			const response = await send(kind, 'PUT', userA, trainingId(700 + index), {
				body: BODIES[kind]
			});
			expect(response.status).toBe(200);
		}
	};
	const content = (all: Awaited<ReturnType<typeof rows>>) =>
		Object.values(all)
			.flat()
			.map(({ userId: _u, createdAt: _c, updatedAt: _t, ...row }) => row);

	it('exports every kind and imports it into another account, once', async () => {
		await seed();
		const { buildAccountExport } = await import('$lib/server/export');
		const { parseImportFile, runImport } = await import('$lib/server/import');
		const archive = await new Response(await buildAccountExport(userA.id)).arrayBuffer();
		const files = unzipSync(new Uint8Array(archive));
		const csv = strFromU8(
			Object.entries(files).find(([name]) => name.endsWith('csv/training-sets.csv'))![1]
		);
		const lines = csv.trim().split('\r\n');
		expect(lines).toHaveLength(5);
		expect(lines[2]).toContain('Barbell back squat,2,work,done,80,8,,,,1.5');
		expect(lines[2]).toContain('2,Left knee,Low bar');
		expect(lines[0]).toContain('net_kcal,workout_notes,exercise');
		expect(csv).toContain(',140,"Gut geschlafen\nZeile 2",Barbell back squat,2,');

		const parsed = await parseImportFile(new File([archive], 'export.zip'), 'UTC');
		expect(parsed.issues).toEqual([]);
		const summary = await runImport(userB.id, parsed, 'commit');
		expect(summary.imported).toBe(5);
		expect(content(await rows(userB))).toEqual(content(await rows(userA)));

		const again = await runImport(userB.id, parsed, 'commit');
		expect(again).toMatchObject({ imported: 0, skipped: 5 });
	});

	it('still imports an export file from before the workout module', async () => {
		const { parseImportFile, runImport } = await import('$lib/server/import');
		const file = new File(
			[
				JSON.stringify({
					formatVersion: 1,
					weightEntries: [{ entryDate: '2026-03-02', weightKg: 80 }]
				})
			],
			'bissbilanz.json'
		);
		const summary = await runImport(userA.id, await parseImportFile(file, 'UTC'), 'commit');
		expect(summary).toMatchObject({ imported: 1, issues: [] });
	});

	it('counts workouts and measurements into the range of the account data', async () => {
		const { getAccountDataRange } = await import('$lib/server/account');
		await send('sessions', 'PUT', userA, trainingId(710), {
			body: sessionBody({ date: '2020-01-05' })
		});
		await send('measurements', 'PUT', userA, trainingId(711), {
			body: { ...BODIES.measurements, date: '2026-05-01' }
		});
		expect(await getAccountDataRange(userA.id)).toEqual({
			earliest: '2020-01-05',
			latest: '2026-05-01'
		});
	});

	it('goes with the account', async () => {
		await seed();
		await getTestDB(dbUrl).delete(users).where(eq(users.id, userA.id));
		expect(content(await rows(userA))).toEqual([]);
	});
});
