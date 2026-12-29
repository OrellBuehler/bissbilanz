import { listEntriesByDateRange } from '$lib/server/entries';
import { averageTotals } from '$lib/utils/stats';
import {
	emptyTotals,
	addTotals,
	calculateEntryMacros,
	roundTotals,
	scaleTotals,
	type MacroTotals
} from '$lib/utils/nutrition';
import { todayInTimeZone, shiftDate } from '$lib/utils/dates';
import { getUserTimeZone } from '$lib/server/preferences';
import { getDB, foodEntries } from '$lib/server/db';
import { and, eq, gte, sql } from 'drizzle-orm';
import { getDayPropertiesRange, getFastingDays, getNotedDays } from '$lib/server/day-properties';
import { ApiError } from '$lib/server/errors';
import { listFastingSessions } from '$lib/server/fasting';
import { fastLocalDates } from '$lib/utils/fasting';
import type { TopFoodsSort } from '$lib/server/validation/stats';
import type { CalendarDay } from '$lib/utils/insights';
import type { FastingSessionRow } from '$lib/server/fasting';

export type { CalendarDay };
export type CalendarStats = { days: Record<string, CalendarDay>; notedDates: string[] };

const groupEntriesByDateWithFasting = (
	entries: Array<{
		date: string;
		servings: number;
		calories: number | null;
		protein: number | null;
		carbs: number | null;
		fat: number | null;
		fiber: number | null;
	}>,
	fastingDays: Set<string>
): MacroTotals[] => {
	const groups: Record<string, MacroTotals> = {};
	for (const entry of entries) {
		if (!groups[entry.date]) {
			groups[entry.date] = emptyTotals();
		}
		groups[entry.date] = addTotals(groups[entry.date], calculateEntryMacros(entry));
	}
	for (const fastingDate of fastingDays) {
		if (!groups[fastingDate]) {
			groups[fastingDate] = emptyTotals();
		}
	}
	return Object.values(groups);
};

type EntryRow = Array<{
	date: string;
	servings: number;
	calories: number | null;
	protein: number | null;
	carbs: number | null;
	fat: number | null;
	fiber: number | null;
}>;

export const computeAverages = (entries: EntryRow, fastingDays: Set<string>) => {
	const dailyTotals = groupEntriesByDateWithFasting(entries, fastingDays);
	return averageTotals(dailyTotals);
};

export const computeDailyBreakdown = (
	entries: EntryRow,
	startDate: string,
	endDate: string
): Array<{ date: string } & MacroTotals> => {
	const groups: Record<string, MacroTotals> = {};
	for (const entry of entries) {
		if (!groups[entry.date]) groups[entry.date] = emptyTotals();
		groups[entry.date] = addTotals(groups[entry.date], calculateEntryMacros(entry));
	}
	const result: Array<{ date: string } & MacroTotals> = [];
	const current = new Date(startDate + 'T00:00:00Z');
	const end = new Date(endDate + 'T00:00:00Z');
	while (current <= end) {
		const dateStr = current.toISOString().split('T')[0];
		result.push({ date: dateStr, ...roundTotals(groups[dateStr] ?? emptyTotals()) });
		current.setUTCDate(current.getUTCDate() + 1);
	}
	return result;
};

export const computeCalendarDays = (entries: EntryRow): Record<string, CalendarDay> => {
	const days: Record<string, CalendarDay> = {};
	for (const entry of entries) {
		if (!days[entry.date]) {
			days[entry.date] = { calories: 0, hasEntries: true };
		}
		const macros = calculateEntryMacros(entry);
		days[entry.date].calories += macros.calories;
	}
	for (const date of Object.keys(days)) {
		days[date].calories = Math.round(days[date].calories);
	}
	return days;
};

export const getWeeklyStats = async (userId: string) => {
	const endDate = todayInTimeZone(await getUserTimeZone(userId));
	const startDate = shiftDate(endDate, -6);
	const [entries, fastingDaySet] = await Promise.all([
		listEntriesByDateRange(userId, startDate, endDate),
		getFastingDays(userId, startDate, endDate)
	]);
	return computeAverages(entries, fastingDaySet);
};

export const getMonthlyStats = async (userId: string) => {
	const endDate = todayInTimeZone(await getUserTimeZone(userId));
	const startDate = shiftDate(endDate, -29);
	const [entries, fastingDaySet] = await Promise.all([
		listEntriesByDateRange(userId, startDate, endDate),
		getFastingDays(userId, startDate, endDate)
	]);
	return computeAverages(entries, fastingDaySet);
};

export const getMealBreakdown = async (
	userId: string,
	startDate: string,
	endDate: string
): Promise<Array<{ mealType: string } & MacroTotals>> => {
	const entries = await listEntriesByDateRange(userId, startDate, endDate);
	const groups: Record<string, MacroTotals> = Object.create(null);
	for (const entry of entries) {
		const key = entry.mealType;
		if (!groups[key]) groups[key] = emptyTotals();
		groups[key] = addTotals(groups[key], calculateEntryMacros(entry));
	}
	const order = ['Breakfast', 'Lunch', 'Dinner', 'Snacks'];
	return Object.entries(groups)
		.map(([mealType, totals]) => ({ mealType, ...roundTotals(totals) }))
		.sort((a, b) => {
			const ai = order.indexOf(a.mealType);
			const bi = order.indexOf(b.mealType);
			if (ai !== -1 && bi !== -1) return ai - bi;
			if (ai !== -1) return -1;
			if (bi !== -1) return 1;
			return a.mealType.localeCompare(b.mealType);
		});
};

/**
 * Flags the local dates a completed fast covers. A fast that started before the
 * range still marks the days it reaches into, and a fasting-only day (no food
 * logged) gets an entry of its own so the heatmap can show the marker.
 */
export const markFastDays = (
	days: Record<string, CalendarDay>,
	fasts: FastingSessionRow[],
	timeZone: string
): Record<string, CalendarDay> => {
	for (const fast of fasts) {
		const dates = fastLocalDates(
			{
				id: fast.id,
				startedAt: fast.startedAt.toISOString(),
				endedAt: fast.endedAt.toISOString(),
				targetHours: fast.targetHours
			},
			timeZone
		);
		for (const date of dates) {
			const day = days[date];
			if (day) day.hasFast = true;
			else days[date] = { calories: 0, hasEntries: false, hasFast: true };
		}
	}
	return days;
};

/**
 * Adds each listed day's recorded activity calories, so a client can judge the
 * day against its activity-adjusted goal ($lib/utils/activity-goals.ts) the way
 * Today and the adherence insight do. Days without entries or a fast are not
 * added: the calendar only lists those.
 */
export const attachActivityCalories = (
	days: Record<string, CalendarDay>,
	dayProps: Array<{ date: string; activityCalories: number | null }>
): Record<string, CalendarDay> => {
	for (const { date, activityCalories } of dayProps) {
		const day = days[date];
		if (day && activityCalories != null) day.activityCalories = activityCalories;
	}
	return days;
};

/**
 * Fasts that can reach into [startDate, endDate]. The lower bound is pulled back
 * a week because a fast is filtered by its start instant but marks every day it
 * runs through.
 */
export const listFastsTouchingRange = async (userId: string, startDate: string, endDate: string) =>
	listFastingSessions(userId, {
		from: `${shiftDate(startDate, -8)}T00:00:00Z`,
		to: `${shiftDate(endDate, 1)}T00:00:00Z`,
		limit: 500
	});

export const getCalendarStats = async (
	userId: string,
	year: number,
	month: number
): Promise<CalendarStats> => {
	if (year < 1) throw new ApiError(400, 'Invalid month');
	const isoMonth = `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}`;
	const startDate = `${isoMonth}-01`;
	const lastDay = new Date(year, month + 1, 0).getDate();
	const endDate = `${isoMonth}-${String(lastDay).padStart(2, '0')}`;
	const [entries, fasts, timeZone, notedDates, dayProps] = await Promise.all([
		listEntriesByDateRange(userId, startDate, endDate),
		listFastsTouchingRange(userId, startDate, endDate),
		getUserTimeZone(userId),
		getNotedDays(userId, startDate, endDate),
		getDayPropertiesRange(userId, startDate, endDate)
	]);
	const days = markFastDays(computeCalendarDays(entries), fasts, timeZone);
	for (const date of Object.keys(days)) {
		if (date < startDate || date > endDate) delete days[date];
	}
	return { days: attachActivityCalories(days, dayProps), notedDates };
};

export const getDailyBreakdown = async (
	userId: string,
	startDate: string,
	endDate: string
): Promise<Array<{ date: string } & MacroTotals>> => {
	const entries = await listEntriesByDateRange(userId, startDate, endDate);
	return computeDailyBreakdown(entries, startDate, endDate);
};

export const getStreaks = async (userId: string) => {
	const todayStr = todayInTimeZone(await getUserTimeZone(userId));
	const db = getDB();
	const rows = await db
		.selectDistinct({ date: foodEntries.date })
		.from(foodEntries)
		.where(and(eq(foodEntries.userId, userId), gte(foodEntries.date, shiftDate(todayStr, -730))))
		.orderBy(sql`${foodEntries.date} desc`);

	if (rows.length === 0) {
		return { currentStreak: 0, longestStreak: 0 };
	}

	const dates = rows.map((r) => r.date);

	const yesterdayStr = shiftDate(todayStr, -1);

	let currentStreak = 0;
	if (dates[0] === todayStr || dates[0] === yesterdayStr) {
		let expected = dates[0] === todayStr ? todayStr : yesterdayStr;
		for (const d of dates) {
			if (d === expected) {
				currentStreak++;
				expected = shiftDate(expected, -1);
			} else if (d < expected) {
				break;
			}
		}
	}

	let longestStreak = 1;
	let run = 1;
	for (let i = 1; i < dates.length; i++) {
		if (dates[i] === shiftDate(dates[i - 1], -1)) {
			run++;
			if (run > longestStreak) longestStreak = run;
		} else {
			run = 1;
		}
	}

	return { currentStreak, longestStreak };
};

export const getTopFoods = async (
	userId: string,
	days: number,
	limit: number,
	sort: TopFoodsSort = 'count'
): Promise<
	Array<{
		foodId: string | null;
		recipeId: string | null;
		foodName: string;
		count: number;
		calories: number;
		protein: number;
		carbs: number;
		fat: number;
		fiber: number;
	}>
> => {
	const endDate = todayInTimeZone(await getUserTimeZone(userId));
	const startDate = shiftDate(endDate, -(days - 1));
	// How often something was logged is about foods, so supplements stay out of it. What a macro
	// came from is not: a shake logged as a supplement still brought its protein.
	const entries = await listEntriesByDateRange(userId, startDate, endDate, {
		eatenOnly: sort === 'count'
	});

	const groups: Record<
		string,
		{
			foodName: string;
			foodId: string | null;
			recipeId: string | null;
			count: number;
			totalMacros: MacroTotals;
		}
	> = {};
	for (const entry of entries) {
		const key =
			entry.foodId ??
			(entry.recipeId ? `recipe:${entry.recipeId}` : `quick:${entry.foodName ?? 'unknown'}`);
		if (!groups[key]) {
			groups[key] = {
				foodName: entry.foodName ?? 'Unknown',
				foodId: entry.foodId,
				recipeId: entry.recipeId,
				count: 0,
				totalMacros: emptyTotals()
			};
		}
		groups[key].count++;
		groups[key].totalMacros = addTotals(groups[key].totalMacros, calculateEntryMacros(entry));
	}

	return Object.values(groups)
		.sort((a, b) =>
			sort === 'count' ? b.count - a.count : b.totalMacros[sort] - a.totalMacros[sort]
		)
		.filter((g) => sort === 'count' || g.totalMacros[sort] > 0)
		.slice(0, limit)
		.map((g) => ({
			foodId: g.foodId,
			recipeId: g.recipeId,
			foodName: g.foodName,
			count: g.count,
			...roundTotals(scaleTotals(g.totalMacros, 1 / g.count))
		}));
};
