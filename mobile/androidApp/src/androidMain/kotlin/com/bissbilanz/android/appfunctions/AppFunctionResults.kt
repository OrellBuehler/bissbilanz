package com.bissbilanz.android.appfunctions

import androidx.appfunctions.AppFunctionSerializable
import java.time.Instant
import java.time.LocalDate

/**
 * Eaten grams of one macro against its goal for the day.
 *
 * @property eatenGrams Grams eaten so far.
 * @property goalGrams The day's goal in grams, raised by activity when the user enabled that; null when no goals are set.
 */
@AppFunctionSerializable(isDescribedByKDoc = true)
data class MacroStatus(
    val eatenGrams: Double,
    val goalGrams: Double?,
)

/**
 * One entry in the food diary.
 *
 * @property id The entry's id.
 * @property mealType The meal it belongs to: Breakfast, Lunch, Dinner, Snacks or a custom meal type.
 * @property name The food, recipe or quick entry name.
 * @property servings Number of servings of the food's or recipe's own serving size.
 * @property calories Kilocalories of the whole entry.
 * @property proteinGrams Protein of the whole entry in grams.
 * @property carbsGrams Carbohydrates of the whole entry in grams.
 * @property fatGrams Fat of the whole entry in grams.
 * @property fiberGrams Fiber of the whole entry in grams.
 */
@AppFunctionSerializable(isDescribedByKDoc = true)
data class DiaryEntry(
    val id: String,
    val mealType: String,
    val name: String,
    val servings: Double,
    val calories: Int,
    val proteinGrams: Double,
    val carbsGrams: Double,
    val fatGrams: Double,
    val fiberGrams: Double,
)

/**
 * A fast, running or finished. Times are instants (UTC); say them in the user's local time.
 *
 * @property id The fast's id.
 * @property startedAt When the fast started.
 * @property targetHours The fasting target in hours.
 * @property targetReachedAt When the target is or was reached.
 * @property elapsedMinutes Minutes fasted so far, or in total once finished.
 * @property endedAt When the fast ended; null while it is running.
 * @property reachedTarget Whether the fast has lasted at least the target.
 */
@AppFunctionSerializable(isDescribedByKDoc = true)
data class FastStatus(
    val id: String,
    val startedAt: Instant,
    val targetHours: Int,
    val targetReachedAt: Instant,
    val elapsedMinutes: Int,
    val endedAt: Instant?,
    val reachedTarget: Boolean,
)

/**
 * Today's food diary against the user's goals.
 *
 * @property date The day in the phone's time zone.
 * @property caloriesEaten Kilocalories eaten so far.
 * @property calorieGoal The day's calorie goal, raised by activity when the user enabled that; null when no goals are set.
 * @property caloriesRemaining Calorie goal minus calories eaten, negative when over; null when no goals are set.
 * @property activityBonusCalories Kilocalories the day's activity added to the goal; 0 when none.
 * @property protein Protein eaten and its goal.
 * @property carbs Carbohydrates eaten and their goal.
 * @property fat Fat eaten and its goal.
 * @property fiber Fiber eaten and its goal.
 * @property waterMl Water drunk so far in millilitres.
 * @property waterGoalMl The daily water goal in millilitres.
 * @property entries Every diary entry of the day.
 * @property runningFast The fast in progress; null when the user is not fasting.
 * @property mealTypes The user's meal types, the values mealType accepts: Breakfast, Lunch, Dinner, Snacks and the user's own.
 * @property upToDate False when the phone could not reach the Bissbilanz server just now: the figures are then what this phone last synced and can miss what was logged elsewhere since. Always true without an account.
 */
@AppFunctionSerializable(isDescribedByKDoc = true)
data class DailyStatus(
    val date: LocalDate,
    val caloriesEaten: Int,
    val calorieGoal: Int?,
    val caloriesRemaining: Int?,
    val activityBonusCalories: Int,
    val protein: MacroStatus,
    val carbs: MacroStatus,
    val fat: MacroStatus,
    val fiber: MacroStatus,
    val waterMl: Int,
    val waterGoalMl: Int,
    val entries: List<DiaryEntry>,
    val runningFast: FastStatus?,
    val mealTypes: List<String>,
    val upToDate: Boolean,
)

/**
 * A food or recipe from the user's own database. Nutrition is per serving.
 *
 * @property itemId Identifies the food or recipe, for example to log it.
 * @property type "food" or "recipe".
 * @property name The name.
 * @property brand The brand; null for recipes and unbranded foods.
 * @property serving What one serving is, for example "100 g" or "1 of 4 servings".
 * @property calories Kilocalories per serving.
 * @property proteinGrams Protein per serving in grams.
 * @property carbsGrams Carbohydrates per serving in grams.
 * @property fatGrams Fat per serving in grams.
 * @property fiberGrams Fiber per serving in grams.
 * @property isFavorite Whether the user marked it as a favourite.
 */
@AppFunctionSerializable(isDescribedByKDoc = true)
data class FoodItem(
    val itemId: String,
    val type: String,
    val name: String,
    val brand: String?,
    val serving: String,
    val calories: Int,
    val proteinGrams: Double,
    val carbsGrams: Double,
    val fatGrams: Double,
    val fiberGrams: Double,
    val isFavorite: Boolean,
)

/**
 * Foods and recipes from the user's database.
 *
 * @property items The matches, best first.
 */
@AppFunctionSerializable(isDescribedByKDoc = true)
data class FoodSearchResult(
    val items: List<FoodItem>,
)

/**
 * The outcome of logging a food or recipe.
 *
 * @property logged True when an entry was written. False when no single item has exactly the requested name; then nothing was written.
 * @property entry The written entry; null when nothing was logged.
 * @property candidates The closest matches when nothing was logged, best first; empty when an entry was written.
 * @property dailyStatus Today's diary after logging; null when nothing was logged.
 */
@AppFunctionSerializable(isDescribedByKDoc = true)
data class LogFoodResult(
    val logged: Boolean,
    val entry: DiaryEntry?,
    val candidates: List<FoodItem>,
    val dailyStatus: DailyStatus?,
)

/**
 * A quick entry that was written.
 *
 * @property entry The written entry.
 * @property dailyStatus Today's diary after logging.
 */
@AppFunctionSerializable(isDescribedByKDoc = true)
data class QuickLogResult(
    val entry: DiaryEntry,
    val dailyStatus: DailyStatus,
)

/**
 * Today's water after a change.
 *
 * @property date The day in the phone's time zone.
 * @property changeMl Millilitres actually added (negative when removed) after keeping the total between 0 and 20000.
 * @property waterMl Water drunk today in millilitres.
 * @property waterGoalMl The daily water goal in millilitres.
 */
@AppFunctionSerializable(isDescribedByKDoc = true)
data class WaterResult(
    val date: LocalDate,
    val changeMl: Int,
    val waterMl: Int,
    val waterGoalMl: Int,
)

/**
 * A weight entry that was written.
 *
 * @property id The weight entry's id.
 * @property date The day in the phone's time zone.
 * @property weightKg The weight in kilograms.
 */
@AppFunctionSerializable(isDescribedByKDoc = true)
data class WeightResult(
    val id: String,
    val date: LocalDate,
    val weightKg: Double,
)
