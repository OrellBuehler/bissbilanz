import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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
import {
	customMealTypes,
	foodEntries,
	foods,
	plannedMeals,
	recipeIngredients,
	recipes,
	shoppingItems,
	shoppingPrefs,
	users
} from '$lib/server/schema';

const DB_NAME = 'test_meal_plan';
const DAY = '2026-12-29';
let dbUrl: string;
let db: ReturnType<typeof getTestDB>;
let userId: string;
let foodId: string;
let recipeId: string;

beforeAll(async () => {
	dbUrl = await createTestDatabase(DB_NAME);
	await runTestMigrations(dbUrl);
	db = getTestDB(dbUrl);
	vi.doMock('$lib/server/db', () => ({ getDB: () => db }));
	const [user] = await db.insert(users).values({ infomaniakSub: 'planner' }).returning();
	userId = user.id;
	const [food] = await db
		.insert(foods)
		.values({
			userId,
			name: 'Tofu',
			brand: 'Bio',
			servingSize: 100,
			servingUnit: 'g',
			calories: 120,
			protein: 12,
			carbs: 2,
			fat: 7,
			fiber: 1,
			rating: 4
		})
		.returning();
	foodId = food.id;
	const [recipe] = await db
		.insert(recipes)
		.values({ userId, name: 'Rotes Curry', totalServings: 4 })
		.returning();
	recipeId = recipe.id;
	await db
		.insert(recipeIngredients)
		.values({ recipeId, foodId, quantity: 400, servingUnit: 'g', sortOrder: 0 });
});

beforeEach(async () => {
	await db.delete(foodEntries);
	await db.delete(plannedMeals);
	await db.delete(shoppingItems);
	await db.delete(shoppingPrefs);
});

afterAll(async () => {
	await closeTestDB(dbUrl);
	await dropTestDatabase(DB_NAME);
});

const plan = async (payload: object, editedAt?: Date) => {
	const { upsertPlannedMeal } = await import('$lib/server/meal-plan');
	const result = await upsertPlannedMeal(
		userId,
		{ date: DAY, mealType: 'Dinner', ...payload },
		editedAt
	);
	if (!result.success) throw result.error;
	return result.data;
};

describe('meal plan (integration)', () => {
	it('resolves name and nutrition per serving of a food, a recipe and an estimate', async () => {
		const { listPlannedMeals } = await import('$lib/server/meal-plan');
		await plan({ foodId, servings: 2 });
		await plan({ recipeId, people: 2, cookedServings: 4 });
		await plan({ quickName: 'Fondue', quickCalories: 900, quickProtein: 45 });
		await plan({ quickName: 'Resten', date: '2026-12-31' });

		const meals = await listPlannedMeals(userId, DAY, '2026-12-31');
		expect(meals).toHaveLength(4);
		expect(meals[0]).toMatchObject({
			name: 'Tofu',
			brand: 'Bio',
			calories: 120,
			servingSize: 100,
			servingUnit: 'g',
			recipeServings: null,
			rating: 4,
			logged: false
		});
		expect(meals[1]).toMatchObject({
			name: 'Rotes Curry',
			brand: null,
			calories: 120,
			protein: 12,
			recipeServings: 4,
			people: 2,
			cookedServings: 4
		});
		expect(meals[2]).toMatchObject({ name: 'Fondue', calories: 900, protein: 45, carbs: null });
		expect(meals[3]).toMatchObject({ name: 'Resten', calories: null });
		expect(await listPlannedMeals(userId, '2026-12-30', '2026-12-30')).toEqual([]);
	});

	it('keeps the order of meals planned at once', async () => {
		const { listPlannedMeals, planMeals } = await import('$lib/server/meal-plan');
		const names = ['Suppe', 'Salat', 'Fondue', 'Brot', 'Birne', 'Kuchen'];
		vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T08:00:00Z') });
		const planned = await planMeals(
			userId,
			names.map((quickName) => ({ date: DAY, mealType: 'Dinner', quickName }))
		).finally(() => vi.useRealTimers());
		if (!planned.success) throw planned.error;
		expect(planned.data.map((meal) => meal.name)).toEqual(names);
		const listed = await listPlannedMeals(userId, DAY, DAY);
		expect(listed.map((meal) => meal.name)).toEqual(names);
	});

	it('upserts by the client id, keeps the newer edit and drops unknown leftovers', async () => {
		const id = '7a000000-0000-4000-8000-000000000001';
		const cook = await plan({ recipeId, cookedServings: 4 });
		const older = new Date('2026-12-20T10:00:00Z');
		const newer = new Date('2026-12-20T11:00:00Z');
		expect(await plan({ id, recipeId, leftoverOfId: cook!.id }, older)).toMatchObject({
			id,
			leftoverOfId: cook!.id
		});
		expect(await plan({ id, foodId, servings: 3 }, newer)).toMatchObject({
			recipeId: null,
			foodId,
			servings: 3,
			leftoverOfId: null
		});
		expect(await plan({ id, foodId, servings: 9 }, older)).toBeNull();
		expect(
			await plan({ quickName: 'Resten', leftoverOfId: '7a000000-0000-4000-8000-0000000000ff' })
		).toMatchObject({ leftoverOfId: null });

		await plan({ id, quickName: 'Pizza', quickCalories: 900, quickProtein: 30 });
		expect(await plan({ id, quickName: 'Salat' })).toMatchObject({
			foodId: null,
			name: 'Salat',
			calories: null,
			protein: null
		});
	});

	it('swaps the source, keeps it on null, and refuses what the user does not have', async () => {
		const { updatePlannedMeal, upsertPlannedMeal } = await import('$lib/server/meal-plan');
		const meal = await plan({ quickName: 'Fondue', quickCalories: 900 });
		const update = (payload: object) => updatePlannedMeal(userId, meal!.id, payload);

		const swapped = await update({ recipeId, people: 3 });
		expect(swapped.success && swapped.data).toMatchObject({
			recipeId,
			quickName: null,
			quickCalories: null,
			people: 3
		});
		const kept = await update({ recipeId: null, foodId: null, quickName: null });
		expect(kept.success && kept.data).toMatchObject({ recipeId, name: 'Rotes Curry' });
		const named = await update({ quickName: 'Auswärts', quickCalories: 700 });
		expect(named.success && named.data).toMatchObject({ recipeId: null, calories: 700 });
		const renamed = await update({ quickName: 'Pizzeria' });
		expect(renamed.success && renamed.data).toMatchObject({ name: 'Pizzeria', calories: 700 });

		const own = await update({ leftoverOfId: meal!.id });
		expect(own.success && own.data).toMatchObject({ leftoverOfId: null });

		expect((await update({ mealType: 'Elevenses' })).success).toBe(false);
		expect((await update({ foodId: '7a000000-0000-4000-8000-0000000000ff' })).success).toBe(false);
		expect(
			(await upsertPlannedMeal(userId, { date: DAY, mealType: 'Dinner', foodId, recipeId })).success
		).toBe(false);
	});

	it('logs a planned meal once and opens it again when the entry goes', async () => {
		const { createEntry, deleteEntry, listEntriesByDate, copyEntries } =
			await import('$lib/server/entries');
		const { getPlannedMeal } = await import('$lib/server/meal-plan');
		const meal = await plan({ foodId });
		const body = {
			foodId,
			mealType: 'Dinner',
			servings: 1,
			date: DAY,
			plannedMealId: meal!.id
		};
		const first = await createEntry(userId, body);
		const again = await createEntry(userId, { ...body, servings: 5 });
		if (!first.success || !again.success) throw new Error('not logged');
		expect(again.data.id).toBe(first.data.id);
		expect(again.data.servings).toBe(1);
		expect((await getPlannedMeal(userId, meal!.id))?.logged).toBe(true);
		expect((await listEntriesByDate(userId, DAY)).items[0].plannedMealId).toBe(meal!.id);

		const [copy] = await copyEntries(userId, DAY, '2026-12-30');
		expect(copy.plannedMealId).toBeNull();

		await deleteEntry(userId, first.data.id);
		expect((await getPlannedMeal(userId, meal!.id))?.logged).toBe(false);

		const unknown = await createEntry(userId, {
			...body,
			plannedMealId: '7a000000-0000-4000-8000-0000000000ff'
		});
		expect(unknown.success && unknown.data.plannedMealId).toBeNull();
	});

	it('keeps the entry when the plan goes, and leftovers when the cooked meal goes', async () => {
		const { createEntry } = await import('$lib/server/entries');
		const { deletePlannedMeal, getPlannedMeal } = await import('$lib/server/meal-plan');
		const cook = await plan({ recipeId, cookedServings: 4 });
		const rest = await plan({ recipeId, leftoverOfId: cook!.id, date: '2026-12-30' });
		const entry = await createEntry(userId, {
			recipeId,
			mealType: 'Dinner',
			servings: 1,
			date: DAY,
			plannedMealId: cook!.id
		});
		if (!entry.success) throw entry.error;
		expect(await deletePlannedMeal(userId, cook!.id)).toBe(true);
		expect(await deletePlannedMeal(userId, cook!.id)).toBe(false);
		const [row] = await db.select().from(foodEntries).where(eq(foodEntries.id, entry.data.id));
		expect(row.plannedMealId).toBeNull();
		expect((await getPlannedMeal(userId, rest!.id))?.leftoverOfId).toBeNull();
	});

	it('follows a merged food and a renamed meal type', async () => {
		const { mergeFoods } = await import('$lib/server/food-merge');
		const { renameMealType } = await import('$lib/server/meal-types');
		const { getPlannedMeal } = await import('$lib/server/meal-plan');
		const macros = { calories: 60, protein: 6, carbs: 1, fat: 3.5, fiber: 0.5 };
		const [half] = await db
			.insert(foods)
			.values({ userId, name: 'Tofu halb', servingSize: 50, servingUnit: 'g', ...macros })
			.returning();
		const [type] = await db
			.insert(customMealTypes)
			.values({ userId, name: 'Znüni', sortOrder: 5 })
			.returning();
		const meal = await plan({
			foodId: half.id,
			mealType: 'Znüni',
			servings: 4,
			cookedServings: 6
		});
		const merged = await mergeFoods(userId, { keeperId: foodId, sourceIds: [half.id] });
		expect(merged.success).toBe(true);
		await renameMealType(userId, type.id, { name: 'Zvieri' });
		expect(await getPlannedMeal(userId, meal!.id)).toMatchObject({
			foodId,
			servings: 2,
			cookedServings: 3,
			mealType: 'Zvieri'
		});
	});
});

describe('shopping list (integration)', () => {
	it('upserts, ticks, deletes and remembers', async () => {
		const {
			deleteShoppingItem,
			getShoppingList,
			setShoppingPref,
			updateShoppingItem,
			upsertShoppingItem
		} = await import('$lib/server/shopping');
		const id = '7b000000-0000-4000-8000-000000000001';
		const older = new Date('2026-12-20T10:00:00Z');
		const newer = new Date('2026-12-20T11:00:00Z');
		const item = {
			id,
			name: 'Tofu',
			key: 'tofu',
			amount: 400,
			unit: 'g',
			category: 'chilled',
			fromPlan: true,
			uses: [{ date: DAY, mealType: 'Dinner', name: 'Rotes Curry', amount: 400, count: null }]
		};
		const created = await upsertShoppingItem(userId, item, older);
		expect(created.success && created.data).toMatchObject({ ...item, count: null, checked: false });
		const ticked = await updateShoppingItem(userId, id, { checked: true }, newer);
		expect(ticked.success && ticked.data).toMatchObject({ amount: 400, checked: true });
		const stale = await upsertShoppingItem(userId, { ...item, amount: 1 }, older);
		expect(stale.success && stale.data).toBeUndefined();

		await setShoppingPref(userId, { key: 'name:tofu', pantry: true });
		await setShoppingPref(userId, { key: 'name:tofu', category: 'order:hofladen' });
		await setShoppingPref(userId, { key: 'name:tofu', category: 'pantry' }, older);
		expect(await getShoppingList(userId)).toMatchObject({
			items: [{ id, checked: true }],
			prefs: [{ key: 'name:tofu', name: null, category: 'order:hofladen', pantry: true }]
		});
		expect((await setShoppingPref(userId, { key: 'tofu', pantry: true })).success).toBe(false);

		expect(await deleteShoppingItem(userId, id)).toBe(true);
		expect(await deleteShoppingItem(userId, id)).toBe(false);
	});

	it('keeps the order of items added at once', async () => {
		const { getShoppingList } = await import('$lib/server/shopping');
		const { addShoppingItems } = await import('$lib/server/shopping-list');
		const names = ['Zitronen', 'Brot', 'Eier', 'Mehl', 'Apfel', 'Salz'];
		const added = await addShoppingItems(userId, names);
		if (!added.success) throw added.error;
		const { items } = await getShoppingList(userId);
		expect(items.map((item) => item.name)).toEqual(names);
	});

	it('is part of the export', async () => {
		const { upsertShoppingItem } = await import('$lib/server/shopping');
		const { buildAccountExport } = await import('$lib/server/export');
		await plan({ recipeId, people: 2, cookedServings: 4 });
		await upsertShoppingItem(userId, { name: 'Öl', key: 'öl', category: 'pantry' });
		const files = await unzipStream(await buildAccountExport(userId));
		const json = JSON.parse(strFromU8(files['bissbilanz.json']));
		expect(json.plannedMeals[0]).toMatchObject({ recipeId, name: 'Rotes Curry', people: 2 });
		expect(json.shoppingItems[0]).toMatchObject({ name: 'Öl', category: 'pantry' });
		expect(json.shoppingPrefs).toEqual([]);
		expect(strFromU8(files['csv/meal-plan.csv'])).toContain('2026-12-29,Dinner,Rotes Curry,1,2,4');
		expect(strFromU8(files['csv/shopping-list.csv'])).toContain('Öl,,,,pantry,false');
	});
});
