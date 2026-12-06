import { entryService } from '$lib/services/entry-service.svelte';
import { dayPropertiesService } from '$lib/services/day-properties-service.svelte';
import { sumEntries } from '$lib/utils/nutrition';
import { activityAdjustmentOptions, adjustCalorieGoalForActivity } from '$lib/utils/activity-goals';

type DayEntry = Parameters<typeof sumEntries>[0][number];

/**
 * Pulls what the sheet shows for the day it logs to: the day's entries and its
 * properties, whose activity raises the day's goal. Every way of picking the
 * day goes through here, so "leaves N" never falls back to the base goal.
 */
export function refreshLogFoodDay(date: string) {
	void entryService.refresh(date);
	void dayPropertiesService.refresh(date);
}

/**
 * The kcal the day leaves against its goal, raised by its activity when that
 * is switched on, so "leaves 120" agrees with the budget Today shows. Null
 * without a goal.
 */
export function remainingKcalForDay(
	calorieGoal: number | null | undefined,
	activityCalories: number | null | undefined,
	preferences: Parameters<typeof activityAdjustmentOptions>[0],
	entries: DayEntry[]
): number | null {
	const goal = adjustCalorieGoalForActivity(
		calorieGoal,
		activityCalories,
		activityAdjustmentOptions(preferences)
	);
	if (!goal) return null;
	return goal - sumEntries(entries).calories;
}
