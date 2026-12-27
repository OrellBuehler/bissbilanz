import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { strFromU8 } from 'fflate';
import {
	closeTestDB,
	createTestDatabase,
	dropTestDatabase,
	getTestDB,
	runTestMigrations,
	unzipStream
} from './helpers';
import { foodEntries, foods, recipes, users } from '$lib/server/schema';

const DB_NAME = 'test_ratings';
let dbUrl: string;
let userId: string;

beforeAll(async () => {
	dbUrl = await createTestDatabase(DB_NAME);
	await runTestMigrations(dbUrl);
	const db = getTestDB(dbUrl);
	vi.doMock('$lib/server/db', () => ({ getDB: () => db }));
	const [user] = await db.insert(users).values({ infomaniakSub: 'ratings' }).returning();
	userId = user.id;
});

afterAll(async () => {
	await closeTestDB(dbUrl);
	await dropTestDatabase(DB_NAME);
});

const meal = {
	name: 'Thai Curry',
	brand: 'Every',
	servingSize: 400,
	servingUnit: 'g',
	calories: 520,
	protein: 24,
	carbs: 60,
	fat: 18,
	fiber: 9
};

describe('ratings (integration)', () => {
	it('stores, keeps, clears and lists the rating of a food and a recipe', async () => {
		const db = getTestDB(dbUrl);
		const { createFood, listFoods, listRecentFoods, updateFood } =
			await import('$lib/server/foods');
		const { createRecipe, getRecipe, listRecipes, updateRecipe } =
			await import('$lib/server/recipes');
		const { listFavoriteRecipes } = await import('$lib/server/favorites');

		const created = await createFood(userId, { ...meal, rating: 5, ratingNote: 'Scharf, gut' });
		if (!created.success) throw created.error;
		const food = created.data;
		expect(food).toMatchObject({ rating: 5, ratingNote: 'Scharf, gut' });

		const renamed = await updateFood(userId, food.id, { name: 'Rotes Curry' });
		expect(renamed.success && renamed.data).toMatchObject({ rating: 5, ratingNote: 'Scharf, gut' });

		await updateFood(userId, food.id, { rating: null });
		expect((await listFoods(userId)).items[0]).toMatchObject({
			rating: null,
			ratingNote: 'Scharf, gut'
		});
		await updateFood(userId, food.id, { rating: 4 });
		await db.insert(foodEntries).values({
			userId,
			foodId: food.id,
			date: '2026-12-25',
			mealType: 'Dinner',
			servings: 1
		});
		expect((await listRecentFoods(userId))[0]).toMatchObject({ rating: 4 });

		const recipe = await createRecipe(userId, {
			name: 'Curry mit Reis',
			totalServings: 2,
			isFavorite: true,
			ingredients: [{ foodId: food.id, quantity: 400, servingUnit: 'g' }]
		});
		if (!recipe.success) throw recipe.error;
		expect(recipe.data).toMatchObject({ rating: null, ratingNote: null });
		await updateRecipe(userId, recipe.data.id, { rating: 2, ratingNote: 'Zu trocken' });
		const rated = { rating: 2, ratingNote: 'Zu trocken' };
		expect(await getRecipe(userId, recipe.data.id)).toMatchObject(rated);
		expect((await listRecipes(userId)).items[0]).toMatchObject(rated);
		expect((await listFavoriteRecipes(userId))[0]).toMatchObject(rated);
	});

	it('refuses a rating outside 1 to 5 in the database', async () => {
		const db = getTestDB(dbUrl);
		await expect(
			db.update(foods).set({ rating: 6 }).where(eq(foods.userId, userId))
		).rejects.toThrow();
	});

	it('moves ratings with an account export and import', async () => {
		const db = getTestDB(dbUrl);
		const { buildAccountExport } = await import('$lib/server/export');
		const { parseImportFile, runImport } = await import('$lib/server/import');
		const files = await unzipStream(await buildAccountExport(userId));
		expect(strFromU8(files['csv/foods.csv'])).toContain(',4,"Scharf, gut",');
		expect(strFromU8(files['csv/recipes.csv'])).toContain(',2,Zu trocken,');

		const parsed = await parseImportFile(
			new File([files['bissbilanz.json']], 'bissbilanz.json'),
			'UTC'
		);
		await db.delete(users).where(eq(users.id, userId));
		const [other] = await db.insert(users).values({ infomaniakSub: 'ratings-new' }).returning();
		await runImport(other.id, parsed, 'commit');

		expect(await db.select().from(foods).where(eq(foods.userId, other.id))).toMatchObject([
			{ rating: 4, ratingNote: 'Scharf, gut' }
		]);
		expect(await db.select().from(recipes).where(eq(recipes.userId, other.id))).toMatchObject([
			{ rating: 2, ratingNote: 'Zu trocken' }
		]);
	});
});
