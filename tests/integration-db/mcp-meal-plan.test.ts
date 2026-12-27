import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	closeTestDB,
	createTestDatabase,
	dropTestDatabase,
	getTestDB,
	runTestMigrations
} from './helpers';
import {
	foodEntries,
	foodLabels,
	foods,
	plannedMeals,
	recipeIngredients,
	recipes,
	shoppingItems,
	shoppingPrefs,
	users
} from '$lib/server/schema';

const DB_NAME = 'test_mcp_meal_plan';
const MONDAY = '2026-12-28';
const TUESDAY = '2026-12-29';
const NEXT_MONDAY = '2027-01-04';
let dbUrl: string;
let db: ReturnType<typeof getTestDB>;
let userId: string;
let carrotId: string;
let recipeId: string;

beforeAll(async () => {
	dbUrl = await createTestDatabase(DB_NAME);
	await runTestMigrations(dbUrl);
	db = getTestDB(dbUrl);
	vi.doMock('$lib/server/db', async () => ({
		...(await import('$lib/server/schema')),
		getDB: () => db
	}));
	const [user] = await db.insert(users).values({ infomaniakSub: 'shopper' }).returning();
	userId = user.id;
	const [carrot] = await db
		.insert(foods)
		.values({
			userId,
			name: 'Pfälzer',
			servingSize: 100,
			servingUnit: 'g',
			calories: 40,
			protein: 1,
			carbs: 8,
			fat: 0,
			fiber: 3
		})
		.returning();
	carrotId = carrot.id;
	await db.insert(foodLabels).values({ userId, foodId: carrotId, label: 'carrot', source: 'llm' });
	const [recipe] = await db
		.insert(recipes)
		.values({ userId, name: 'Rotes Curry', totalServings: 4 })
		.returning();
	recipeId = recipe.id;
	await db
		.insert(recipeIngredients)
		.values({ recipeId, foodId: carrotId, quantity: 400, servingUnit: 'g', sortOrder: 0 });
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

const handlers = () => import('$lib/server/mcp/handlers');

const planCurry = async (date: string, extra: Record<string, unknown> = {}) => {
	const { handlePlanMeals } = await handlers();
	const result: any = await handlePlanMeals(userId, {
		meals: [{ date, mealType: 'dinner', recipeId, ...extra }]
	});
	return result.meals[0];
};

const create = async () => {
	const { handleCreateShoppingList } = await handlers();
	return (await handleCreateShoppingList(userId, { from: MONDAY, to: '2027-01-03' })) as any;
};

const rows = (list: any) => list.departments.flatMap((group: any) => group.items);

describe('plan_meals (integration)', () => {
	it('plans nothing when one meal of the call is wrong', async () => {
		const { handlePlanMeals } = await handlers();
		const good = { date: MONDAY, mealType: 'Dinner', recipeId };
		for (const bad of [
			{ ...good, recipeId: crypto.randomUUID() },
			{ ...good, mealType: 'Brunch' },
			{ ...good, foodId: carrotId },
			{ ...good, leftoverOfId: crypto.randomUUID() }
		]) {
			const result: any = await handlePlanMeals(userId, { meals: [good, bad] });
			expect(result.error).toBeDefined();
			expect(await db.select().from(plannedMeals)).toEqual([]);
		}
	});
});

describe('swapping a dish (integration)', () => {
	const rowOf = async (id: string) =>
		(await db.select().from(plannedMeals)).find((row) => row.id === id);
	const cooked = async () => {
		const cook = await planCurry(MONDAY, { cookedServings: 4 });
		const rest = await planCurry(TUESDAY, { leftoverOfId: cook.id });
		return { cook, rest };
	};

	it('keeps the links when the same dish is sent again', async () => {
		const { handleUpdatePlannedMeal } = await handlers();
		const { cook, rest } = await cooked();

		await handleUpdatePlannedMeal(userId, { id: cook.id, recipeId, servings: 2 });
		await handleUpdatePlannedMeal(userId, { id: rest.id, recipeId });

		expect(await rowOf(cook.id)).toMatchObject({ cookedServings: 4, servings: 2 });
		expect(await rowOf(rest.id)).toMatchObject({ leftoverOfId: cook.id });
	});

	it('clears them for another dish, through PATCH and upsert', async () => {
		const { upsertPlannedMeal } = await import('$lib/server/meal-plan');
		const { handleUpdatePlannedMeal } = await handlers();
		for (const swap of [
			(id: string) => handleUpdatePlannedMeal(userId, { id, foodId: carrotId }),
			(id: string) =>
				upsertPlannedMeal(userId, { id, date: MONDAY, mealType: 'Dinner', foodId: carrotId })
		]) {
			const { cook, rest } = await cooked();
			await swap(cook.id);
			expect(await rowOf(cook.id)).toMatchObject({ foodId: carrotId, cookedServings: null });
			expect(await rowOf(rest.id)).toMatchObject({ leftoverOfId: null });
		}
	});

	it('unlinks a swapped leftover and keeps a renamed keyword meal linked', async () => {
		const { handleUpdatePlannedMeal, handlePlanMeals } = await handlers();
		const { rest } = await cooked();
		await handleUpdatePlannedMeal(userId, { id: rest.id, quickName: 'Pizza' });
		expect(await rowOf(rest.id)).toMatchObject({ leftoverOfId: null, recipeId: null });

		const out: any = await handlePlanMeals(userId, {
			meals: [{ date: MONDAY, mealType: 'Lunch', quickName: 'Suppe', cookedServings: 2 }]
		});
		const cookId = out.meals[0].id;
		const eat: any = await handlePlanMeals(userId, {
			meals: [{ date: TUESDAY, mealType: 'Lunch', quickName: 'Suppe', leftoverOfId: cookId }]
		});
		await handleUpdatePlannedMeal(userId, { id: cookId, quickName: 'Suppe vom Vortag' });
		expect(await rowOf(eat.meals[0].id)).toMatchObject({ leftoverOfId: cookId });
		await handleUpdatePlannedMeal(userId, {
			id: cookId,
			cookedServings: null,
			leftoverOfId: null
		});
		expect(await rowOf(cookId)).toMatchObject({ cookedServings: null });
	});

	it('points a leftover of a leftover at the cook and ignores another dish', async () => {
		const { cook, rest } = await cooked();

		const third = await planCurry(TUESDAY, { leftoverOfId: rest.id });
		const { handlePlanMeals } = await handlers();
		const other: any = await handlePlanMeals(userId, {
			meals: [{ date: TUESDAY, mealType: 'Lunch', foodId: carrotId, leftoverOfId: cook.id }]
		});

		expect(third.leftoverOfId).toBe(cook.id);
		expect(other.meals[0].leftoverOfId).toBeNull();
	});
});

describe('create_shopping_list (integration)', () => {
	it('cooks for the people and the leftovers, also those eaten after the period', async () => {
		const cook = await planCurry(MONDAY, { people: 2, cookedServings: 2 });
		await planCurry(NEXT_MONDAY, { servings: 2, people: 2, leftoverOfId: cook.id });

		const list = await create();

		expect(list).toMatchObject({ created: 1, updated: 0, removed: 0, open: 1 });
		expect(list.departments).toEqual([
			{
				category: 'produce',
				items: [expect.objectContaining({ amount: 600, unit: 'g', usedFor: ['Rotes Curry'] })]
			}
		]);
		expect(await create()).toMatchObject({ created: 0, updated: 0, removed: 0 });
	});

	it('keeps own and ticked items and does not ask for bought ones again', async () => {
		const { handleAddShoppingItems, handleUpdateShoppingItem } = await handlers();
		await planCurry(MONDAY);
		await handleAddShoppingItems(userId, { items: ['2 Zitronen'] });
		const bought = rows(await create()).find((item: any) => item.amount === 100);
		await handleUpdateShoppingItem(userId, { id: bought.id, checked: true });
		await planCurry(TUESDAY);

		const list = await create();

		expect(list).toMatchObject({ ticked: 1, open: 2 });
		expect(rows(list).map((item: any) => [item.amount, item.count, item.checked])).toEqual(
			expect.arrayContaining([
				[100, null, true],
				[100, null, false],
				[null, 2, false]
			])
		);
	});

	it('removes what is not planned any more and remembers an edit of an item', async () => {
		const { handleUpdateShoppingItem, handleDeletePlannedMeal } = await handlers();
		const planned = await planCurry(MONDAY);
		const [first] = rows(await create());
		await handleUpdateShoppingItem(userId, {
			id: first.id,
			name: 'Rüebli',
			category: 'pantry'
		});

		expect(await create()).toMatchObject({ created: 0, removed: 0 });
		expect(await db.select().from(shoppingItems)).toMatchObject([
			{ name: 'Rüebli', category: 'pantry' }
		]);

		await handleDeletePlannedMeal(userId, { id: planned.id });
		expect(await create()).toMatchObject({ removed: 1, open: 0 });
	});
});

describe('log_food with a planned meal (integration)', () => {
	it('logs it once', async () => {
		const { handleLogFood, handleGetMealPlan } = await handlers();
		const planned = await planCurry(MONDAY);
		const payload = {
			plannedMealId: planned.id,
			recipeId,
			mealType: 'Dinner',
			servings: 1,
			date: MONDAY
		};

		const first: any = await handleLogFood(userId, payload);
		const second: any = await handleLogFood(userId, payload);

		expect(second).toMatchObject({ entryId: first.entryId, date: MONDAY, servings: 1 });
		expect(second.error).toContain('already logged');
		const plan: any = await handleGetMealPlan(userId, { from: MONDAY });
		expect(plan.meals).toMatchObject([{ id: planned.id, logged: true }]);
	});
});
