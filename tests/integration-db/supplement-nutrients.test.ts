import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import {
	createTestDatabase,
	dropTestDatabase,
	runTestMigrations,
	getTestDB,
	closeTestDB
} from './helpers';
import { users, foods, foodEntries, supplements } from '$lib/server/schema';
import { todayInTimeZone } from '$lib/utils/dates';

/** A supplement counts for the nutrients it brings, never as a food or a meal. */

const DB_NAME = 'test_supplement_nutrients';
let dbUrl: string;
let userId: string;
const today = todayInTimeZone('UTC');

beforeAll(async () => {
	dbUrl = await createTestDatabase(DB_NAME);
	await runTestMigrations(dbUrl);
	const db = getTestDB(dbUrl);
	vi.doMock('$lib/server/db', () => ({
		getDB: () => db,
		withDbRetry: <T>(fn: () => Promise<T>) => fn()
	}));
});

afterAll(async () => {
	await closeTestDB(dbUrl);
	await dropTestDatabase(DB_NAME);
});

beforeEach(async () => {
	const db = getTestDB(dbUrl);
	await db.delete(foodEntries);
	await db.delete(supplements);
	await db.delete(foods);
	await db.delete(users);
	const [user] = await db
		.insert(users)
		.values({ infomaniakSub: `supplement-nutrients-${Date.now()}` })
		.returning();
	userId = user.id;
});

const pill = (name: string, ingredientsText: string, nutrition: Record<string, number> = {}) => ({
	food: {
		name,
		servingSize: 1,
		servingUnit: 'g',
		calories: 0,
		protein: 0,
		carbs: 0,
		fat: 0,
		fiber: 0,
		ingredientsText,
		...nutrition
	}
});

const create = async (name: string, ingredients: unknown[]) => {
	const { createSupplement } = await import('$lib/server/supplements');
	const result = await createSupplement(userId, { name, scheduleType: 'daily', ingredients });
	if (!result.success) throw result.error;
	return result.data;
};

const save = async (id: string, ingredients: unknown[]) => {
	const { updateSupplement } = await import('$lib/server/supplements');
	const result = await updateSupplement(userId, id, { ingredients });
	if (!result.success) throw result.error;
	return result.data!;
};

const logDay = async (supplementId: string) => {
	const { logSupplement } = await import('$lib/server/supplements');
	const result = await logSupplement(userId, supplementId, today);
	expect(result.success).toBe(true);
};

const logSoup = async () => {
	const db = getTestDB(dbUrl);
	const [soup] = await db
		.insert(foods)
		.values({
			userId,
			name: 'Soup',
			servingSize: 100,
			servingUnit: 'g',
			calories: 500,
			protein: 20,
			carbs: 50,
			fat: 10,
			fiber: 5
		})
		.returning();
	await db
		.insert(foodEntries)
		.values({ userId, foodId: soup.id, date: today, mealType: 'Lunch', servings: 1 });
};

describe('supplements in the insights', () => {
	it('are no top food and no variety, but the nutrients they bring count', async () => {
		const supplement = await create('Omega-3', [
			pill('Omega-3', '600 mg'),
			pill('Whey', '30 g', { calories: 120, protein: 24 })
		]);
		await logSoup();
		await logDay(supplement.id);

		const { getTopFoods } = await import('$lib/server/stats');
		const names = (rows: { foodName: string }[]) => rows.map((row) => row.foodName);
		expect(names(await getTopFoods(userId, 7, 10))).toEqual(['Soup']);
		expect(names(await getTopFoods(userId, 7, 10, 'protein'))).toEqual(['Whey', 'Soup']);

		const { getFoodDiversityData, getMealTimingData } = await import('$lib/server/analytics');
		expect(names(await getFoodDiversityData(userId, today, today))).toEqual(['Soup']);
		const timing = await getMealTimingData(userId, today, today);
		expect(Object.fromEntries(timing.map((row) => [row.foodName, row.supplement]))).toEqual({
			Soup: false,
			'Omega-3': true,
			Whey: true
		});

		const { getRdaNutrientEntries } = await import('$lib/server/nutrient-insights');
		const { buildNutrientGapReport } = await import('$lib/server/nutrient-gaps');
		const report = buildNutrientGapReport({
			entries: await getRdaNutrientEntries(userId, today, today),
			sex: 'male',
			goals: null,
			minCoverage: 0.7,
			topContributors: 3,
			window: { startDate: today, endDate: today }
		} as Parameters<typeof buildNutrientGapReport>[0]);
		const omega3 = report.nutrients.find((row) => row.key === 'omega3');
		expect(omega3).toMatchObject({ lowerBound: true, daysMeasured: 1, verdict: 'no_conclusion' });
		expect(omega3?.avgIntake).toBeCloseTo(0.6, 5);
		expect(omega3?.topContributors.map((row) => row.name)).toEqual(['Omega-3']);
	});

	it('keep the nutrients of an ingredient an app sends back unchanged', async () => {
		const supplement = await create('ZMA', [
			pill('Magnesium', '3 capsules', { magnesium: 450 }),
			pill('Zinc', '30 mg')
		]);
		const [magnesium, zinc] = supplement.ingredients;
		expect(zinc.food.zinc).toBe(30);

		const saved = await save(supplement.id, [
			pill('Magnesium', '3.0 capsules'),
			pill('Zinc', '15 mg')
		]);
		expect(saved.ingredients[0].foodId).toBe(magnesium.foodId);
		expect(saved.ingredients[0].food.magnesium).toBe(450);
		expect(saved.ingredients[1].foodId).not.toBe(zinc.foodId);
		expect(saved.ingredients[1].food.zinc).toBe(15);
	});

	it('keep the servings of an unchanged ingredient unless others are given', async () => {
		const supplement = await create('Omega-3', [
			{ ...pill('Omega-3', '2 capsules', { omega3: 0.6 }), servings: 2 }
		]);
		const servings = async (sent: Record<string, number>) => {
			const saved = await save(supplement.id, [{ ...pill('Omega-3', '2 capsules'), ...sent }]);
			return saved.ingredients[0].servings;
		};
		expect(await servings({ servings: 1 })).toBe(2);
		expect(await servings({})).toBe(2);
		expect(await servings({ servings: 3 })).toBe(3);
	});

	it('get the amount an old dose spells out once the supplement is saved again', async () => {
		const supplement = await create('Calcium', [pill('Calcium', '400 mg')]);
		const [{ foodId }] = supplement.ingredients;
		const db = getTestDB(dbUrl);
		await db.update(foods).set({ calcium: null });
		await logDay(supplement.id);

		const saved = await save(supplement.id, [{ foodId }]);
		expect(saved.ingredients[0]).toMatchObject({ foodId, food: { calcium: 400 } });
	});
});
