import { and, asc, eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import * as Sentry from '@sentry/sveltekit';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { getDB } from './db';
import {
	aiTasks,
	claudeTaskMessages,
	chatConversations,
	chatMessages,
	chatQueuedMessages,
	customMealTypes,
	dayProperties,
	fastingSessions,
	plannedMeals,
	shoppingItems,
	shoppingPrefs,
	favoriteMealTimeframes,
	foodEntries,
	foods,
	identities,
	recipeIngredients,
	recipeSteps,
	recipes,
	reminders,
	sleepEntries,
	supplementIngredients,
	supplements,
	trainingExercises,
	trainingGoals,
	trainingMeasurements,
	trainingPlans,
	trainingSessions,
	userGoals,
	userPreferences,
	users,
	weightEntries,
	yearRecaps
} from './schema';
import { buildRecipeMacrosCte } from './recipe-macros';
import { UPLOAD_DIR } from './images';
import { runExclusive } from './exclusive';
import { writeZipFile, type AddZipEntry, type ZipEntry, type ByteStream } from './zip-file';
import { ALL_NUTRIENT_KEYS } from '$lib/nutrients';
import { resolvedScheduleRule } from '$lib/utils/supplement-schedule';

export const EXPORT_FORMAT_VERSION = 1;

type CsvValue = string | number | boolean | Date | null | undefined;

const csvEscape = (value: CsvValue): string => {
	if (value === null || value === undefined) return '';
	const str =
		value instanceof Date
			? value.toISOString()
			: typeof value === 'boolean'
				? value
					? 'true'
					: 'false'
				: String(value);
	if (/[",\n\r]/.test(str)) return `"${str.replaceAll('"', '""')}"`;
	return str;
};

const csvLines = (rows: CsvValue[][]): string =>
	rows.map((row) => row.map(csvEscape).join(',') + '\r\n').join('');

// UTF-8 BOM so spreadsheet apps detect the encoding (umlauts in food names)
export const toCsv = (headers: string[], rows: CsvValue[][]): string =>
	'﻿' + csvLines([headers, ...rows]);

const stripUserId = <T extends { userId?: string }>(rows: T[]): Omit<T, 'userId'>[] =>
	rows.map(({ userId: _userId, ...rest }) => rest);

const round1 = (value: number | null): number | null =>
	value === null ? null : Math.round(value * 10) / 10;

const imageName = (url: string | null): string | null =>
	url && url.startsWith('/uploads/') ? `images/${basename(url)}` : null;

type Tx = Parameters<Parameters<ReturnType<typeof getDB>['transaction']>[0]>[0];

const PAGE_SIZE = 500;

/** Loads the rows behind `ids` a page at a time, in the order of `ids`. */
async function* pages<Row extends { id: string }>(
	ids: { id: string }[],
	load: (part: string[]) => Promise<Row[]>
): AsyncGenerator<Row[]> {
	for (let offset = 0; offset < ids.length; offset += PAGE_SIZE) {
		const part = ids.slice(offset, offset + PAGE_SIZE).map((row) => row.id);
		const rows = new Map((await load(part)).map((row) => [row.id, row]));
		yield part.flatMap((id) => rows.get(id) ?? []);
	}
}

/** Writes one JSON object field by field, laid out like `JSON.stringify(value, null, '\t')`. */
function jsonObject(entry: ZipEntry) {
	let fields = 0;
	const key = (name: string) => `${fields++ ? ',' : '{'}\n\t${JSON.stringify(name)}: `;
	const pretty = (value: unknown, depth: number) =>
		JSON.stringify(value, null, '\t').replaceAll('\n', '\n' + '\t'.repeat(depth));
	return {
		field: (name: string, value: unknown) => entry.write(key(name) + pretty(value, 1)),
		async list<Row>(
			name: string,
			batches: AsyncIterable<Row[]>,
			also?: (rows: Row[]) => Promise<void> | void
		) {
			await entry.write(key(name) + '[');
			let count = 0;
			for await (const rows of batches) {
				await entry.write(
					rows.map((row) => `${count++ ? ',' : ''}\n\t\t${pretty(row, 2)}`).join('')
				);
				await also?.(rows);
			}
			await entry.write(count ? '\n\t]' : ']');
		},
		async close() {
			await entry.write('\n}');
			await entry.close();
		}
	};
}

const ENTRY_CSV_HEADERS = [
	'date',
	'eaten_at',
	'meal',
	'name',
	'brand',
	'source',
	'servings',
	'calories',
	'protein',
	'carbs',
	'fat',
	'fiber',
	'notes'
];

const FOOD_CSV_HEADERS = [
	'name',
	'brand',
	'kind',
	'serving_size',
	'serving_unit',
	'calories',
	'protein',
	'carbs',
	'fat',
	'fiber',
	...ALL_NUTRIENT_KEYS,
	'barcode',
	'is_favorite',
	'rating',
	'rating_note',
	'nutri_score',
	'nova_group',
	'image',
	'created_at'
];

const foodCsvRow = (food: Omit<typeof foods.$inferSelect, 'userId'>): CsvValue[] => [
	food.name,
	food.brand,
	food.kind,
	food.servingSize,
	food.servingUnit,
	food.calories,
	food.protein,
	food.carbs,
	food.fat,
	food.fiber,
	...ALL_NUTRIENT_KEYS.map((key) => (food as Record<string, CsvValue>)[key]),
	food.barcode,
	food.isFavorite,
	food.rating,
	food.ratingNote,
	food.nutriScore,
	food.novaGroup,
	imageName(food.imageUrl),
	food.createdAt
];

const loadEntries = (tx: Tx, userId: string, ids: string[]) => {
	const recipeMacrosCte = buildRecipeMacrosCte(tx, userId);
	return tx
		.with(recipeMacrosCte)
		.select({
			id: foodEntries.id,
			date: foodEntries.date,
			eatenAt: foodEntries.eatenAt,
			mealType: foodEntries.mealType,
			servings: foodEntries.servings,
			notes: foodEntries.notes,
			foodId: foodEntries.foodId,
			recipeId: foodEntries.recipeId,
			supplementId: foodEntries.supplementId,
			plannedMealId: foodEntries.plannedMealId,
			quickName: foodEntries.quickName,
			quickCalories: foodEntries.quickCalories,
			quickProtein: foodEntries.quickProtein,
			quickCarbs: foodEntries.quickCarbs,
			quickFat: foodEntries.quickFat,
			quickFiber: foodEntries.quickFiber,
			quickNutrients: foodEntries.quickNutrients,
			name: sql<string | null>`COALESCE(${foodEntries.quickName}, ${foods.name}, ${recipes.name})`,
			brand: foods.brand,
			perServingCalories: sql<
				number | null
			>`COALESCE(${foodEntries.quickCalories}, ${foods.calories}, ${recipeMacrosCte.rmCalories})`,
			perServingProtein: sql<
				number | null
			>`COALESCE(${foodEntries.quickProtein}, ${foods.protein}, ${recipeMacrosCte.rmProtein})`,
			perServingCarbs: sql<
				number | null
			>`COALESCE(${foodEntries.quickCarbs}, ${foods.carbs}, ${recipeMacrosCte.rmCarbs})`,
			perServingFat: sql<
				number | null
			>`COALESCE(${foodEntries.quickFat}, ${foods.fat}, ${recipeMacrosCte.rmFat})`,
			perServingFiber: sql<
				number | null
			>`COALESCE(${foodEntries.quickFiber}, ${foods.fiber}, ${recipeMacrosCte.rmFiber})`,
			createdAt: foodEntries.createdAt,
			updatedAt: foodEntries.updatedAt
		})
		.from(foodEntries)
		.leftJoin(foods, and(eq(foodEntries.foodId, foods.id), eq(foods.userId, userId)))
		.leftJoin(recipes, and(eq(foodEntries.recipeId, recipes.id), eq(recipes.userId, userId)))
		.leftJoin(recipeMacrosCte, eq(recipeMacrosCte.recipeId, foodEntries.recipeId))
		.where(and(eq(foodEntries.userId, userId), inArray(foodEntries.id, ids)));
};

const entryCsvRow = (entry: Awaited<ReturnType<typeof loadEntries>>[number]): CsvValue[] => [
	entry.date,
	entry.eatenAt,
	entry.mealType,
	entry.name,
	entry.brand,
	entry.supplementId ? 'supplement' : entry.recipeId ? 'recipe' : entry.foodId ? 'food' : 'quick',
	entry.servings,
	round1((entry.perServingCalories ?? 0) * entry.servings),
	round1((entry.perServingProtein ?? 0) * entry.servings),
	round1((entry.perServingCarbs ?? 0) * entry.servings),
	round1((entry.perServingFat ?? 0) * entry.servings),
	round1((entry.perServingFiber ?? 0) * entry.servings),
	entry.notes
];

const TRAINING_SET_CSV_HEADERS = [
	'workout_id',
	'date',
	'started_at',
	'ended_at',
	'workout',
	'activity',
	'distance_m',
	'workout_effort',
	'net_kcal',
	'workout_notes',
	'exercise',
	'set',
	'kind',
	'status',
	'weight_kg',
	'reps',
	'seconds',
	'seconds_right',
	'meters',
	'reps_left',
	'done_at',
	'pain',
	'pain_note',
	'notes'
];

/** One row per set; a workout without exercises (cardio) is one row of its own. */
const trainingSetCsvRows = (
	session: Omit<typeof trainingSessions.$inferSelect, 'userId'>
): CsvValue[][] => {
	const { doc } = session;
	const workout = [
		session.id,
		session.date,
		session.startedAt,
		session.endedAt,
		doc.name,
		doc.activity,
		doc.distanceM,
		doc.workoutEffort,
		session.netKcal,
		doc.notes
	];
	const sets = doc.items.flatMap((item) =>
		item.sets.map((set, index) => [
			...workout,
			item.name,
			index + 1,
			set.kind,
			set.status,
			set.actual?.kg,
			set.actual?.reps,
			set.actual?.seconds,
			set.actual?.secondsRight,
			set.actual?.meters,
			set.effort,
			set.doneAt,
			item.pain?.score,
			item.pain?.note,
			item.note
		])
	);
	if (sets.length > 0) return sets;
	const empty = TRAINING_SET_CSV_HEADERS.length - workout.length;
	return [[...workout, ...Array<CsvValue>(empty).fill(null)]];
};

/**
 * Writes the JSON and the CSV files, and returns the uploaded images they name. Big tables are read
 * and written a page at a time: an account can hold tens of thousands of foods, and all of them at
 * once, as rows, JSON text and CSV, is more memory than the server may have.
 */
async function writeData(tx: Tx, userId: string, add: AddZipEntry): Promise<Set<string>> {
	const images = new Set<string>();
	const noteImages = (urls: (string | null)[] | null) => {
		for (const url of urls ?? []) if (url?.startsWith('/uploads/')) images.add(basename(url));
	};
	const writeCsv = async (name: string, headers: string[], rows: CsvValue[][]) => {
		const file = add(`csv/${name}`);
		await file.write(toCsv(headers, rows));
		await file.close();
	};

	const json = jsonObject(add('bissbilanz.json'));
	await json.field('formatVersion', EXPORT_FORMAT_VERSION);
	await json.field('exportedAt', new Date().toISOString());

	const [profile] = await tx
		.select({
			email: users.email,
			name: users.name,
			locale: users.locale,
			createdAt: users.createdAt
		})
		.from(users)
		.where(eq(users.id, userId));
	await json.field('profile', profile ?? null);

	await json.field(
		'identities',
		await tx
			.select({
				provider: identities.provider,
				email: identities.email,
				createdAt: identities.createdAt
			})
			.from(identities)
			.where(eq(identities.userId, userId))
	);

	const foodIds = await tx
		.select({ id: foods.id })
		.from(foods)
		.where(eq(foods.userId, userId))
		.orderBy(asc(foods.name), asc(foods.id));
	const foodsCsv = add('csv/foods.csv');
	await foodsCsv.write(toCsv(FOOD_CSV_HEADERS, []));
	await json.list(
		'foods',
		pages(foodIds, async (ids) =>
			stripUserId(
				await tx
					.select()
					.from(foods)
					.where(and(eq(foods.userId, userId), inArray(foods.id, ids)))
			)
		),
		async (rows) => {
			noteImages(rows.map((food) => food.imageUrl));
			await foodsCsv.write(csvLines(rows.map(foodCsvRow)));
		}
	);
	await foodsCsv.close();

	const recipeRows = await tx
		.select()
		.from(recipes)
		.where(eq(recipes.userId, userId))
		.orderBy(asc(recipes.name), asc(recipes.id));
	const recipeNames = new Map(recipeRows.map((recipe) => [recipe.id, recipe.name]));
	noteImages(recipeRows.map((recipe) => recipe.imageUrl));
	await json.field('recipes', stripUserId(recipeRows));
	await writeCsv(
		'recipes.csv',
		[
			'name',
			'total_servings',
			'is_favorite',
			'rating',
			'rating_note',
			'cooked_weight_g',
			'image',
			'created_at'
		],
		recipeRows.map((recipe) => [
			recipe.name,
			recipe.totalServings,
			recipe.isFavorite,
			recipe.rating,
			recipe.ratingNote,
			recipe.cookedWeight,
			imageName(recipe.imageUrl),
			recipe.createdAt
		])
	);

	const recipeIngredientRows = await tx
		.select({
			id: recipeIngredients.id,
			recipeId: recipeIngredients.recipeId,
			foodId: recipeIngredients.foodId,
			foodName: foods.name,
			quantity: recipeIngredients.quantity,
			servingUnit: recipeIngredients.servingUnit,
			sortOrder: recipeIngredients.sortOrder
		})
		.from(recipeIngredients)
		.innerJoin(recipes, eq(recipes.id, recipeIngredients.recipeId))
		.innerJoin(foods, eq(foods.id, recipeIngredients.foodId))
		.where(eq(recipes.userId, userId))
		.orderBy(asc(recipeIngredients.recipeId), asc(recipeIngredients.sortOrder));
	await json.field('recipeIngredients', recipeIngredientRows);
	await writeCsv(
		'recipe-ingredients.csv',
		['recipe', 'food', 'quantity', 'serving_unit'],
		recipeIngredientRows.map((ingredient) => [
			recipeNames.get(ingredient.recipeId),
			ingredient.foodName,
			ingredient.quantity,
			ingredient.servingUnit
		])
	);

	const recipeStepRows = await tx
		.select({
			id: recipeSteps.id,
			recipeId: recipeSteps.recipeId,
			sortOrder: recipeSteps.sortOrder,
			text: recipeSteps.text,
			imageUrl: recipeSteps.imageUrl
		})
		.from(recipeSteps)
		.innerJoin(recipes, eq(recipes.id, recipeSteps.recipeId))
		.where(eq(recipes.userId, userId))
		.orderBy(asc(recipeSteps.recipeId), asc(recipeSteps.sortOrder));
	noteImages(recipeStepRows.map((step) => step.imageUrl));
	await json.field('recipeSteps', recipeStepRows);
	await writeCsv(
		'recipe-steps.csv',
		['recipe', 'step', 'text', 'image'],
		recipeStepRows.map((step) => [
			recipeNames.get(step.recipeId),
			step.sortOrder + 1,
			step.text,
			imageName(step.imageUrl)
		])
	);

	const entryIds = await tx
		.select({ id: foodEntries.id })
		.from(foodEntries)
		.where(eq(foodEntries.userId, userId))
		.orderBy(asc(foodEntries.date), asc(foodEntries.eatenAt), asc(foodEntries.id));
	const entriesCsv = add('csv/food-entries.csv');
	await entriesCsv.write(toCsv(ENTRY_CSV_HEADERS, []));
	await json.list(
		'entries',
		pages(entryIds, (ids) => loadEntries(tx, userId, ids)),
		(rows) => entriesCsv.write(csvLines(rows.map(entryCsvRow)))
	);
	await entriesCsv.close();

	const supplementRows = (
		await tx
			.select()
			.from(supplements)
			.where(eq(supplements.userId, userId))
			.orderBy(asc(supplements.sortOrder))
	).map((row) => ({ ...row, scheduleRule: resolvedScheduleRule(row) }));
	const supplementNames = new Map(
		supplementRows.map((supplement) => [supplement.id, supplement.name])
	);
	await json.field('supplements', stripUserId(supplementRows));
	await writeCsv(
		'supplements.csv',
		[
			'name',
			'schedule_type',
			'schedule_days',
			'schedule_start_date',
			'schedule_rule',
			'time_of_day',
			'reminder_times',
			'is_active'
		],
		supplementRows.map((supplement) => [
			supplement.name,
			supplement.scheduleType,
			supplement.scheduleDays?.join(';'),
			supplement.scheduleStartDate,
			supplement.scheduleRule,
			supplement.timeOfDay,
			supplement.reminderTimes?.join(';'),
			supplement.isActive
		])
	);

	const supplementIngredientRows = await tx
		.select({
			id: supplementIngredients.id,
			supplementId: supplementIngredients.supplementId,
			foodId: supplementIngredients.foodId,
			foodName: foods.name,
			servings: supplementIngredients.servings,
			sortOrder: supplementIngredients.sortOrder
		})
		.from(supplementIngredients)
		.innerJoin(supplements, eq(supplements.id, supplementIngredients.supplementId))
		.innerJoin(foods, eq(foods.id, supplementIngredients.foodId))
		.where(eq(supplements.userId, userId))
		.orderBy(asc(supplementIngredients.supplementId), asc(supplementIngredients.sortOrder));
	await json.field('supplementIngredients', supplementIngredientRows);
	await writeCsv(
		'supplement-ingredients.csv',
		['supplement', 'food', 'servings'],
		supplementIngredientRows.map((ingredient) => [
			supplementNames.get(ingredient.supplementId),
			ingredient.foodName,
			ingredient.servings
		])
	);

	const weightRows = await tx
		.select()
		.from(weightEntries)
		.where(eq(weightEntries.userId, userId))
		.orderBy(asc(weightEntries.entryDate));
	await json.field('weightEntries', stripUserId(weightRows));
	await writeCsv(
		'weight.csv',
		['date', 'weight_kg', 'logged_at', 'notes'],
		weightRows.map((entry) => [entry.entryDate, entry.weightKg, entry.loggedAt, entry.notes])
	);

	const sleepRows = await tx
		.select()
		.from(sleepEntries)
		.where(eq(sleepEntries.userId, userId))
		.orderBy(asc(sleepEntries.entryDate));
	await json.field('sleepEntries', stripUserId(sleepRows));
	await writeCsv(
		'sleep.csv',
		[
			'date',
			'duration_minutes',
			'quality',
			'bedtime',
			'wake_time',
			'wake_ups',
			'sleep_latency_minutes',
			'deep_sleep_minutes',
			'light_sleep_minutes',
			'rem_sleep_minutes',
			'source',
			'notes'
		],
		sleepRows.map((entry) => [
			entry.entryDate,
			entry.durationMinutes,
			entry.quality,
			entry.bedtime,
			entry.wakeTime,
			entry.wakeUps,
			entry.sleepLatencyMinutes,
			entry.deepSleepMinutes,
			entry.lightSleepMinutes,
			entry.remSleepMinutes,
			entry.source,
			entry.notes
		])
	);

	const dayPropertyRows = await tx
		.select()
		.from(dayProperties)
		.where(eq(dayProperties.userId, userId))
		.orderBy(asc(dayProperties.date));
	await json.field('dayProperties', stripUserId(dayPropertyRows));
	await writeCsv(
		'day-properties.csv',
		['date', 'is_fasting_day', 'notes', 'water_ml', 'activity_calories', 'activity_note'],
		dayPropertyRows.map((day) => [
			day.date,
			day.isFastingDay,
			day.notes,
			day.waterMl,
			day.activityCalories,
			day.activityNote
		])
	);

	const fastingRows = await tx
		.select()
		.from(fastingSessions)
		.where(eq(fastingSessions.userId, userId))
		.orderBy(asc(fastingSessions.startedAt));
	await json.field('fastingSessions', stripUserId(fastingRows));
	await writeCsv(
		'fasting-sessions.csv',
		['id', 'started_at', 'ended_at', 'target_hours'],
		fastingRows.map((fast) => [fast.id, fast.startedAt, fast.endedAt, fast.targetHours])
	);

	const plannedMealRows = await tx
		.select({
			...getTableColumns(plannedMeals),
			name: sql<string>`COALESCE(${plannedMeals.quickName}, ${foods.name}, ${recipes.name})`
		})
		.from(plannedMeals)
		.leftJoin(foods, and(eq(plannedMeals.foodId, foods.id), eq(foods.userId, userId)))
		.leftJoin(recipes, and(eq(plannedMeals.recipeId, recipes.id), eq(recipes.userId, userId)))
		.where(eq(plannedMeals.userId, userId))
		.orderBy(asc(plannedMeals.date), asc(plannedMeals.createdAt));
	await json.field('plannedMeals', stripUserId(plannedMealRows));
	await writeCsv(
		'meal-plan.csv',
		['date', 'meal', 'name', 'servings', 'people', 'cooked_servings'],
		plannedMealRows.map((meal) => [
			meal.date,
			meal.mealType,
			meal.name,
			meal.servings,
			meal.people,
			meal.cookedServings
		])
	);

	const shoppingItemRows = await tx
		.select()
		.from(shoppingItems)
		.where(eq(shoppingItems.userId, userId))
		.orderBy(asc(shoppingItems.createdAt));
	await json.field('shoppingItems', stripUserId(shoppingItemRows));
	await writeCsv(
		'shopping-list.csv',
		['name', 'amount', 'unit', 'count', 'category', 'checked'],
		shoppingItemRows.map((item) => [
			item.name,
			item.amount,
			item.unit,
			item.count,
			item.category,
			item.checked
		])
	);

	const shoppingPrefRows = await tx
		.select()
		.from(shoppingPrefs)
		.where(eq(shoppingPrefs.userId, userId))
		.orderBy(asc(shoppingPrefs.key));
	await json.field('shoppingPrefs', stripUserId(shoppingPrefRows));

	const reminderRows = await tx
		.select()
		.from(reminders)
		.where(eq(reminders.userId, userId))
		.orderBy(asc(reminders.time));
	await json.field('reminders', stripUserId(reminderRows));
	await writeCsv(
		'reminders.csv',
		['kind', 'meal_type', 'time', 'weekdays', 'enabled'],
		reminderRows.map((reminder) => [
			reminder.kind,
			reminder.mealType,
			reminder.time,
			reminder.weekdays.join(';'),
			reminder.enabled
		])
	);

	const trainingSessionIds = await tx
		.select({ id: trainingSessions.id })
		.from(trainingSessions)
		.where(eq(trainingSessions.userId, userId))
		.orderBy(asc(trainingSessions.startedAt), asc(trainingSessions.id));
	const trainingSetsCsv = add('csv/training-sets.csv');
	await trainingSetsCsv.write(toCsv(TRAINING_SET_CSV_HEADERS, []));
	await json.list(
		'trainingSessions',
		pages(trainingSessionIds, async (ids) =>
			stripUserId(
				await tx
					.select()
					.from(trainingSessions)
					.where(and(eq(trainingSessions.userId, userId), inArray(trainingSessions.id, ids)))
			)
		),
		(rows) => trainingSetsCsv.write(csvLines(rows.flatMap(trainingSetCsvRows)))
	);
	await trainingSetsCsv.close();
	await json.field(
		'trainingPlans',
		stripUserId(
			await tx
				.select()
				.from(trainingPlans)
				.where(eq(trainingPlans.userId, userId))
				.orderBy(asc(trainingPlans.name))
		)
	);
	await json.field(
		'trainingGoals',
		stripUserId(
			await tx
				.select()
				.from(trainingGoals)
				.where(eq(trainingGoals.userId, userId))
				.orderBy(asc(trainingGoals.startDate))
		)
	);
	await json.field(
		'trainingExercises',
		stripUserId(
			await tx
				.select()
				.from(trainingExercises)
				.where(eq(trainingExercises.userId, userId))
				.orderBy(asc(trainingExercises.name))
		)
	);
	await json.field(
		'trainingMeasurements',
		stripUserId(
			await tx
				.select()
				.from(trainingMeasurements)
				.where(eq(trainingMeasurements.userId, userId))
				.orderBy(asc(trainingMeasurements.date))
		)
	);

	await json.field(
		'yearRecaps',
		stripUserId(
			await tx
				.select()
				.from(yearRecaps)
				.where(eq(yearRecaps.userId, userId))
				.orderBy(asc(yearRecaps.year))
		)
	);

	const [goals] = stripUserId(
		await tx.select().from(userGoals).where(eq(userGoals.userId, userId))
	);
	await json.field('goals', goals ?? null);
	if (goals) {
		await writeCsv(
			'goals.csv',
			[
				'calorie_goal',
				'protein_goal',
				'carb_goal',
				'fat_goal',
				'fiber_goal',
				'sodium_goal',
				'sugar_goal',
				'target_weight',
				'target_date'
			],
			[
				[
					goals.calorieGoal,
					goals.proteinGoal,
					goals.carbGoal,
					goals.fatGoal,
					goals.fiberGoal,
					goals.sodiumGoal,
					goals.sugarGoal,
					goals.targetWeightKg,
					goals.targetDate
				]
			]
		);
	}

	const [preferences] = stripUserId(
		await tx.select().from(userPreferences).where(eq(userPreferences.userId, userId))
	);
	await json.field('preferences', preferences ?? null);

	const mealTypeRows = await tx
		.select()
		.from(customMealTypes)
		.where(eq(customMealTypes.userId, userId))
		.orderBy(asc(customMealTypes.sortOrder));
	await json.field('customMealTypes', stripUserId(mealTypeRows));
	await writeCsv(
		'meal-types.csv',
		['name', 'sort_order'],
		mealTypeRows.map((mealType) => [mealType.name, mealType.sortOrder])
	);

	await json.field(
		'favoriteMealTimeframes',
		stripUserId(
			await tx
				.select()
				.from(favoriteMealTimeframes)
				.where(eq(favoriteMealTimeframes.userId, userId))
				.orderBy(asc(favoriteMealTimeframes.sortOrder))
		)
	);

	const aiTaskIds = await tx
		.select({ id: aiTasks.id })
		.from(aiTasks)
		.where(eq(aiTasks.userId, userId))
		.orderBy(asc(aiTasks.createdAt), asc(aiTasks.id));
	await json.list(
		'aiTasks',
		pages(aiTaskIds, async (ids) =>
			stripUserId(
				await tx
					.select()
					.from(aiTasks)
					.where(and(eq(aiTasks.userId, userId), inArray(aiTasks.id, ids)))
			)
		),
		(rows) => rows.forEach((task) => noteImages(task.photoUrls))
	);

	// Replies to Claude on processed tasks and Claude's answers, oldest first.
	await json.field(
		'aiTaskMessages',
		await tx
			.select({
				id: claudeTaskMessages.id,
				taskId: claudeTaskMessages.taskId,
				role: claudeTaskMessages.role,
				text: claudeTaskMessages.text,
				outcome: claudeTaskMessages.outcome,
				readAt: claudeTaskMessages.readAt,
				createdAt: claudeTaskMessages.createdAt
			})
			.from(claudeTaskMessages)
			.where(eq(claudeTaskMessages.userId, userId))
			.orderBy(asc(claudeTaskMessages.createdAt))
	);

	// Assistant chat: conversations and their messages in display form.
	await json.field(
		'chatConversations',
		await tx
			.select({
				id: chatConversations.id,
				title: chatConversations.title,
				createdAt: chatConversations.createdAt,
				lastMessageAt: chatConversations.lastMessageAt
			})
			.from(chatConversations)
			.where(eq(chatConversations.userId, userId))
			.orderBy(asc(chatConversations.createdAt))
	);
	const chatMessageIds = await tx
		.select({ id: chatMessages.id })
		.from(chatMessages)
		.where(eq(chatMessages.userId, userId))
		.orderBy(asc(chatMessages.createdAt), asc(chatMessages.id));
	await json.list(
		'chatMessages',
		pages(chatMessageIds, (ids) =>
			tx
				.select({
					id: chatMessages.id,
					conversationId: chatMessages.conversationId,
					role: chatMessages.role,
					status: chatMessages.status,
					reason: chatMessages.reason,
					parts: chatMessages.parts,
					imageUrls: chatMessages.imageUrls,
					createdAt: chatMessages.createdAt
				})
				.from(chatMessages)
				.where(and(eq(chatMessages.userId, userId), inArray(chatMessages.id, ids)))
		),
		(rows) => rows.forEach((message) => noteImages(message.imageUrls))
	);
	// Messages still waiting for the assistant's turn.
	const queuedRows = await tx
		.select({
			id: chatQueuedMessages.id,
			conversationId: chatQueuedMessages.conversationId,
			text: chatQueuedMessages.text,
			imageUrls: chatQueuedMessages.imageUrls,
			holdReason: chatQueuedMessages.holdReason,
			createdAt: chatQueuedMessages.createdAt
		})
		.from(chatQueuedMessages)
		.where(eq(chatQueuedMessages.userId, userId))
		.orderBy(asc(chatQueuedMessages.createdAt), asc(chatQueuedMessages.id));
	queuedRows.forEach((message) => noteImages(message.imageUrls));
	await json.field('chatQueuedMessages', queuedRows);

	await json.close();
	return images;
}

async function readImage(name: string): Promise<Uint8Array | null> {
	try {
		return await readFile(join(UPLOAD_DIR, name));
	} catch (err) {
		// Missing file on disk — skip rather than fail the whole export
		Sentry.captureException(err, { extra: { name } });
		return null;
	}
}

const README = `Bissbilanz data export
======================

bissbilanz.json   Complete export of your data (canonical, machine-readable).
                  Contains every record with IDs and relations intact.
csv/              The same data as spreadsheet-friendly CSV files.
                  food-entries.csv is denormalized: each row carries the food
                  name and the calories/macros computed for that entry.
                  training-sets.csv has one row per set of every workout.
images/           Your uploaded food, recipe, recipe step, meal and chat photos.

All times are ISO 8601 (UTC). CSV files are UTF-8 with BOM, comma-separated.
`;

export function buildAccountExport(userId: string): Promise<ByteStream> {
	return runExclusive(() =>
		writeZipFile(async (add) => {
			const readme = add('README.txt');
			await readme.write(README);
			await readme.close();

			const images = await getDB().transaction((tx) => writeData(tx, userId, add), {
				isolationLevel: 'repeatable read',
				accessMode: 'read only'
			});
			for (const name of images) {
				const content = await readImage(name);
				if (!content) continue;
				// Uploaded images are already-compressed WebP/JPEG
				const entry = add(`images/${name}`, { stored: true });
				await entry.write(content);
				await entry.close();
			}
		})
	);
}
