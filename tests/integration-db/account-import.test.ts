import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import {
	closeTestDB,
	createTestDatabase,
	dropTestDatabase,
	getTestDB,
	runTestMigrations,
	unzipStream
} from './helpers';
import {
	dayProperties,
	foodEntries,
	foods,
	recipeIngredients,
	supplementIngredients,
	users
} from '$lib/server/schema';

const DB_NAME = 'test_account_import';
let dbUrl: string;
let userId: string;

const BARCODE = '7610000000001';
const id = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const macros = { calories: 100, protein: 1, carbs: 1, fat: 1, fiber: 1 };

beforeAll(async () => {
	dbUrl = await createTestDatabase(DB_NAME);
	await runTestMigrations(dbUrl);
	const db = getTestDB(dbUrl);
	vi.doMock('$lib/server/db', async () => ({
		...(await import('$lib/server/schema')),
		getDB: () => db
	}));
});

afterAll(async () => {
	await closeTestDB(dbUrl);
	await dropTestDatabase(DB_NAME);
});

beforeEach(async () => {
	const db = getTestDB(dbUrl);
	await db.delete(supplementIngredients);
	await db.delete(users);
	const [user] = await db.insert(users).values({ infomaniakSub: 'account-import' }).returning();
	userId = user.id;
});

const importFile = async (bytes: Uint8Array<ArrayBuffer> | string, mode = 'commit' as const) => {
	const { parseImportFile, runImport } = await import('$lib/server/import');
	const parsed = await parseImportFile(new File([bytes], 'bissbilanz.json'), 'UTC');
	expect(parsed.issues).toEqual([]);
	return runImport(userId, parsed, mode);
};

const importData = (data: Record<string, unknown>) => importFile(JSON.stringify(data));

describe('a food matched by barcode', () => {
	const archive = (serving: { servingSize: number; servingUnit: string }) => ({
		foods: [{ id: id(1), name: 'Bar', barcode: BARCODE, ...serving, ...macros }],
		recipes: [{ id: id(2), name: 'Bar cake', totalServings: 2 }],
		recipeIngredients: [{ recipeId: id(2), foodId: id(1), quantity: 100, servingUnit: 'g' }],
		supplements: [{ id: id(3), name: 'Bar pill', scheduleType: 'daily' }],
		supplementIngredients: [{ supplementId: id(3), foodId: id(1), servings: 1 }],
		entries: [
			{ id: id(4), date: '2026-03-01', mealType: 'Lunch', servings: 1.5, foodId: id(1) },
			{ id: id(5), date: '2026-03-02', mealType: 'Lunch', servings: 1, recipeId: id(2) }
		]
	});

	const existingFood = async (servingSize: number) => {
		const [food] = await getTestDB(dbUrl)
			.insert(foods)
			.values({
				userId,
				name: 'My bar',
				barcode: BARCODE,
				servingSize,
				servingUnit: 'g',
				...macros
			})
			.returning();
		return food.id;
	};

	it('keeps the diary entries, recipes and supplements that use it', async () => {
		const db = getTestDB(dbUrl);
		const existing = await existingFood(100);
		const summary = await importData(archive({ servingSize: 100, servingUnit: 'g' }));

		expect(summary.issues.map((issue) => issue.message)).toEqual([
			`Food "Bar" reuses the existing food with barcode ${BARCODE}`
		]);
		expect(await db.select({ id: foods.id }).from(foods)).toEqual([{ id: existing }]);
		expect(await db.select().from(foodEntries).orderBy(asc(foodEntries.date))).toMatchObject([
			{ id: id(4), foodId: existing, servings: 1.5 },
			{ id: id(5), recipeId: id(2), servings: 1 }
		]);
		expect(await db.select().from(recipeIngredients)).toMatchObject([
			{ recipeId: id(2), foodId: existing, quantity: 100, servingUnit: 'g' }
		]);
		expect(await db.select().from(supplementIngredients)).toMatchObject([
			{ supplementId: id(3), foodId: existing, servings: 1 }
		]);
	});

	it('keeps the amounts when the existing food has another serving size', async () => {
		const db = getTestDB(dbUrl);
		const existing = await existingFood(50);
		await importData(archive({ servingSize: 0.1, servingUnit: 'kg' }));

		const [entry] = await db
			.select()
			.from(foodEntries)
			.where(eq(foodEntries.id, id(4)));
		expect(entry).toMatchObject({ foodId: existing, servings: 3 });
		expect(await db.select().from(recipeIngredients)).toMatchObject([
			{ foodId: existing, quantity: 100, servingUnit: 'g' }
		]);
		expect(await db.select().from(supplementIngredients)).toMatchObject([
			{ foodId: existing, servings: 2 }
		]);
	});

	it('keeps the amounts across volume and mass', async () => {
		const db = getTestDB(dbUrl);
		const existing = await existingFood(250);
		const file = archive({ servingSize: 0.1, servingUnit: 'l' });
		await importData({
			...file,
			recipeIngredients: [{ recipeId: id(2), foodId: id(1), quantity: 0.5, servingUnit: 'l' }]
		});

		const [entry] = await db
			.select()
			.from(foodEntries)
			.where(eq(foodEntries.id, id(4)));
		expect(entry).toMatchObject({ foodId: existing });
		expect(entry.servings).toBeCloseTo(0.6, 5);
		expect(await db.select().from(recipeIngredients)).toMatchObject([
			{ foodId: existing, quantity: 500, servingUnit: 'g' }
		]);
	});

	it('keeps the amounts when two foods of the file share the barcode', async () => {
		const db = getTestDB(dbUrl);
		await importData({
			foods: [
				{ id: id(1), name: 'A', barcode: BARCODE, servingSize: 100, servingUnit: 'g', ...macros },
				{ id: id(2), name: 'B', barcode: BARCODE, servingSize: 50, servingUnit: 'g', ...macros }
			],
			entries: [{ id: id(4), date: '2026-03-01', mealType: 'Lunch', servings: 1, foodId: id(2) }]
		});
		expect(await db.select().from(foodEntries)).toMatchObject([{ foodId: id(1), servings: 0.5 }]);
	});
});

describe('foods as the app stores them', () => {
	it('imports the longest barcode and ingredient list the app accepts', async () => {
		const barcode = '7'.repeat(64);
		const ingredientsText = 'a'.repeat(10000);
		await importData({
			foods: [
				{
					id: id(1),
					name: 'Long',
					barcode,
					ingredientsText,
					servingSize: 100,
					servingUnit: 'g',
					...macros
				}
			]
		});
		expect(await getTestDB(dbUrl).select().from(foods)).toMatchObject([
			{ barcode, ingredientsText }
		]);
	});

	it('imports foods whose barcode is empty or has spaces around it', async () => {
		const db = getTestDB(dbUrl);
		const serving = { servingSize: 100, servingUnit: 'g' as const, ...macros };
		await db.insert(foods).values([
			{ userId, name: 'Empty', barcode: '', ...serving },
			{ userId, name: 'Spaces', barcode: ` ${BARCODE}`, ...serving }
		]);
		await importData({
			foods: [
				{ id: id(1), name: 'Empty 2', barcode: '', ...serving },
				{ id: id(2), name: 'Spaces 2', barcode: ` ${BARCODE}`, ...serving }
			],
			entries: [
				{ id: id(4), date: '2026-03-01', mealType: 'Lunch', servings: 1, foodId: id(1) },
				{ id: id(5), date: '2026-03-02', mealType: 'Lunch', servings: 1, foodId: id(2) }
			]
		});
		expect(await db.select().from(foodEntries).orderBy(asc(foodEntries.date))).toMatchObject([
			{ foodId: id(1) },
			{ foodId: id(2) }
		]);
	});
});

describe('day properties', () => {
	const days = [
		{ date: '2026-03-01', isFastingDay: true },
		{ date: '2026-03-02', waterMl: 1500 },
		{
			date: '2026-03-03',
			activityCalories: 420,
			activityCaloriesSource: 'apple_health',
			activityNote: 'Long run'
		},
		{ date: '2026-03-04', notes: 'Slept badly', waterMl: 0, activityCalories: 90 }
	];

	const stored = () =>
		getTestDB(dbUrl)
			.select({
				date: dayProperties.date,
				isFastingDay: dayProperties.isFastingDay,
				notes: dayProperties.notes,
				waterMl: dayProperties.waterMl,
				activityCalories: dayProperties.activityCalories,
				activityCaloriesSource: dayProperties.activityCaloriesSource,
				activityNote: dayProperties.activityNote
			})
			.from(dayProperties)
			.where(eq(dayProperties.userId, userId))
			.orderBy(asc(dayProperties.date));

	const daySection = (summary: { sections: { name: string }[] }) =>
		summary.sections.find((section) => section.name === 'dayProperties');

	const exported = async () => {
		const { buildAccountExport } = await import('$lib/server/export');
		const files = await unzipStream(await buildAccountExport(userId));
		return files['bissbilanz.json'] as Uint8Array<ArrayBuffer>;
	};

	it('come back whole from an export', async () => {
		const db = getTestDB(dbUrl);
		await db.insert(dayProperties).values(days.map((day) => ({ userId, ...day })));
		const before = await stored();
		const file = await exported();
		await db.delete(dayProperties);

		expect(daySection(await importFile(file))).toMatchObject({ toImport: 4, skipped: 0 });
		expect(await stored()).toEqual(before);
		expect(daySection(await importFile(file))).toMatchObject({ toImport: 0, skipped: 4 });
	});

	it('fill the empty rows an earlier import left and keep every other day', async () => {
		const db = getTestDB(dbUrl);
		await db.insert(dayProperties).values([
			{ userId, date: '2026-03-02' },
			{ userId, date: '2026-03-04', waterMl: 700 }
		]);
		const summary = await importData({
			dayProperties: [
				{ date: '2026-03-02', isFastingDay: false, waterMl: 1500 },
				{ date: '2026-03-04', isFastingDay: false, waterMl: 0 },
				{ date: '2026-03-05', isFastingDay: false }
			]
		});
		expect(daySection(summary)).toMatchObject({ toImport: 1, skipped: 2 });
		expect(await stored()).toMatchObject([
			{ date: '2026-03-02', waterMl: 1500 },
			{ date: '2026-03-04', waterMl: 700 }
		]);
	});
});
