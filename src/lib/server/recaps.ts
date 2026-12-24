import * as Sentry from '@sentry/sveltekit';
import { and, asc, countDistinct, desc, eq, gte, isNull, lt, lte, ne, or, sql } from 'drizzle-orm';
import { getDB } from '$lib/server/db';
import { entryMacroColumns } from '$lib/server/entries';
import { getUserTimeZone } from '$lib/server/preferences';
import { buildRecipeMacrosCte } from '$lib/server/recipe-macros';
import {
	dayProperties,
	fastingSessions,
	foodEntries,
	foods,
	recipes,
	sleepEntries,
	supplements,
	userPreferences,
	weightEntries,
	yearRecaps
} from '$lib/server/schema';
import { FIRST_RECAP_YEAR, isRecapSettled, isRecapUnlocked } from '$lib/recap/availability';
import { buildRecap } from '$lib/recap/build';
import type { RecapInput } from '$lib/recap/input';
import { MIN_LOGGED_DAYS } from '$lib/recap/relevance';
import type { Recap } from '$lib/recap/types';
import { todayInTimeZone } from '$lib/utils/dates';

type Viewer = { id: string; isAdmin?: boolean };

export type RecapResult = {
	year: number;
	preview: boolean;
	finalized: boolean;
	recap: Recap;
	shareItems: string[] | null;
};

const DEFAULT_WATER_GOAL_ML = 2000;
const DAY_MS = 86_400_000;

// Deleting a supplement clears `supplementId` on its past entries; its backing food keeps the kind.
const isEaten = () =>
	and(isNull(foodEntries.supplementId), or(isNull(foods.id), ne(foods.kind, 'supplement')));

const foodKey = (row: { foodId: string | null; recipeId: string | null; name: string | null }) =>
	row.foodId
		? `food:${row.foodId}`
		: row.recipeId
			? `recipe:${row.recipeId}`
			: row.name
				? `quick:${row.name.trim().toLowerCase()}`
				: null;

export const gatherRecapInput = async (
	userId: string,
	year: number,
	timeZone: string
): Promise<RecapInput> => {
	const db = getDB();
	const from = `${year}-01-01`;
	const to = `${year}-12-31`;
	const rm = buildRecipeMacrosCte(db, userId);

	const [entryRows, earlierRows, earlierDays, weights, sleep, water, fasts, preferences] =
		await Promise.all([
			db
				.with(rm)
				.select({
					date: foodEntries.date,
					meal: foodEntries.mealType,
					foodId: foodEntries.foodId,
					recipeId: foodEntries.recipeId,
					supplementId: foodEntries.supplementId,
					supplementName: supplements.name,
					foodKind: foods.kind,
					servings: foodEntries.servings,
					eatenAt: foodEntries.eatenAt,
					...entryMacroColumns(rm)
				})
				.from(foodEntries)
				.leftJoin(foods, and(eq(foodEntries.foodId, foods.id), eq(foods.userId, userId)))
				.leftJoin(recipes, and(eq(foodEntries.recipeId, recipes.id), eq(recipes.userId, userId)))
				.leftJoin(
					supplements,
					and(eq(foodEntries.supplementId, supplements.id), eq(supplements.userId, userId))
				)
				.leftJoin(rm, eq(rm.recipeId, foodEntries.recipeId))
				.where(
					and(
						eq(foodEntries.userId, userId),
						gte(foodEntries.date, from),
						lte(foodEntries.date, to)
					)
				)
				.orderBy(asc(foodEntries.date), asc(foodEntries.createdAt), asc(foodEntries.id)),
			db
				.selectDistinct({ foodId: foodEntries.foodId, recipeId: foodEntries.recipeId })
				.from(foodEntries)
				.where(and(eq(foodEntries.userId, userId), lt(foodEntries.date, from))),
			db
				.select({ days: countDistinct(foodEntries.date) })
				.from(foodEntries)
				.leftJoin(foods, and(eq(foodEntries.foodId, foods.id), eq(foods.userId, userId)))
				.where(and(eq(foodEntries.userId, userId), lt(foodEntries.date, from), isEaten())),
			db
				.select({ date: weightEntries.entryDate, kg: weightEntries.weightKg })
				.from(weightEntries)
				.where(
					and(
						eq(weightEntries.userId, userId),
						gte(weightEntries.entryDate, from),
						lte(weightEntries.entryDate, to)
					)
				)
				.orderBy(asc(weightEntries.entryDate), asc(weightEntries.loggedAt)),
			db
				.select({
					date: sleepEntries.entryDate,
					minutes: sleepEntries.durationMinutes,
					bedtime: sleepEntries.bedtime,
					wakeTime: sleepEntries.wakeTime
				})
				.from(sleepEntries)
				.where(
					and(
						eq(sleepEntries.userId, userId),
						gte(sleepEntries.entryDate, from),
						lte(sleepEntries.entryDate, to)
					)
				)
				.orderBy(asc(sleepEntries.entryDate)),
			db
				.select({ date: dayProperties.date, ml: dayProperties.waterMl })
				.from(dayProperties)
				.where(
					and(
						eq(dayProperties.userId, userId),
						gte(dayProperties.date, from),
						lte(dayProperties.date, to)
					)
				)
				.orderBy(asc(dayProperties.date)),
			db
				.select({ startedAt: fastingSessions.startedAt, endedAt: fastingSessions.endedAt })
				.from(fastingSessions)
				.where(
					and(
						eq(fastingSessions.userId, userId),
						gte(fastingSessions.endedAt, new Date(Date.parse(`${from}T00:00:00Z`) - DAY_MS)),
						lte(fastingSessions.endedAt, new Date(Date.parse(`${to}T00:00:00Z`) + 2 * DAY_MS))
					)
				)
				.orderBy(asc(fastingSessions.endedAt)),
			db
				.select({ waterGoalMl: userPreferences.waterGoalMl })
				.from(userPreferences)
				.where(eq(userPreferences.userId, userId))
		]);

	const taken = new Map<string, { date: string; name: string }>();
	for (const row of entryRows)
		if (row.supplementId && row.supplementName)
			taken.set(`${row.date}|${row.supplementId}`, { date: row.date, name: row.supplementName });

	return {
		year,
		timeZone,
		waterGoalMl: preferences[0]?.waterGoalMl ?? DEFAULT_WATER_GOAL_ML,
		earlier: {
			days: earlierDays[0]?.days ?? 0,
			foods: earlierRows.map((row) => foodKey({ ...row, name: null })).filter((key) => key !== null)
		},
		entries: entryRows.map((row) => ({
			date: row.date,
			meal: row.meal,
			food: foodKey({ ...row, name: row.foodName }),
			name: row.foodName,
			calories: row.calories * row.servings,
			protein: row.protein * row.servings,
			carbs: row.carbs * row.servings,
			fat: row.fat * row.servings,
			fiber: row.fiber * row.servings,
			eatenAt: row.eatenAt?.toISOString() ?? null,
			supplement: row.supplementId !== null || row.foodKind === 'supplement'
		})),
		weights: lastPerDay(weights),
		sleep: lastPerDay(sleep).map((row) => ({
			date: row.date,
			minutes: row.minutes,
			bedtime: row.bedtime?.toISOString() ?? null,
			wakeTime: row.wakeTime?.toISOString() ?? null
		})),
		supplements: [...taken.values()],
		water: water.flatMap((row) => (row.ml ? [{ date: row.date, ml: row.ml }] : [])),
		fasts: fasts.map((row) => ({
			startedAt: row.startedAt.toISOString(),
			endedAt: row.endedAt.toISOString()
		}))
	};
};

const lastPerDay = <T extends { date: string }>(rows: T[]): T[] => [
	...new Map(rows.map((row) => [row.date, row])).values()
];

const yearOf = (day: string) => Number(day.slice(0, 4));

const previewYear = (viewer: Viewer, today: string): number | null => {
	const year = yearOf(today);
	return viewer.isAdmin && year >= FIRST_RECAP_YEAR && !isRecapUnlocked(year, today) ? year : null;
};

export const listRecaps = async (viewer: Viewer): Promise<{ year: number; preview: boolean }[]> => {
	const db = getDB();
	const today = todayInTimeZone(await getUserTimeZone(viewer.id));
	const preview = previewYear(viewer, today);
	const yearColumn = sql<number>`EXTRACT(YEAR FROM ${foodEntries.date})::int`;
	const [stored, logged] = await Promise.all([
		db.select({ year: yearRecaps.year }).from(yearRecaps).where(eq(yearRecaps.userId, viewer.id)),
		db
			.select({ year: yearColumn, days: countDistinct(foodEntries.date) })
			.from(foodEntries)
			.leftJoin(foods, and(eq(foodEntries.foodId, foods.id), eq(foods.userId, viewer.id)))
			.where(
				and(
					eq(foodEntries.userId, viewer.id),
					isEaten(),
					gte(foodEntries.date, `${FIRST_RECAP_YEAR}-01-01`)
				)
			)
			.groupBy(yearColumn)
	]);
	const years = new Set(stored.map((row) => row.year));
	for (const row of logged)
		if (row.days >= MIN_LOGGED_DAYS && (isRecapUnlocked(row.year, today) || row.year === preview))
			years.add(row.year);
	return [...years].sort((a, b) => b - a).map((year) => ({ year, preview: year === preview }));
};

const previousShareItems = async (userId: string, year: number): Promise<string[] | null> => {
	const [row] = await getDB()
		.select({ shareItems: yearRecaps.shareItems })
		.from(yearRecaps)
		.where(and(eq(yearRecaps.userId, userId), lt(yearRecaps.year, year)))
		.orderBy(desc(yearRecaps.year))
		.limit(1);
	return row?.shareItems ?? null;
};

export const getRecap = async (viewer: Viewer, year: number): Promise<RecapResult | null> => {
	const db = getDB();
	const timeZone = await getUserTimeZone(viewer.id);
	const today = todayInTimeZone(timeZone);

	if (previewYear(viewer, today) === year) {
		const recap = buildRecap(await gatherRecapInput(viewer.id, year, timeZone));
		return (
			recap && {
				year,
				preview: true,
				finalized: false,
				recap,
				shareItems: await previousShareItems(viewer.id, year)
			}
		);
	}

	const [stored] = await db
		.select()
		.from(yearRecaps)
		.where(and(eq(yearRecaps.userId, viewer.id), eq(yearRecaps.year, year)));
	const asResult = (row: typeof yearRecaps.$inferSelect): RecapResult => ({
		year,
		preview: false,
		finalized: row.finalizedAt !== null,
		recap: row.data,
		shareItems: row.shareItems
	});
	if (stored?.finalizedAt) return asResult(stored);
	if (!isRecapUnlocked(year, today)) return stored ? asResult(stored) : null;

	let recap: Recap | null;
	try {
		recap = buildRecap(await gatherRecapInput(viewer.id, year, timeZone));
	} catch (error) {
		if (!stored) throw error;
		Sentry.captureException(error);
		return asResult(stored);
	}
	if (!recap) return stored ? asResult(stored) : null;

	const values = {
		version: recap.version,
		data: recap,
		finalizedAt: isRecapSettled(year, today) ? new Date() : null,
		updatedAt: new Date()
	};
	const [row] = await db
		.insert(yearRecaps)
		.values({
			userId: viewer.id,
			year,
			shareItems: await previousShareItems(viewer.id, year),
			...values
		})
		.onConflictDoUpdate({
			target: [yearRecaps.userId, yearRecaps.year],
			set: values,
			setWhere: isNull(yearRecaps.finalizedAt)
		})
		.returning();
	if (row) return asResult(row);
	const [finalized] = await db
		.select()
		.from(yearRecaps)
		.where(and(eq(yearRecaps.userId, viewer.id), eq(yearRecaps.year, year)));
	return finalized ? asResult(finalized) : null;
};

export const updateRecapShare = async (
	userId: string,
	year: number,
	shareItems: string[]
): Promise<string[] | null> => {
	const [row] = await getDB()
		.update(yearRecaps)
		.set({ shareItems })
		.where(and(eq(yearRecaps.userId, userId), eq(yearRecaps.year, year)))
		.returning({ shareItems: yearRecaps.shareItems });
	return row?.shareItems ?? null;
};
