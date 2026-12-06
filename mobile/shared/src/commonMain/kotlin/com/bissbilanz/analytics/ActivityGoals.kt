package com.bissbilanz.analytics

import com.bissbilanz.model.Goals
import kotlin.math.roundToInt

/** [goals] with its macro targets raised by [activityBonus] kcal worth of workout credit. */
data class ActivityAdjustedGoals(
    val goals: Goals,
    val activityBonus: Int,
)

/**
 * Raises calorieGoal (and the other macro goals proportionally) by a share of
 * the day's activity calories. Mirrors the web's adjustGoalsForActivity
 * (src/lib/utils/activity-goals.ts) field for field, including its rounding:
 * a whole-kcal bonus without a cap, macro goals rounded to whole grams, and
 * the goals returned untouched whenever the bonus is zero. Fields outside the
 * 5 macro goals (sodium, sugar, targetWeight, ...) pass through unchanged.
 * Pinned by tests/fixtures/shared/goal-rules.json.
 */
fun adjustGoalsForActivity(
    goals: Goals?,
    activityCalories: Int?,
    enabled: Boolean,
    creditPercent: Int,
): ActivityAdjustedGoals? {
    if (goals == null) return null

    val calories = activityCalories ?: 0
    val bonus =
        if (enabled && calories > 0 && goals.calorieGoal > 0) {
            ((calories * creditPercent) / 100.0).roundToInt()
        } else {
            0
        }
    if (bonus <= 0) return ActivityAdjustedGoals(goals = goals, activityBonus = 0)

    val factor = (goals.calorieGoal + bonus) / goals.calorieGoal

    return ActivityAdjustedGoals(
        goals =
            goals.copy(
                calorieGoal = goals.calorieGoal + bonus,
                proteinGoal = (goals.proteinGoal * factor).roundToInt().toDouble(),
                carbGoal = (goals.carbGoal * factor).roundToInt().toDouble(),
                fatGoal = (goals.fatGoal * factor).roundToInt().toDouble(),
                fiberGoal = (goals.fiberGoal * factor).roundToInt().toDouble(),
            ),
        activityBonus = bonus,
    )
}

/**
 * A day's calorie goal raised by its activity, by the same rule as [adjustGoalsForActivity],
 * for screens that judge a day by calories alone (the calendars). Null without a goal.
 */
fun adjustCalorieGoalForActivity(
    calorieGoal: Double?,
    activityCalories: Int?,
    enabled: Boolean,
    creditPercent: Int,
): Double? {
    if (calorieGoal == null) return null
    val goals = Goals(calorieGoal = calorieGoal, proteinGoal = 0.0, carbGoal = 0.0, fatGoal = 0.0, fiberGoal = 0.0)
    return adjustGoalsForActivity(goals, activityCalories, enabled, creditPercent)?.goals?.calorieGoal
}
