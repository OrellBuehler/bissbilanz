import { listEntriesByDate } from '$lib/server/entries';
import { getGoals } from '$lib/server/goals';
import { getDayProperties } from '$lib/server/day-properties';
import { getPreferences, getUserTimeZone } from '$lib/server/preferences';
import { getLatestWeight } from '$lib/server/weight';
import { formatDailyStatus } from '$lib/server/mcp/format';
import { todayInTimeZone } from '$lib/utils/dates';

// The widget shows the whole day, so every entry counts, not the first page.
const MAX_DAY_ENTRIES = 1000;

/**
 * What the home screen widgets draw: the day's totals against its
 * (activity-adjusted) goals, calories per meal and the latest weight.
 * `date` is the device's day; without one the user's own today.
 */
export async function getWidgetSummary(userId: string, date?: string) {
	const day = date ?? todayInTimeZone(await getUserTimeZone(userId));
	const [{ items: entries }, goals, dayProperties, preferences, weight] = await Promise.all([
		listEntriesByDate(userId, day, { limit: MAX_DAY_ENTRIES }),
		getGoals(userId),
		getDayProperties(userId, day),
		getPreferences(userId),
		getLatestWeight(userId)
	]);
	const status = formatDailyStatus({ entries, goals, dayProperties, preferences });
	const { calories, protein, carbs, fat, fiber } = status.totals;
	return {
		date: day,
		totals: { calories, protein, carbs, fat, fiber },
		goals: status.goals
			? {
					calorieGoal: status.goals.calorieGoal,
					proteinGoal: status.goals.proteinGoal,
					carbGoal: status.goals.carbGoal,
					fatGoal: status.goals.fatGoal,
					fiberGoal: status.goals.fiberGoal
				}
			: null,
		meals: Object.entries(status.byMeal).map(([mealType, meal]) => ({
			mealType,
			calories: meal.calories
		})),
		latestWeight: weight ? { weightKg: weight.weightKg, entryDate: weight.entryDate } : null
	};
}
