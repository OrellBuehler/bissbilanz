import postgres from 'postgres';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import {
	foods,
	foodEntries,
	identities,
	oauthClients,
	recipes,
	recipeIngredients,
	sessions,
	trainingSessions,
	userGoals,
	userPreferences,
	users,
	weightEntries
} from '../../../src/lib/server/schema';

export const TEST_USER_ID = '00000000-0000-0000-0000-000000000001';
export const FIXED_DATE = '2026-03-15';
export const FIXED_NOW = new Date('2026-03-15T10:00:00Z');

const OWNED_TABLES = [
	'ai_tasks',
	'custom_meal_types',
	'day_properties',
	'fasting_sessions',
	'favorite_meal_timeframes',
	'food_entries',
	'food_labels',
	'foods',
	'idempotency_keys',
	'planned_meals',
	'push_subscriptions',
	'recipe_labels',
	'recipes',
	'reminders',
	'shopping_items',
	'shopping_prefs',
	'sleep_entries',
	'supplements',
	'training_exercises',
	'training_goals',
	'training_measurements',
	'training_plans',
	'training_sessions',
	'uploads',
	'user_goals',
	'user_preferences',
	'weight_entries',
	'widget_installations'
];

const FOOD_OATS = '00000000-0000-4000-8000-000000000101';
const FOOD_YOGURT = '00000000-0000-4000-8000-000000000102';
const FOOD_CHICKEN = '00000000-0000-4000-8000-000000000103';
const FOOD_APPLE = '00000000-0000-4000-8000-000000000104';
const FOOD_RICE = '00000000-0000-4000-8000-000000000105';
const RECIPE_BOWL = '00000000-0000-4000-8000-000000000201';

const food = (
	id: string,
	name: string,
	calories: number,
	protein: number,
	carbs: number,
	fat: number,
	fiber: number
) => ({
	id,
	userId: TEST_USER_ID,
	name,
	servingSize: 100,
	servingUnit: 'g' as const,
	calories,
	protein,
	carbs,
	fat,
	fiber,
	createdAt: FIXED_NOW,
	updatedAt: FIXED_NOW
});

export async function resetAndSeed(options: { seedEntries?: boolean } = {}) {
	const { seedEntries = true } = options;
	const client = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
	try {
		const db = drizzle(client);
		await client.unsafe(`TRUNCATE ${OWNED_TABLES.join(', ')} CASCADE`);

		await db.insert(userPreferences).values({ userId: TEST_USER_ID, timeZone: 'UTC' });
		await db.insert(userGoals).values({
			userId: TEST_USER_ID,
			calorieGoal: 2000,
			proteinGoal: 150,
			carbGoal: 200,
			fatGoal: 65,
			fiberGoal: 30
		});
		await db
			.insert(foods)
			.values([
				food(FOOD_OATS, 'Rolled Oats', 380, 13, 67, 7, 10),
				food(FOOD_YOGURT, 'Greek Yogurt', 60, 10, 4, 0.4, 0),
				food(FOOD_CHICKEN, 'Chicken Breast', 165, 31, 0, 3.6, 0),
				food(FOOD_APPLE, 'Apple', 52, 0.3, 14, 0.2, 2.4),
				food(FOOD_RICE, 'Basmati Rice', 350, 8, 78, 1, 1)
			]);
		await db.insert(recipes).values({
			id: RECIPE_BOWL,
			userId: TEST_USER_ID,
			name: 'Chicken Rice Bowl',
			totalServings: 2,
			createdAt: FIXED_NOW,
			updatedAt: FIXED_NOW
		});
		await db.insert(recipeIngredients).values([
			{
				recipeId: RECIPE_BOWL,
				foodId: FOOD_CHICKEN,
				quantity: 200,
				servingUnit: 'g',
				sortOrder: 0
			},
			{ recipeId: RECIPE_BOWL, foodId: FOOD_RICE, quantity: 100, servingUnit: 'g', sortOrder: 1 }
		]);
		await db.insert(weightEntries).values(
			[
				['2026-03-09', 81.4],
				['2026-03-11', 81.0],
				['2026-03-13', 80.8],
				['2026-03-15', 80.5]
			].map(([entryDate, weightKg]) => ({
				userId: TEST_USER_ID,
				entryDate: entryDate as string,
				weightKg: weightKg as number,
				loggedAt: new Date(`${entryDate}T07:00:00Z`)
			}))
		);

		if (seedEntries) {
			await db.insert(foodEntries).values([
				{
					userId: TEST_USER_ID,
					foodId: FOOD_OATS,
					date: FIXED_DATE,
					mealType: 'Breakfast',
					servings: 0.5,
					eatenAt: new Date('2026-03-15T07:30:00Z'),
					createdAt: new Date('2026-03-15T07:30:00Z')
				},
				{
					userId: TEST_USER_ID,
					foodId: FOOD_YOGURT,
					date: FIXED_DATE,
					mealType: 'Breakfast',
					servings: 1.5,
					eatenAt: new Date('2026-03-15T07:35:00Z'),
					createdAt: new Date('2026-03-15T07:35:00Z')
				},
				{
					userId: TEST_USER_ID,
					foodId: FOOD_CHICKEN,
					date: FIXED_DATE,
					mealType: 'Lunch',
					servings: 1.5,
					eatenAt: new Date('2026-03-15T12:30:00Z'),
					createdAt: new Date('2026-03-15T12:30:00Z')
				}
			]);
		}
	} finally {
		await client.end();
	}
}

export async function listEntryNames(date: string) {
	const client = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
	try {
		const rows = await client<{ name: string }[]>`
			select f.name from food_entries e join foods f on f.id = e.food_id
			where e.user_id = ${TEST_USER_ID} and e.date = ${date} order by f.name`;
		return rows.map((r) => r.name);
	} finally {
		await client.end();
	}
}

export async function listWorkouts() {
	const client = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
	try {
		return await drizzle(client)
			.select()
			.from(trainingSessions)
			.orderBy(trainingSessions.startedAt);
	} finally {
		await client.end();
	}
}

const FOOD_LONG_BRAND = '00000000-0000-4000-8000-000000000107';
export const LONG_BRAND_FOOD_NAME = 'Wholemeal bread with sunflower and pumpkin seeds, toasted';

export async function seedLongBrandFood() {
	const client = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
	try {
		await drizzle(client)
			.insert(foods)
			.values({
				...food(FOOD_LONG_BRAND, LONG_BRAND_FOOD_NAME, 262, 9.6, 42, 5.4, 6.8),
				brand: 'Swiss Food Composition Database, FSVO'
			})
			.onConflictDoNothing();
	} finally {
		await client.end();
	}
}

const FOOD_CALCIUM = '00000000-0000-4000-8000-000000000106';

// Two servings a day of a food carrying calcium, eaten at 08:00 UTC on each date.
export async function seedCalciumDays(dates: string[], calciumPerServing: number) {
	const client = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
	try {
		const db = drizzle(client);
		await db.insert(foods).values({
			...food(FOOD_CALCIUM, 'Fortified Skyr', 63, 11, 4, 0.2, 0),
			calcium: calciumPerServing
		});
		await db.insert(foodEntries).values(
			dates.map((date) => ({
				userId: TEST_USER_ID,
				foodId: FOOD_CALCIUM,
				date,
				mealType: 'Breakfast',
				servings: 2,
				eatenAt: new Date(`${date}T08:00:00Z`),
				createdAt: new Date(`${date}T08:00:00Z`)
			}))
		);
	} finally {
		await client.end();
	}
}

const FOOD_CURRY = '00000000-0000-4000-8000-000000000108';
const FOOD_CHILI = '00000000-0000-4000-8000-000000000109';

// Two ready meals: the curry rated with a note, the chili unrated and eaten on `chiliDate`.
export async function seedReadyMeals(chiliDate: string) {
	const client = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
	try {
		const db = drizzle(client);
		await db.insert(foods).values([
			{
				...food(FOOD_CURRY, 'Red Lentil Curry', 480, 22, 61, 14, 12),
				brand: 'Every',
				rating: 5,
				ratingNote: 'Creamy, order again'
			},
			{ ...food(FOOD_CHILI, 'Chili sin Carne', 520, 27, 58, 16, 15), brand: 'Every' }
		]);
		await db.insert(foodEntries).values({
			userId: TEST_USER_ID,
			foodId: FOOD_CHILI,
			date: chiliDate,
			mealType: 'Dinner',
			servings: 1,
			eatenAt: new Date(`${chiliDate}T18:30:00Z`),
			createdAt: new Date(`${chiliDate}T18:30:00Z`)
		});
	} finally {
		await client.end();
	}
}

/** As if everyone had signed in a while ago: the next security change asks who it is. */
export async function endConfirmations() {
	const client = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
	try {
		await drizzle(client).update(sessions).set({ confirmedAt: null });
	} finally {
		await client.end();
	}
}

/** Makes the account of that name an administrator, next to two accounts of one person. */
export async function seedSecondAccount(admin: string, person: string) {
	const client = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
	try {
		const db = drizzle(client);
		await db.update(users).set({ isAdmin: true }).where(eq(users.name, admin));
		const [apple, google] = await db
			.insert(users)
			.values([{ name: person }, { name: person, email: `${person}@example.com` }])
			.returning();
		await db.insert(identities).values([
			{ userId: apple.id, provider: 'apple', subject: apple.id },
			{ userId: google.id, provider: 'google', subject: google.id }
		]);
		await db.insert(foodEntries).values(
			['Breakfast', 'Lunch'].map((mealType) => ({
				userId: google.id,
				quickName: 'Soup',
				quickCalories: 100,
				date: FIXED_DATE,
				mealType,
				servings: 1
			}))
		);
		return { apple: apple.id, google: google.id };
	} finally {
		await client.end();
	}
}

/** A client the test user registered under Settings › MCP. */
export async function addOAuthClient(clientId: string, redirectUri: string) {
	const client = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
	try {
		await drizzle(client)
			.insert(oauthClients)
			.values({
				userId: TEST_USER_ID,
				clientId,
				clientName: 'Test assistant',
				allowedRedirectUris: [redirectUri],
				tokenEndpointAuthMethod: 'none'
			})
			.onConflictDoNothing();
	} finally {
		await client.end();
	}
}
