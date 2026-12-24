import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import {
	dayProperties,
	fastingSessions,
	foodEntries,
	foods,
	sleepEntries,
	supplementIngredients,
	supplements,
	userPreferences,
	users,
	weightEntries,
	yearRecaps
} from '$lib/server/schema';
import { at, isoDay } from '../helpers/recap-diary';
import {
	closeTestDB,
	createTestDatabase,
	dropTestDatabase,
	getTestDB,
	runTestMigrations
} from './helpers';

const DB_NAME = 'test_recaps';
let dbUrl: string;
let db: ReturnType<typeof getTestDB>;
let service: typeof import('$lib/server/recaps');
let deleteSupplement: typeof import('$lib/server/supplements').deleteSupplement;
let user: { id: string; isAdmin: boolean };
let foodIds: string[];

const now = (iso: string) => vi.setSystemTime(new Date(iso));

const logDays = async (userId: string, days: number, from = 0) => {
	const rows = await db
		.insert(foods)
		.values(
			['Skyr', 'Oats', 'Banana', 'Bread', 'Apple'].map((name) => ({
				userId,
				name,
				servingSize: 100,
				servingUnit: 'g' as const,
				calories: 100,
				protein: 10,
				carbs: 10,
				fat: 2,
				fiber: 1
			}))
		)
		.returning();
	const ids = rows.map((row) => row.id);
	await db.insert(foodEntries).values(
		Array.from({ length: days }, (_, i) => i + from).flatMap((day) =>
			ids.map((foodId, i) => ({
				userId,
				foodId,
				date: isoDay(2026, day),
				mealType: ['Breakfast', 'Breakfast', 'Lunch', 'Lunch', 'Dinner'][i],
				servings: 2,
				eatenAt: new Date(at(2026, day, [420, 420, 720, 720, 1080][i]))
			}))
		)
	);
	return ids;
};

beforeAll(async () => {
	dbUrl = await createTestDatabase(DB_NAME);
	await runTestMigrations(dbUrl);
	db = getTestDB(dbUrl);
	vi.doMock('$lib/server/db', () => ({ getDB: () => db }));
	service = await import('$lib/server/recaps');
	({ deleteSupplement } = await import('$lib/server/supplements'));
});

afterAll(async () => {
	vi.doUnmock('$lib/server/db');
	await closeTestDB(dbUrl);
	await dropTestDatabase(DB_NAME);
});

beforeEach(async () => {
	vi.useFakeTimers({ toFake: ['Date'] });
	now('2026-12-31T12:00:00Z');
	await db.delete(users);
	const [row] = await db.insert(users).values({ infomaniakSub: 'recap' }).returning();
	user = { id: row.id, isAdmin: false };
	foodIds = await logDays(user.id, 100);
});

afterEach(() => {
	vi.useRealTimers();
});

const stored = () => db.select().from(yearRecaps).where(eq(yearRecaps.userId, user.id));

describe('unlocking', () => {
	it('is locked before 31 December', async () => {
		now('2026-12-30T23:00:00Z');
		expect(await service.listRecaps(user)).toEqual([]);
		expect(await service.getRecap(user, 2026)).toBeNull();
		expect(await stored()).toHaveLength(0);
	});

	it('opens at midnight of the user', async () => {
		await db.insert(userPreferences).values({ userId: user.id, timeZone: 'Pacific/Auckland' });
		now('2026-12-30T12:00:00Z');
		expect(await service.listRecaps(user)).toEqual([{ year: 2026, preview: false }]);
		expect((await service.getRecap(user, 2026))?.recap.days.logged).toBe(100);
	});

	it('is not offered with too few logged days', async () => {
		await db.delete(foodEntries);
		await logDays(user.id, 59);
		expect(await service.listRecaps(user)).toEqual([]);
		expect(await service.getRecap(user, 2026)).toBeNull();
	});

	it('shows an admin the running year without storing it', async () => {
		now('2026-11-01T12:00:00Z');
		const admin = { ...user, isAdmin: true };
		expect(await service.listRecaps(admin)).toEqual([{ year: 2026, preview: true }]);
		expect(await service.getRecap(admin, 2026)).toMatchObject({ preview: true, finalized: false });
		expect(await stored()).toHaveLength(0);
	});
});

describe('storing', () => {
	it('follows late edits until 7 January and then never changes', async () => {
		const first = await service.getRecap(user, 2026);
		expect(first).toMatchObject({ finalized: false, preview: false });
		expect(await stored()).toHaveLength(1);

		await logDays(user.id, 1, 364);
		now('2027-01-07T12:00:00Z');
		expect((await service.getRecap(user, 2026))?.recap.days.logged).toBe(101);

		now('2027-01-08T12:00:00Z');
		expect(await service.getRecap(user, 2026)).toMatchObject({ finalized: true });

		await db.delete(foodEntries);
		now('2029-06-01T12:00:00Z');
		const later = await service.getRecap(user, 2026);
		expect(later?.recap.days.logged).toBe(101);
		expect(later?.recap.foods?.items.map((item) => item.name)).toContain('Skyr');
		expect(await service.listRecaps(user)).toEqual([{ year: 2026, preview: false }]);
	});

	it('survives two first looks at once', async () => {
		const both = await Promise.all([service.getRecap(user, 2026), service.getRecap(user, 2026)]);
		expect(both.every((result) => result?.recap.days.logged === 100)).toBe(true);
		expect(await stored()).toHaveLength(1);
	});

	it('goes with the account', async () => {
		await service.getRecap(user, 2026);
		await db.delete(users).where(eq(users.id, user.id));
		expect(await db.select().from(yearRecaps)).toHaveLength(0);
	});
});

describe('share choice', () => {
	it('is kept through recalculation and is the start for the next year', async () => {
		expect(await service.updateRecapShare(user.id, 2026, ['days'])).toBeNull();
		await service.getRecap(user, 2026);
		expect(await service.updateRecapShare(user.id, 2026, ['days', 'sleep'])).toEqual([
			'days',
			'sleep'
		]);
		expect((await service.getRecap(user, 2026))?.shareItems).toEqual(['days', 'sleep']);

		await db.insert(foodEntries).values(
			Array.from({ length: 70 }, (_, day) => ({
				userId: user.id,
				foodId: foodIds[0],
				date: isoDay(2027, day),
				mealType: 'Lunch',
				servings: 1
			}))
		);
		now('2027-12-31T12:00:00Z');
		expect((await service.getRecap(user, 2027))?.shareItems).toEqual(['days', 'sleep']);
		expect(await service.listRecaps(user)).toEqual([
			{ year: 2027, preview: false },
			{ year: 2026, preview: false }
		]);
	});

	it('can be empty', async () => {
		await service.getRecap(user, 2026);
		expect(await service.updateRecapShare(user.id, 2026, [])).toEqual([]);
	});
});

describe('a deleted supplement', () => {
	const logSupplement = async (from: number, days: number, year = 2026) => {
		const [vitamin] = await db
			.insert(supplements)
			.values({ userId: user.id, name: 'Vitamin D', scheduleType: 'daily' })
			.returning();
		const [backing] = await db
			.insert(foods)
			.values({
				userId: user.id,
				name: 'Vitamin D',
				kind: 'supplement',
				servingSize: 1,
				servingUnit: 'g',
				calories: 5,
				protein: 0,
				carbs: 0,
				fat: 0,
				fiber: 0
			})
			.returning();
		await db
			.insert(supplementIngredients)
			.values({ supplementId: vitamin.id, foodId: backing.id, servings: 1, sortOrder: 0 });
		await db.insert(foodEntries).values(
			Array.from({ length: days }, (_, day) => ({
				userId: user.id,
				foodId: backing.id,
				supplementId: vitamin.id,
				date: isoDay(year, day + from),
				mealType: 'Breakfast',
				servings: 1
			}))
		);
		await deleteSupplement(user.id, vitamin.id);
	};

	it('does not turn into a food of the review', async () => {
		await logSupplement(0, 200);
		const result = await service.getRecap(user, 2026);
		expect(result?.recap.days.logged).toBe(100);
		expect(result?.recap.foods?.items.map((item) => item.name)).not.toContain('Vitamin D');
		expect(JSON.stringify(result?.recap)).not.toContain('Vitamin D');
	});

	it('does not count towards the logged days', async () => {
		await db.delete(foodEntries);
		await logSupplement(0, 100);
		await logSupplement(0, 40, 2025);
		expect(await service.listRecaps(user)).toEqual([]);
		expect((await service.gatherRecapInput(user.id, 2026, 'UTC')).earlier.days).toBe(0);
	});
});

describe('the input', () => {
	it('reads every part of the diary', async () => {
		const [vitamin] = await db
			.insert(supplements)
			.values({ userId: user.id, name: 'Vitamin D', scheduleType: 'daily' })
			.returning();
		await db.insert(foodEntries).values([
			{
				userId: user.id,
				foodId: foodIds[0],
				supplementId: vitamin.id,
				date: '2026-02-01',
				mealType: 'Breakfast',
				servings: 1
			},
			{
				userId: user.id,
				date: '2026-02-01',
				mealType: 'Snacks',
				servings: 2,
				quickName: 'Birthday Cake ',
				quickCalories: 400
			},
			{ userId: user.id, foodId: foodIds[1], date: '2025-12-31', mealType: 'Lunch', servings: 1 }
		]);
		await db.insert(weightEntries).values({
			userId: user.id,
			entryDate: '2026-03-01',
			weightKg: 75.5,
			loggedAt: new Date('2026-03-01T07:00:00Z')
		});
		await db.insert(sleepEntries).values({
			userId: user.id,
			entryDate: '2026-03-01',
			durationMinutes: 450,
			quality: 7,
			bedtime: new Date('2026-02-28T22:00:00Z'),
			loggedAt: new Date('2026-03-01T07:00:00Z')
		});
		await db.insert(dayProperties).values([
			{ userId: user.id, date: '2026-03-01', waterMl: 1800 },
			{ userId: user.id, date: '2026-03-02' }
		]);
		await db.insert(fastingSessions).values({
			userId: user.id,
			startedAt: new Date('2026-03-01T20:00:00Z'),
			endedAt: new Date('2026-03-02T12:00:00Z'),
			targetHours: 16
		});

		const input = await service.gatherRecapInput(user.id, 2026, 'UTC');
		expect(input.entries).toHaveLength(502);
		expect(input.entries[0]).toMatchObject({
			date: '2026-01-01',
			calories: 200,
			protein: 20,
			supplement: false
		});
		expect(input.entries.find((e) => e.supplement)).toMatchObject({ date: '2026-02-01' });
		expect(input.entries.find((e) => e.food?.startsWith('quick:'))).toMatchObject({
			food: 'quick:birthday cake',
			calories: 800
		});
		expect(input.earlier).toEqual({ days: 1, foods: [`food:${foodIds[1]}`] });
		expect(input.supplements).toEqual([{ date: '2026-02-01', name: 'Vitamin D' }]);
		expect(input.weights).toEqual([{ date: '2026-03-01', kg: 75.5 }]);
		expect(input.sleep[0]).toEqual({
			date: '2026-03-01',
			minutes: 450,
			bedtime: '2026-02-28T22:00:00.000Z',
			wakeTime: null
		});
		expect(input.water).toEqual([{ date: '2026-03-01', ml: 1800 }]);
		expect(input.fasts).toHaveLength(1);
	});
});
