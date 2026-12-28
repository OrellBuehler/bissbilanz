import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
	closeTestDB,
	createTestDatabase,
	dropTestDatabase,
	getTestDB,
	runTestMigrations
} from './helpers';
import { dayProperties, users } from '$lib/server/schema';

const DB_NAME = 'test_stats_calendar';
let dbUrl: string;
let userId: string;

beforeAll(async () => {
	dbUrl = await createTestDatabase(DB_NAME);
	await runTestMigrations(dbUrl);
	const db = getTestDB(dbUrl);
	vi.doMock('$lib/server/db', async () => ({
		...(await import('$lib/server/schema')),
		getDB: () => db
	}));
	const [user] = await db.insert(users).values({ infomaniakSub: 'stats-calendar' }).returning();
	userId = user.id;
	await db.insert(dayProperties).values([
		{ userId, date: '0050-02-28', notes: 'early' },
		{ userId, date: '2026-02-28', notes: 'late' }
	]);
});

afterAll(async () => {
	await closeTestDB(dbUrl);
	await dropTestDatabase(DB_NAME);
});

const calendar = async (month: string) => {
	const { GET } = await import('../../src/routes/api/stats/calendar/+server');
	const response = await GET({
		locals: { user: { id: userId } },
		url: new URL(`http://localhost/api/stats/calendar?month=${month}`)
	} as never);
	return { status: response.status, body: await response.json() };
};

describe('GET /api/stats/calendar', () => {
	it.each([
		['0050-02', ['0050-02-28']],
		['2026-02', ['2026-02-28']]
	])('answers for %s', async (month, notedDates) => {
		expect(await calendar(month)).toEqual({ status: 200, body: { days: {}, notedDates } });
	});

	it('refuses the year 0, which the database does not have', async () => {
		expect((await calendar('0000-01')).status).toBe(400);
	});
});
