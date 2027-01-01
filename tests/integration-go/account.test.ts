import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import { strFromU8, unzipSync } from 'fflate';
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
	trainingId
} from '../helpers/training';
import {
	trainingExercises,
	trainingGoals,
	trainingMeasurements,
	trainingPlans,
	trainingSessions,
	userPreferences,
	users
} from '$lib/server/schema';
import { DEFAULT_HIDDEN_MUSCLES } from '$lib/training/preferences';
import { request } from './server';

const DB_NAME = 'test_go_training_account';
let dbUrl: string;
let a: string;
let b: string;

const TABLES = {
	sessions: trainingSessions,
	plans: trainingPlans,
	goals: trainingGoals,
	exercises: trainingExercises,
	measurements: trainingMeasurements
};
type Kind = keyof typeof TABLES;

const session = (patch: Record<string, unknown> = {}) => ({
	date: '2026-03-02',
	startedAt: '2026-03-02T17:00:00.000Z',
	endedAt: '2026-03-02T18:00:00.000Z',
	netKcal: 140,
	doc: fullSessionDoc(),
	...patch
});
const goal = { startDate: '2026-03-02', endDate: null, mainGoal: 'muscle', doc: goalDoc() };
const measurement = { kind: 'knee_to_wall', date: '2026-03-02', side: 'left', value: 10.5 };
const ONE_OF_EACH: [Kind, Record<string, unknown>][] = [
	['sessions', session()],
	['plans', { name: 'Ganzkörper', archived: false, doc: planDoc() }],
	['goals', goal],
	['exercises', { name: 'Eigene Übung', archived: false, doc: exerciseDoc() }],
	['measurements', measurement]
];

const db = () => getTestDB(dbUrl);

const put = async (user: string, kind: Kind, n: number, body: Record<string, unknown>) => {
	const response = await request(user, 'PUT', `/api/training/${kind}/${trainingId(n)}`, { body });
	expect(response.status).toBe(200);
};
const seed = async (user: string) => {
	for (const [index, [kind, body]] of ONE_OF_EACH.entries()) await put(user, kind, index, body);
};
const rows = async (user: string) => {
	const found: Record<string, unknown>[] = [];
	for (const table of Object.values(TABLES)) {
		for (const row of await db().select().from(table).where(eq(table.userId, user))) {
			const { userId: _u, createdAt: _c, updatedAt: _t, ...rest } = row;
			found.push(rest);
		}
	}
	return found;
};

const exportFiles = async (user: string) => {
	const response = await request(user, 'GET', '/api/account/export');
	expect(response.status).toBe(200);
	const archive = await response.arrayBuffer();
	const files = Object.entries(unzipSync(new Uint8Array(archive)));
	const text = (end: string) => strFromU8(files.find(([name]) => name.endsWith(end))![1]);
	return { archive, text };
};
const importFile = async (user: string, content: BlobPart | object, mode = 'commit') => {
	const file = content instanceof ArrayBuffer ? content : JSON.stringify(content);
	const form = new FormData();
	form.set('file', new File([file], content === file ? 'export.zip' : 'bissbilanz.json'));
	form.set('mode', mode);
	const response = await request(user, 'POST', '/api/account/import', { form });
	expect(response.status).toBe(200);
	return response.json();
};

beforeAll(async () => {
	dbUrl = await createTestDatabase(DB_NAME);
	await runTestMigrations(dbUrl);
	vi.doMock('$lib/server/db', () => ({ getDB: () => db() }));
});

afterAll(async () => {
	await closeTestDB(dbUrl);
	await dropTestDatabase(DB_NAME);
});

beforeEach(async () => {
	await db().delete(users);
	[a, b] = (
		await db()
			.insert(users)
			.values([{ infomaniakSub: 'training-a' }, { infomaniakSub: 'training-b' }])
			.returning()
	).map(({ id }) => id);
});

describe('the export', () => {
	it('has every kind, which another account can import once', async () => {
		await seed(a);
		const { archive, text } = await exportFiles(a);
		const csv = text('csv/training-sets.csv');
		const lines = csv.trim().split('\r\n');
		expect(lines).toHaveLength(5);
		expect(lines[0]).toContain('net_kcal,workout_notes,exercise');
		expect(lines[2]).toContain('Barbell back squat,2,work,done,80,8,,,,1.5');
		expect(lines[2]).toContain('2,Left knee,Low bar');
		expect(csv).toContain(',140,"Gut geschlafen\nZeile 2",Barbell back squat,2,');
		expect(text('README.txt')).toContain('training-sets.csv');

		const preview = await importFile(b, archive, 'preview');
		expect(preview).toMatchObject({ mode: 'preview', imported: 0, issues: [] });
		expect(await rows(b)).toEqual([]);
		expect(await importFile(b, archive)).toMatchObject({ imported: 5, skipped: 0, issues: [] });
		expect(await rows(b)).toEqual(await rows(a));
		expect(await importFile(b, archive)).toMatchObject({ imported: 0, skipped: 5 });
	});

	it('keeps what a newer app stored, and a cardio workout as one line', async () => {
		await put(a, 'sessions', 1, session({ doc: sessionDoc({ activity: 'run', distanceM: 5000 }) }));
		await db()
			.update(trainingSessions)
			.set({ doc: { ...sessionDoc(), fromTomorrow: [1, { b: null }] } as never });
		const { text } = await exportFiles(a);
		expect(JSON.parse(text('bissbilanz.json')).trainingSessions).toMatchObject([
			{ id: trainingId(1), doc: { fromTomorrow: [1, { b: null }] } }
		]);
		expect(text('csv/training-sets.csv').trim().split('\r\n')).toHaveLength(2);
	});

	it('has all workouts of many pages, in order', async () => {
		await db()
			.insert(trainingSessions)
			.values(
				Array.from({ length: 530 }, (_, n) => ({
					userId: a,
					id: trainingId(530 - n),
					date: '2023-01-01',
					startedAt: new Date(Date.UTC(2023, 0, 1 + Math.floor(n / 3))),
					doc: fullSessionDoc()
				}))
			);
		const { text } = await exportFiles(a);
		const exported: { id: string; startedAt: string }[] = JSON.parse(
			text('bissbilanz.json')
		).trainingSessions;
		const keys = exported.map(({ id, startedAt }) => `${startedAt} ${id}`);
		expect(new Set(keys).size).toBe(530);
		expect(keys).toEqual(keys.toSorted());
		expect(text('csv/training-sets.csv').trim().split('\r\n')).toHaveLength(1 + 530 * 4);
	});
});

describe('the import', () => {
	const workout = (id: string, patch: Record<string, unknown> = {}) => ({
		id,
		...session(),
		...patch
	});

	it('takes a file from before the workouts', async () => {
		const file = { formatVersion: 1, weightEntries: [{ entryDate: '2026-03-02', weightKg: 80 }] };
		expect(await importFile(a, file)).toMatchObject({ imported: 1, issues: [] });
	});

	it('skips what is there and takes the first of what comes twice', async () => {
		await put(a, 'sessions', 1, session());
		await put(b, 'sessions', 2, session());
		const file = {
			trainingSessions: [
				workout(trainingId(1), { netKcal: 1 }),
				workout(trainingId(2), { netKcal: 2 }),
				workout(trainingId(2).toUpperCase(), { netKcal: 3 })
			],
			trainingPlans: [{ id: trainingId(3), name: ' Plan ', doc: planDoc() }]
		};
		expect(await importFile(a, file)).toMatchObject({ imported: 2, skipped: 1, issues: [] });
		const stored = await db()
			.select()
			.from(trainingSessions)
			.where(eq(trainingSessions.userId, a))
			.orderBy(asc(trainingSessions.id));
		expect(stored).toMatchObject([
			{ id: trainingId(1), netKcal: 140 },
			{ id: trainingId(2), netKcal: 2 }
		]);
		expect(await db().select().from(trainingPlans)).toMatchObject([{ userId: a, name: 'Plan' }]);
	});

	it('names what it cannot read and stores nothing of that file', async () => {
		const summary = await importFile(a, {
			trainingSessions: [
				workout('x'),
				workout(trainingId(1), { endedAt: '2026-03-02T16:00:00Z' }),
				workout(trainingId(2)),
				{}
			],
			trainingGoals: [{ id: trainingId(3), ...goal, startDate: '2026-03-03' }],
			trainingMeasurements: [null, { id: trainingId(4), ...measurement }]
		});
		expect(summary.imported).toBe(0);
		expect(JSON.stringify(summary.issues)).toContain('trainingSessions');
		expect(await rows(a)).toEqual([]);
	});
});

describe('the account', () => {
	const range = async (user: string) => {
		const response = await request(user, 'GET', '/api/account');
		await expectResponseContract('GET', '/api/account', response);
		return (await response.json()).dataRange;
	};

	it('counts workouts and measurements into its days', async () => {
		expect(await range(a)).toEqual({ earliest: null, latest: null });
		await put(a, 'sessions', 1, session({ date: '2020-01-05' }));
		expect(await range(a)).toEqual({ earliest: '2020-01-05', latest: '2020-01-05' });
		await put(a, 'measurements', 2, { ...measurement, date: '2026-05-01' });
		expect(await range(a)).toEqual({ earliest: '2020-01-05', latest: '2026-05-01' });
		expect(await range(b)).toEqual({ earliest: null, latest: null });
	});

	it('takes its workouts along when it is deleted', async () => {
		await seed(a);
		await seed(b);
		const response = await request(a, 'DELETE', '/api/account');
		expect(response.status).toBe(204);
		expect(await rows(a)).toEqual([]);
		expect(await rows(b)).toHaveLength(5);
	});
});

describe('merging two accounts', () => {
	it.each(['this', 'other'] as const)(
		'keeps the workouts of both and the module on (settings of %s)',
		async (prefer) => {
			const [admin] = await db()
				.insert(users)
				.values({ infomaniakSub: 'training-admin', isAdmin: true })
				.returning();
			const note = (notes: string) => session({ doc: sessionDoc({ notes }) });
			await seed(b);
			await put(b, 'sessions', 0, note('gone'));
			await put(a, 'sessions', 0, note('kept'));
			await put(a, 'sessions', 8, note('kept'));
			await put(b, 'sessions', 9, note('gone'));
			await db()
				.insert(userPreferences)
				.values([
					{ userId: a, trainingEnabled: prefer === 'other', effortScale: 'rpe' },
					{ userId: b, trainingEnabled: prefer === 'this', effortScale: 'left' }
				]);

			const response = await request(admin.id, 'POST', `/api/admin/users/${a}/merge`, {
				body: { otherId: b, prefer }
			});
			expect(response.status).toBe(200);

			const sessions = await db().select().from(trainingSessions).orderBy(asc(trainingSessions.id));
			expect(sessions.map(({ userId, id, doc }) => [userId, id, doc.notes])).toEqual([
				[a, trainingId(0), prefer === 'this' ? 'kept' : 'gone'],
				[a, trainingId(8), 'kept'],
				[a, trainingId(9), 'gone']
			]);
			expect(await rows(a)).toHaveLength(7);
			expect(await db().select().from(userPreferences)).toMatchObject([
				{ userId: a, trainingEnabled: true, effortScale: prefer === 'this' ? 'rpe' : 'left' }
			]);
		}
	);
});

describe('the settings', () => {
	const settings = async (user: string, body?: Record<string, unknown>) => {
		const response = await request(user, body ? 'PATCH' : 'GET', '/api/preferences', { body });
		expect(response.status).toBe(200);
		if (body) await expectResponseContract('PATCH', '/api/preferences', response);
		else await expectResponseContract('GET', '/api/preferences', response);
		const { preferences } = await response.json();
		return Object.fromEntries(
			Object.entries(preferences).filter(([key]) =>
				/^(training|showTraining|effort|hiddenMuscles|maxHeartRate)/.test(key)
			)
		);
	};
	const DEFAULTS = {
		trainingEnabled: false,
		showTrainingWidget: false,
		effortPrompt: 'last',
		effortScale: 'left',
		hiddenMuscles: DEFAULT_HIDDEN_MUSCLES,
		trainingNotes: ['low_food'],
		maxHeartRate: null,
		maxHeartRateSource: null
	};

	it('are off until somebody turns the workouts on', async () => {
		expect(await settings(a)).toEqual(DEFAULTS);
		await settings(a, { trainingEnabled: true, effortPrompt: 'every' });
		expect(await settings(a)).toEqual({
			...DEFAULTS,
			trainingEnabled: true,
			effortPrompt: 'every'
		});
		expect(await settings(b)).toEqual(DEFAULTS);
	});

	it('are stored as sent, and refused when they make no sense', async () => {
		const values = {
			trainingEnabled: true,
			showTrainingWidget: true,
			effortPrompt: 'never',
			effortScale: 'rpe',
			hiddenMuscles: ['neck'],
			trainingNotes: ['readiness'],
			maxHeartRate: 188,
			maxHeartRateSource: 'entered'
		};
		expect(await settings(a, values)).toEqual(values);
		for (const body of [
			{ trainingEnabled: 'yes' },
			{ showTrainingWidget: 'yes' },
			{ effortPrompt: 'sometimes' },
			{ effortScale: 'borg' },
			{ hiddenMuscles: ['Not a slug'] },
			{ trainingNotes: ['horoscope'] },
			{ maxHeartRate: 20 }
		]) {
			expect((await request(a, 'PATCH', '/api/preferences', { body })).status).toBe(400);
		}
		expect(await settings(a)).toEqual(values);
	});
});
