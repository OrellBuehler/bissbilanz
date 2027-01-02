import { sql } from 'drizzle-orm';
import {
	customMealTypes,
	dayProperties,
	fastingSessions,
	favoriteMealTimeframes,
	foodEntries,
	foodLabels,
	foods,
	plannedMeals,
	recipeIngredients,
	recipeLabels,
	recipeSteps,
	recipes,
	reminders,
	shoppingItems,
	shoppingPrefs,
	sleepEntries,
	supplementIngredients,
	supplements,
	trainingExercises,
	trainingSessions,
	userGoals,
	userPreferences,
	users,
	weightEntries
} from '$lib/server/schema';
import { ALL_NUTRIENT_KEYS } from '$lib/nutrients';
import type { getTestDB } from './helpers';
import { sessionDoc, trainingItem, trainingSet } from '../helpers/training';

type TestDB = ReturnType<typeof getTestDB>;

const uuid = (prefix: string, n: number) =>
	`${prefix}-0000-4000-8000-${n.toString().padStart(12, '0')}`;

export const DAY = '2026-03-02';
export const PREV_DAY = '2026-03-01';
export const NEXT_DAY = '2026-03-03';
export const EDITED_AT = '2026-03-02T18:00:00.000Z';
const at = (day: string, time: string) => new Date(`${day}T${time}Z`);
const SEEDED = at(PREV_DAY, '09:00:00.000');

export const ids = {
	user: uuid('0000000a', 1),
	emptyUser: uuid('0000000a', 2),
	foodFull: uuid('f00d0000', 1),
	foodMin: uuid('f00d0000', 2),
	foodUnicode: uuid('f00d0000', 3),
	foodMax: uuid('f00d0000', 4),
	foodDeleted: uuid('f00d0000', 5),
	foodVitaminD: uuid('f00d0000', 6),
	foodMagnesium: uuid('f00d0000', 7),
	recipeFull: uuid('ec1e0000', 1),
	recipeHalf: uuid('ec1e0000', 2),
	mealBrunch: uuid('3ea10000', 1),
	mealUnicode: uuid('3ea10000', 2),
	timeframeBreakfast: uuid('7f000000', 1),
	timeframeBrunch: uuid('7f000000', 2),
	entryFood: uuid('e0000000', 1),
	entryRecipe: uuid('e0000000', 2),
	entryQuick: uuid('e0000000', 3),
	entryCustomMeal: uuid('e0000000', 4),
	entryMax: uuid('e0000000', 5),
	entrySupplement: uuid('e0000000', 6),
	entryDeleted: uuid('e0000000', 7),
	entryPrevDay: uuid('e0000000', 8),
	supplementDaily: uuid('5a000000', 1),
	supplementSpecificDays: uuid('5a000000', 2),
	supplementInactive: uuid('5a000000', 3),
	weightPrev: uuid('3e000000', 1),
	weightMax: uuid('3e000000', 2),
	sleepFull: uuid('51000000', 1),
	sleepMin: uuid('51000000', 2),
	workoutStrength: uuid('7a000000', 1),
	workoutRun: uuid('7a000000', 2),
	workoutRunning: uuid('7a000000', 3),
	workoutNew: uuid('7a000000', 4),
	exerciseOwn: uuid('7e000000', 1),
	exerciseArchived: uuid('7e000000', 2),
	exerciseNew: uuid('7e000000', 3),
	fastShort: uuid('fa000000', 1),
	fastMax: uuid('fa000000', 2),
	plannedCook: uuid('b1a00000', 1),
	plannedLeftover: uuid('b1a00000', 2),
	plannedFood: uuid('b1a00000', 3),
	plannedQuick: uuid('b1a00000', 4),
	plannedKeyword: uuid('b1a00000', 5),
	plannedLogged: uuid('b1a00000', 6),
	entryPlanned: uuid('e0000000', 9),
	shoppingPlanned: uuid('5b000000', 1),
	shoppingOrder: uuid('5b000000', 2),
	shoppingOwn: uuid('5b000000', 3),
	reminderWeight: uuid('7e000000', 1),
	reminderMeal: uuid('7e000000', 2),
	reminderSleep: uuid('7e000000', 3),
	labelYogurt: uuid('1abe0000', 1),
	labelCup: uuid('1abe0000', 2),
	labelDessert: uuid('1abe0000', 3),
	labelBowl: uuid('1abe0000', 4),
	ingredientSkyr: uuid('19000000', 1),
	ingredientCreme: uuid('19000000', 2),
	ingredientWater: uuid('19000000', 3),
	ingredientHalf: uuid('19000000', 4),
	stepMix: uuid('57e00000', 1),
	stepServe: uuid('57e00000', 2),
	supplementIngredientD: uuid('5a190000', 1),
	supplementIngredientMg: uuid('5a190000', 2),
	supplementIngredientIron: uuid('5a190000', 3)
};

const zeroMacros = { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 };
const allNutrients = Object.fromEntries(
	ALL_NUTRIENT_KEYS.map((key, i) => [key, key === 'vitaminD' ? 1e-7 : (i + 1) * 1.25])
);

export async function seedSyncWorld(db: TestDB) {
	await db.insert(users).values([
		{ id: ids.user, infomaniakSub: 'sync-fixtures-user', name: 'Fixture User', locale: 'de' },
		{ id: ids.emptyUser, infomaniakSub: 'sync-fixtures-empty' }
	]);
	const owned = { userId: ids.user, createdAt: SEEDED, updatedAt: SEEDED };

	await db.insert(foods).values([
		{
			...owned,
			id: ids.foodFull,
			name: 'Skyr Natur',
			brand: 'Emmi',
			servingSize: 150,
			servingUnit: 'g',
			calories: 97.5,
			protein: 16.5,
			carbs: 6,
			fat: 0.3,
			fiber: 0,
			...allNutrients,
			barcode: '7610000000017',
			isFavorite: true,
			rating: 5,
			ratingNote: 'Cremig, wieder kaufen 👍',
			nutriScore: 'a',
			novaGroup: 1,
			additives: ['en:e330'],
			ingredientsText: 'Magermilch, Milchsäurekulturen',
			imageUrl: '/uploads/fixture-food.webp',
			offCheckedAt: at(PREV_DAY, '08:00:00.000')
		},
		{
			...owned,
			id: ids.foodMin,
			name: 'Wasser',
			servingSize: 250,
			servingUnit: 'ml',
			...zeroMacros
		},
		{
			...owned,
			id: ids.foodUnicode,
			name: 'Crème brûlée – 焦糖布丁 🍮',
			brand: 'Café Ñandú «Zürich»',
			servingSize: 0.5,
			servingUnit: 'cup',
			calories: 280,
			protein: 4.25,
			carbs: 31.5,
			fat: 15.75,
			fiber: 0.125,
			sugar: 28,
			additives: [],
			ingredientsText: 'Milch, Zucker\n"Vanille" \\ 🍦\tEi'
		},
		{
			...owned,
			id: ids.foodMax,
			name: 'Grosspackung',
			servingSize: 16777216,
			servingUnit: 'kg',
			calories: 16777216,
			protein: 16777216,
			carbs: 16777216,
			fat: 16777216,
			fiber: 16777216,
			barcode: '9999999999994',
			novaGroup: 4,
			nutriScore: 'e'
		},
		{
			...owned,
			id: ids.foodDeleted,
			name: 'Gelöschtes Brot',
			servingSize: 50,
			servingUnit: 'g',
			...zeroMacros
		},
		{
			...owned,
			id: ids.foodVitaminD,
			name: 'Vitamin D3',
			brand: 'Burgerstein',
			kind: 'supplement',
			servingSize: 1,
			servingUnit: 'g',
			...zeroMacros,
			...allNutrients,
			vitaminD: 0.025,
			barcode: '7610000000028',
			nutriScore: 'c',
			novaGroup: 2,
			additives: ['en:e471'],
			ingredientsText: 'Cholecalciferol, Olivenöl',
			imageUrl: '/uploads/fixture-supplement.webp',
			offCheckedAt: at(PREV_DAY, '08:30:00.000')
		},
		{
			...owned,
			id: ids.foodMagnesium,
			name: 'Magnesium',
			kind: 'supplement',
			servingSize: 2,
			servingUnit: 'g',
			...zeroMacros,
			magnesium: 375
		}
	]);

	// serverModifiedAt is owned by a trigger (now() on every write); pin it so the
	// delta order and its opaque cursors are the same on every run.
	await db.execute(sql`ALTER TABLE foods DISABLE TRIGGER foods_server_modified_at`);
	const order = [
		ids.foodFull,
		ids.foodMin,
		ids.foodUnicode,
		ids.foodMax,
		ids.foodDeleted,
		ids.foodVitaminD,
		ids.foodMagnesium
	];
	for (const [i, id] of order.entries()) {
		await db.execute(
			sql`UPDATE foods SET server_modified_at = ${`${PREV_DAY}T10:00:0${i}.000Z`}::timestamptz WHERE id = ${id}`
		);
	}
	await db.execute(sql`ALTER TABLE foods ENABLE TRIGGER foods_server_modified_at`);

	const labelled = { userId: ids.user, createdAt: SEEDED, updatedAt: SEEDED };
	await db.insert(foodLabels).values([
		{ ...labelled, id: ids.labelYogurt, foodId: ids.foodFull, label: 'yogurt', source: 'user' },
		{
			...labelled,
			id: ids.labelCup,
			foodId: ids.foodFull,
			label: 'cup',
			source: 'llm',
			confidence: 0.875
		},
		{
			...labelled,
			id: ids.labelDessert,
			foodId: ids.foodUnicode,
			label: 'dessert',
			source: 'catalog'
		}
	]);

	await db.insert(recipes).values([
		{
			...owned,
			id: ids.recipeFull,
			name: 'Overnight Oats 🥣',
			totalServings: 3,
			isFavorite: true,
			rating: 4,
			ratingNote: 'Mit Zimt',
			imageUrl: '/uploads/fixture-recipe.webp',
			cookedWeight: 600
		},
		{ ...owned, id: ids.recipeHalf, name: 'Halbes Rezept', totalServings: 0.5 }
	]);
	await db.insert(recipeIngredients).values([
		{
			id: ids.ingredientSkyr,
			recipeId: ids.recipeFull,
			foodId: ids.foodFull,
			quantity: 150,
			servingUnit: 'g',
			sortOrder: 0
		},
		{
			id: ids.ingredientCreme,
			recipeId: ids.recipeFull,
			foodId: ids.foodUnicode,
			quantity: 0.5,
			servingUnit: 'cup',
			sortOrder: 1
		},
		{
			id: ids.ingredientWater,
			recipeId: ids.recipeFull,
			foodId: ids.foodMin,
			quantity: 0.2,
			servingUnit: 'l',
			sortOrder: 2
		},
		{
			id: ids.ingredientHalf,
			recipeId: ids.recipeHalf,
			foodId: ids.foodMin,
			quantity: 100,
			servingUnit: 'ml',
			sortOrder: 0
		}
	]);
	await db.insert(recipeSteps).values([
		{
			id: ids.stepMix,
			recipeId: ids.recipeFull,
			sortOrder: 0,
			text: 'Alles mischen.\nÜber Nacht ziehen lassen 🌙',
			createdAt: SEEDED,
			updatedAt: SEEDED
		},
		{
			id: ids.stepServe,
			recipeId: ids.recipeFull,
			sortOrder: 1,
			text: 'Servieren',
			imageUrl: '/uploads/fixture-step.webp',
			createdAt: SEEDED,
			updatedAt: SEEDED
		}
	]);
	await db
		.insert(recipeLabels)
		.values([
			{ ...labelled, id: ids.labelBowl, recipeId: ids.recipeFull, label: 'bowl', source: 'user' }
		]);

	await db.insert(customMealTypes).values([
		{ id: ids.mealBrunch, userId: ids.user, name: 'Brunch', sortOrder: 0, createdAt: SEEDED },
		{
			id: ids.mealUnicode,
			userId: ids.user,
			name: 'Nachmittagsjause 🍵',
			sortOrder: 1,
			createdAt: SEEDED
		}
	]);

	await db.insert(supplements).values([
		{
			...owned,
			id: ids.supplementDaily,
			name: 'Vitamin D3 ☀️',
			scheduleType: 'daily',
			scheduleStartDate: '2026-01-01',
			sortOrder: 0,
			timeOfDay: 'morning',
			reminderTimes: ['08:00', '20:30'],
			lastRemindedAt: at(DAY, '07:00:00.000')
		},
		{
			...owned,
			id: ids.supplementSpecificDays,
			name: 'Magnesium',
			scheduleType: 'specific_days',
			scheduleDays: [1, 3, 5],
			scheduleStartDate: '2026-01-01',
			sortOrder: 1
		},
		{
			...owned,
			id: ids.supplementInactive,
			name: 'Eisen (pausiert)',
			scheduleType: 'weekly',
			scheduleDays: [0],
			isActive: false,
			sortOrder: 2,
			timeOfDay: 'evening'
		}
	]);
	await db.insert(supplementIngredients).values([
		{
			id: ids.supplementIngredientD,
			supplementId: ids.supplementDaily,
			foodId: ids.foodVitaminD,
			servings: 1,
			sortOrder: 0
		},
		{
			id: ids.supplementIngredientMg,
			supplementId: ids.supplementSpecificDays,
			foodId: ids.foodMagnesium,
			servings: 0.5,
			sortOrder: 0
		},
		{
			id: ids.supplementIngredientIron,
			supplementId: ids.supplementInactive,
			foodId: ids.foodMagnesium,
			servings: 1,
			sortOrder: 0
		}
	]);

	const entry = (
		id: string,
		time: string,
		values: Omit<typeof foodEntries.$inferInsert, 'userId' | 'date' | 'id' | 'servings'> & {
			servings?: number;
			date?: string;
		}
	) => ({
		id,
		userId: ids.user,
		date: DAY,
		servings: 1,
		eatenAt: at(values.date ?? DAY, time),
		createdAt: at(values.date ?? DAY, time),
		updatedAt: at(values.date ?? DAY, time),
		...values
	});
	await db.insert(foodEntries).values([
		entry(ids.entryFood, '07:30:00.000', {
			foodId: ids.foodFull,
			mealType: 'Breakfast',
			servings: 1.5,
			notes: 'mit Honig 🍯'
		}),
		entry(ids.entrySupplement, '08:00:00.000', {
			foodId: ids.foodVitaminD,
			supplementId: ids.supplementDaily,
			mealType: 'Snacks'
		}),
		entry(ids.entryCustomMeal, '10:00:00.000', {
			foodId: ids.foodUnicode,
			mealType: 'Brunch',
			servings: 1 / 3
		}),
		entry(ids.entryRecipe, '12:15:00.000', {
			recipeId: ids.recipeFull,
			mealType: 'Lunch',
			servings: 0.5
		}),
		entry(ids.entryQuick, '15:00:00.000', {
			mealType: 'Nachmittagsjause 🍵',
			quickName: 'Café crème ☕',
			quickCalories: 120,
			quickProtein: 4,
			quickFat: 6.5,
			quickNutrients: { caffeine: 80, sugar: 0.5 }
		}),
		entry(ids.entryDeleted, '18:00:00.000', { foodId: ids.foodMin, mealType: 'Dinner' }),
		entry(ids.entryMax, '23:59:59.999', { foodId: ids.foodMax, mealType: 'Dinner' }),
		entry(ids.entryPrevDay, '08:30:00.000', {
			date: PREV_DAY,
			foodId: ids.foodMin,
			mealType: 'Breakfast',
			servings: 2
		})
	]);

	await db.insert(userGoals).values({
		userId: ids.user,
		calorieGoal: 2100.5,
		proteinGoal: 140,
		carbGoal: 230,
		fatGoal: 70,
		fiberGoal: 30,
		sodiumGoal: 2300,
		targetWeightKg: 68.5,
		targetDate: '2026-09-01',
		updatedAt: SEEDED
	});

	await db.insert(userPreferences).values({
		userId: ids.user,
		showFavoritesWidget: false,
		showRecipeSuggestionsWidget: false,
		showRatingPromptWidget: false,
		widgetOrder: ['daylog', 'water', 'chart', 'supplements', 'weight', 'favorites'],
		startPage: 'favorites',
		favoriteTapAction: 'picker',
		favoriteMealAssignmentMode: 'ask_meal',
		visibleNutrients: ['sodium', 'vitaminD', 'caffeine'],
		pinnedInsights: ['protein-distribution', 'nova-score'],
		mealOrder: ['Breakfast', 'Brunch', 'Lunch', 'Nachmittagsjause 🍵', 'Dinner', 'Snacks'],
		caloricLagDaysOverride: 3,
		biologicalSex: 'female',
		waterGoalMl: 2500,
		timeZone: 'Europe/Zurich',
		activityGoalAdjustment: true,
		activityCreditPercent: 50,
		todayHeroFigure: 'budget',
		nutrientReferenceSet: 'custom',
		customNutrientReferences: { vitaminD: 20, iron: 15 },
		aiTaskProcessor: 'claude',
		aiTaskAutoLog: true,
		aiWebResearch: false,
		updatedAt: SEEDED
	});
	await db.insert(favoriteMealTimeframes).values([
		{
			id: ids.timeframeBreakfast,
			userId: ids.user,
			mealType: 'Breakfast',
			startMinute: 300,
			endMinute: 600,
			sortOrder: 0,
			createdAt: SEEDED,
			updatedAt: SEEDED
		},
		{
			id: ids.timeframeBrunch,
			userId: ids.user,
			mealType: 'Brunch',
			customMealTypeId: ids.mealBrunch,
			startMinute: 600,
			endMinute: 720,
			sortOrder: 1,
			createdAt: SEEDED,
			updatedAt: SEEDED
		}
	]);

	await db.insert(weightEntries).values([
		{
			...owned,
			id: ids.weightPrev,
			weightKg: 72.4,
			entryDate: PREV_DAY,
			loggedAt: at(PREV_DAY, '06:45:00.000')
		},
		{
			...owned,
			id: ids.weightMax,
			weightKg: 500,
			entryDate: DAY,
			loggedAt: at(DAY, '06:50:00.000'),
			notes: 'Nach dem Training 💪'
		}
	]);

	await db.insert(sleepEntries).values([
		{
			...owned,
			id: ids.sleepFull,
			entryDate: DAY,
			durationMinutes: 465,
			quality: 7.5,
			bedtime: at(PREV_DAY, '22:45:00.000'),
			wakeTime: at(DAY, '06:30:00.000'),
			wakeUps: 2,
			sleepLatencyMinutes: 12,
			deepSleepMinutes: 90,
			lightSleepMinutes: 240,
			remSleepMinutes: 105,
			source: 'apple_health',
			notes: 'Unruhig 😴',
			loggedAt: at(DAY, '06:35:00.000')
		},
		{
			...owned,
			id: ids.sleepMin,
			entryDate: PREV_DAY,
			durationMinutes: 1440,
			quality: 10,
			loggedAt: at(PREV_DAY, '07:00:00.000')
		}
	]);

	await db.insert(fastingSessions).values([
		{
			...owned,
			id: ids.fastShort,
			startedAt: at(PREV_DAY, '20:00:00.000'),
			endedAt: at(DAY, '12:00:00.000'),
			targetHours: 16
		},
		{
			...owned,
			id: ids.fastMax,
			startedAt: at('2026-02-20', '08:00:00.000'),
			endedAt: at('2026-02-27', '08:00:00.000'),
			targetHours: 168
		}
	]);

	const planned = (id: string, minute: number, rest: object) => ({
		...owned,
		id,
		date: NEXT_DAY,
		mealType: 'Dinner',
		createdAt: at(PREV_DAY, `09:${minute}:00.000`),
		...rest
	});
	await db.insert(plannedMeals).values([
		planned(ids.plannedCook, 10, {
			recipeId: ids.recipeFull,
			servings: 1.5,
			people: 2,
			cookedServings: 4
		}),
		planned(ids.plannedLeftover, 11, {
			date: '2026-03-04',
			mealType: 'Lunch',
			recipeId: ids.recipeFull,
			leftoverOfId: ids.plannedCook
		}),
		planned(ids.plannedFood, 12, { mealType: 'Breakfast', foodId: ids.foodFull, servings: 2 }),
		planned(ids.plannedQuick, 13, {
			mealType: 'Nachmittagsjause 🍵',
			quickName: 'Fondue bei Eltern 🫕',
			quickCalories: 900,
			quickProtein: 45
		}),
		planned(ids.plannedKeyword, 14, { mealType: 'Snacks', quickName: 'Resten' }),
		planned(ids.plannedLogged, 15, { date: PREV_DAY, foodId: ids.foodMin })
	]);
	await db.insert(foodEntries).values({
		...owned,
		id: ids.entryPlanned,
		foodId: ids.foodMin,
		plannedMealId: ids.plannedLogged,
		date: PREV_DAY,
		mealType: 'Dinner',
		servings: 1,
		eatenAt: at(PREV_DAY, '18:30:00.000')
	});

	await db.insert(shoppingItems).values([
		{
			...owned,
			id: ids.shoppingPlanned,
			name: 'Crème fraîche',
			key: 'crème fraîche',
			amount: 133,
			unit: 'g',
			category: 'chilled',
			fromPlan: true,
			uses: [{ date: NEXT_DAY, mealType: 'Dinner', name: 'Käsekuchen', amount: 132.5, count: null }]
		},
		{
			...owned,
			id: ids.shoppingOrder,
			name: 'Chili sin Carne',
			key: 'chili sin carne',
			amount: 900,
			unit: 'g',
			count: 2,
			category: 'order:every',
			fromPlan: true,
			uses: [{ date: NEXT_DAY, mealType: 'Lunch', name: null, amount: 900, count: 2 }],
			checked: true
		},
		{
			...owned,
			id: ids.shoppingOwn,
			name: 'Backpapier 🧻',
			key: 'backpapier 🧻',
			category: 'household'
		}
	]);
	await db.insert(shoppingPrefs).values([
		{ userId: ids.user, key: 'brand:emmi', category: 'order:hofladen', updatedAt: SEEDED },
		{ userId: ids.user, key: 'name:olivenöl', name: 'Öl', pantry: true, updatedAt: SEEDED }
	]);

	await db.insert(dayProperties).values([
		{
			userId: ids.user,
			date: DAY,
			isFastingDay: false,
			notes: 'Geburtstag 🎂\nZeile 2',
			waterMl: 20000,
			activityCalories: 20000,
			activityCaloriesSource: 'apple_health',
			activityNote: 'Velo 🚲',
			createdAt: SEEDED,
			updatedAt: SEEDED
		},
		{ userId: ids.user, date: PREV_DAY, isFastingDay: true, createdAt: SEEDED, updatedAt: SEEDED }
	]);

	await db.insert(reminders).values([
		{
			...owned,
			id: ids.reminderWeight,
			kind: 'weight',
			time: '07:00',
			weekdays: [0, 1, 2, 3, 4, 5, 6],
			lastRemindedAt: at(DAY, '06:00:00.000')
		},
		{
			...owned,
			id: ids.reminderMeal,
			kind: 'meal',
			mealType: 'Brunch',
			time: '10:30',
			weekdays: [0, 6]
		},
		{ ...owned, id: ids.reminderSleep, kind: 'sleep', time: '22:00', weekdays: [1], enabled: false }
	]);
}

/** The workouts are in the Go server only, so they are seeded for it alone. */
export async function seedWorkouts(db: TestDB) {
	const owned = { userId: ids.user, createdAt: SEEDED, updatedAt: SEEDED };
	const setId = (n: number) => uuid('7a5e0000', n);
	await db.insert(trainingSessions).values([
		{
			...owned,
			id: ids.workoutStrength,
			date: PREV_DAY,
			startedAt: at(PREV_DAY, '17:00:00.000'),
			endedAt: at(PREV_DAY, '18:05:30.000'),
			netKcal: 214,
			doc: sessionDoc({
				rev: 9,
				name: 'Oberkörper 💪',
				bodyWeightKg: 72.4,
				readiness: 7,
				workoutEffort: 8,
				notes: 'Schulter war müde\nZeile 2',
				energy: { met: 3.5, source: 'estimate' },
				items: [
					trainingItem(
						uuid('7a170000', 1),
						[
							trainingSet(setId(1), {
								kind: 'warmup',
								target: null,
								actual: { kg: 40, reps: 10 }
							}),
							trainingSet(setId(2), { actual: { kg: 82.5, reps: 8 }, effort: 1.5 }),
							trainingSet(setId(3), {
								actual: { kg: 82.5, reps: 6 },
								heart: { before: 98, peak: 151, after60: 122, samples: 240 }
							}),
							trainingSet(setId(4), { status: 'skipped', actual: null, doneAt: null })
						],
						{
							exerciseId: 'bench-press',
							name: 'Bankdrücken',
							group: uuid('7a990000', 1),
							weightStepKg: 1.25,
							note: 'Griff an der Markierung',
							pain: { score: 2, note: 'linke Schulter' }
						}
					),
					trainingItem(
						uuid('7a170000', 2),
						[
							trainingSet(setId(5), {
								target: { seconds: 45 },
								actual: { seconds: 45, secondsRight: 40 },
								startedAt: `${PREV_DAY}T17:40:00.000Z`,
								doneAt: `${PREV_DAY}T17:41:30.000Z`
							})
						],
						{
							exerciseId: ids.exerciseOwn,
							name: 'Seitstütz am Ring',
							group: uuid('7a990000', 1),
							mode: 'seconds',
							perSide: true,
							restSec: 60
						}
					)
				]
			})
		},
		{
			...owned,
			id: ids.workoutRun,
			date: '2025-11-20',
			startedAt: at('2025-11-20', '06:15:00.000'),
			endedAt: at('2025-11-20', '06:50:00.000'),
			netKcal: 380,
			doc: sessionDoc({
				activity: 'running',
				distanceM: 6500,
				workoutEffort: 5,
				bodyWeightKg: 72.4,
				cardio: { easyMin: 0, moderateMin: 35, hardMin: 0, source: 'rating' },
				energy: { met: 9.3, source: 'manual' }
			})
		},
		{
			...owned,
			id: ids.workoutRunning,
			date: DAY,
			startedAt: at(DAY, '17:30:00.000'),
			doc: sessionDoc({
				items: [
					trainingItem(uuid('7a170000', 3), [
						trainingSet(setId(6), { status: 'open', doneAt: null })
					])
				]
			})
		}
	]);

	await db.insert(trainingExercises).values([
		{
			...owned,
			id: ids.exerciseOwn,
			name: 'Seitstütz am Ring',
			doc: {
				schemaVersion: 1,
				equipment: 'other',
				mode: 'seconds',
				perSide: true,
				contributions: { obliques: 1, abs: 0.5 },
				alsoInvolved: ['forearms'],
				weightStepKg: null
			}
		},
		{
			...owned,
			id: ids.exerciseArchived,
			name: 'Alte Beinpresse',
			archived: true,
			doc: {
				schemaVersion: 1,
				equipment: 'machine',
				mode: 'reps',
				perSide: false,
				contributions: { quads: 1 },
				alsoInvolved: ['forearms'],
				weightStepKg: 7.5
			}
		}
	]);
}
