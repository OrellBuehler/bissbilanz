import {
	adjustCalorieGoalForActivity,
	type ActivityAdjustmentOptions
} from '$lib/utils/activity-goals';

/** How a logged day compared with the calorie goal: the thin bar under its number. */
export type DayStatus = 'on-target' | 'over' | 'logged';

/** Within 10 % of the goal either way is on target, above that is over (as on mobile). */
export const dayStatusFor = (calories: number, goal: number | null | undefined): DayStatus => {
	if (!goal || goal <= 0) return 'logged';
	const ratio = calories / goal;
	if (Math.abs(1 - ratio) <= 0.1) return 'on-target';
	if (ratio > 1.1) return 'over';
	return 'logged';
};

/**
 * Every logged day's status against its own goal: the calorie goal raised by
 * the day's activity, the budget Today showed that day.
 */
export function calendarDayStatuses(
	days: Record<string, { calories: number; hasEntries: boolean; activityCalories?: number }>,
	calorieGoal: number | null | undefined,
	activity: ActivityAdjustmentOptions
): Record<string, DayStatus> {
	const status: Record<string, DayStatus> = {};
	for (const [date, day] of Object.entries(days)) {
		if (!day.hasEntries) continue;
		status[date] = dayStatusFor(
			day.calories,
			adjustCalorieGoalForActivity(calorieGoal, day.activityCalories, activity)
		);
	}
	return status;
}
