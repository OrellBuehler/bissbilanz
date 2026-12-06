import type { Goals } from '$lib/utils/insights';

export type ActivityAdjustmentOptions = {
	enabled: boolean;
	creditPercent: number;
};

export type ActivityAdjustedGoals<T> = T & { activityBonus: number };

/**
 * Raises calorieGoal (and the other macro goals proportionally) by a share of
 * the day's activityCalories. The bonus is rounded to whole kcal and has no
 * cap; the scaled macro goals are rounded to whole grams. When the bonus is
 * zero (switched off, no or negative activity, 0 % credit, a share that rounds
 * to nothing, no calorie goal) the goals come back exactly as they were, so a
 * fractional macro goal is never rounded on a day nothing was added. Fields
 * outside the 5 macro goals (sodium, sugar, targetWeight, ...) pass through
 * unchanged. Pinned by tests/fixtures/shared/goal-rules.json for web, Kotlin
 * and Swift.
 */
export function adjustGoalsForActivity<T extends Goals>(
	goals: T | null,
	activityCalories: number | null | undefined,
	{ enabled, creditPercent }: ActivityAdjustmentOptions
): ActivityAdjustedGoals<T> | null {
	if (!goals) return null;

	const calories = activityCalories ?? 0;
	const bonus =
		enabled && calories > 0 && goals.calorieGoal > 0
			? Math.round((calories * creditPercent) / 100)
			: 0;
	if (bonus <= 0) return { ...goals, activityBonus: 0 };

	const factor = (goals.calorieGoal + bonus) / goals.calorieGoal;

	return {
		...goals,
		calorieGoal: goals.calorieGoal + bonus,
		proteinGoal: Math.round(goals.proteinGoal * factor),
		carbGoal: Math.round(goals.carbGoal * factor),
		fatGoal: Math.round(goals.fatGoal * factor),
		fiberGoal: Math.round(goals.fiberGoal * factor),
		activityBonus: bonus
	};
}

/** The adjustment settings from the user's preferences, off until they load. */
export function activityAdjustmentOptions(
	preferences:
		| { activityGoalAdjustment?: boolean | null; activityCreditPercent?: number | null }
		| null
		| undefined
): ActivityAdjustmentOptions {
	return {
		enabled: preferences?.activityGoalAdjustment ?? false,
		creditPercent: preferences?.activityCreditPercent ?? 100
	};
}

/**
 * A day's calorie goal raised by its activity, by the same rule as
 * adjustGoalsForActivity, for screens that judge a day by calories alone (the
 * calendars). Null without a calorie goal.
 */
export function adjustCalorieGoalForActivity(
	calorieGoal: number | null | undefined,
	activityCalories: number | null | undefined,
	options: ActivityAdjustmentOptions
): number | null {
	if (calorieGoal == null) return null;
	const goals = { calorieGoal, proteinGoal: 0, carbGoal: 0, fatGoal: 0, fiberGoal: 0 };
	return adjustGoalsForActivity(goals, activityCalories, options)?.calorieGoal ?? null;
}
