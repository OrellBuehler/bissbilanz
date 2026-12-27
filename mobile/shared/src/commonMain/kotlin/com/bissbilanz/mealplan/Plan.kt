package com.bissbilanz.mealplan

import com.bissbilanz.analytics.shiftDate
import kotlinx.datetime.LocalDate
import kotlinx.datetime.isoDayNumber
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.pow

/** How many days after cooking the rest of a dish is offered again. */
const val LEFTOVER_DAYS = 3

/** JavaScript's `Math.round`, so every platform rounds like the server. */
internal fun jsRound(value: Double): Double = floor(value + 0.5)

internal fun roundTo(
    value: Double,
    decimals: Int,
): Double = jsRound(value * 10.0.pow(decimals)) / 10.0.pow(decimals)

private fun epochDay(date: String): Long = LocalDate.parse(date).toEpochDays().toLong()

/** The Monday of the week a day is in. */
fun weekStart(date: String): String = shiftDate(date, 1 - LocalDate.parse(date).dayOfWeek.isoDayNumber)

/** The ISO 8601 week number: week 1 is the one with the year's first Thursday. */
fun isoWeek(date: String): Int {
    val thursday = shiftDate(weekStart(date), 3)
    return ((epochDay(thursday) - epochDay("${thursday.take(4)}-01-01")) / 7).toInt() + 1
}

private fun nutritionOf(meals: List<PlanMeal>): PlanNutrition {
    var calories = 0.0
    var protein = 0.0
    var carbs = 0.0
    var fat = 0.0
    var fiber = 0.0
    for (meal in meals) {
        calories += (meal.calories ?: 0.0) * meal.servings
        protein += (meal.protein ?: 0.0) * meal.servings
        carbs += (meal.carbs ?: 0.0) * meal.servings
        fat += (meal.fat ?: 0.0) * meal.servings
        fiber += (meal.fiber ?: 0.0) * meal.servings
    }
    return PlanNutrition(calories, protein, carbs, fat, fiber)
}

private fun PlanNutrition.rounded() =
    PlanNutrition(
        calories = roundTo(calories, 0),
        protein = roundTo(protein, 1),
        carbs = roundTo(carbs, 1),
        fat = roundTo(fat, 1),
        fiber = roundTo(fiber, 1),
    )

fun planWeek(
    meals: List<PlanMeal>,
    date: String,
): PlanWeek {
    val start = weekStart(date)
    var sum = PlanNutrition(0.0, 0.0, 0.0, 0.0, 0.0)
    var plannedDays = 0
    val days =
        (0..6).map { offset ->
            val day = shiftDate(start, offset)
            val ofDay = meals.filter { it.date == day }
            val nutrition = nutritionOf(ofDay)
            if (ofDay.any { it.calories != null }) {
                plannedDays += 1
                sum =
                    PlanNutrition(
                        sum.calories + nutrition.calories,
                        sum.protein + nutrition.protein,
                        sum.carbs + nutrition.carbs,
                        sum.fat + nutrition.fat,
                        sum.fiber + nutrition.fiber,
                    )
            }
            val shown = nutrition.rounded()
            PlanDay(day, ofDay.size, shown.calories, shown.protein, shown.carbs, shown.fat, shown.fiber)
        }
    val average =
        if (plannedDays == 0) {
            null
        } else {
            PlanNutrition(
                sum.calories / plannedDays,
                sum.protein / plannedDays,
                sum.carbs / plannedDays,
                sum.fat / plannedDays,
                sum.fiber / plannedDays,
            ).rounded()
        }
    return PlanWeek(start, shiftDate(start, 6), isoWeek(start), days, plannedDays, average)
}

/** The planned meals of a day that are not in the diary yet. */
fun openPlannedMeals(
    meals: List<PlanMeal>,
    date: String,
    loggedMealIds: Collection<String>,
): List<PlanMeal> = meals.filter { it.date == date && !it.logged && it.id !in loggedMealIds }

fun plannedCalories(meals: List<PlanMeal>): Double = roundTo(nutritionOf(meals).calories, 0)

/** Servings eaten of what a meal cooks: its own and the leftovers of it. */
fun eatenServings(
    meals: List<PlanMeal>,
    cook: PlanMeal,
): Double =
    meals
        .filter { it.id == cook.id || it.leftoverOfId == cook.id }
        .fold(0.0) { total, meal -> total + meal.servings * meal.people }

/** Servings of a cooked dish nobody eats yet. */
fun leftoverRest(
    meals: List<PlanMeal>,
    cook: PlanMeal,
): Double {
    val cooked = cook.cookedServings
    if (cook.leftoverOfId != null || cooked == null) return 0.0
    return max(0.0, roundTo(cooked - eatenServings(meals, cook), 2))
}

/** Dishes cooked in the days up to [date] that still have something left, the latest first. */
fun openLeftovers(
    meals: List<PlanMeal>,
    date: String,
): List<Leftover> {
    val first = shiftDate(date, -LEFTOVER_DAYS)
    return meals
        .filter { it.date <= date && it.date >= first }
        .map { it to leftoverRest(meals, it) }
        .filter { (_, rest) -> rest > 0 }
        .sortedWith(compareByDescending<Pair<PlanMeal, Double>> { it.first.date }.thenBy { it.first.id })
        .map { (meal, rest) -> Leftover(meal.id, rest) }
}

/**
 * The meals of one week for another, filling only the slots (day and meal type)
 * that are still empty there. [ids] are the new meals' ids, one per meal of the
 * source week at most.
 */
fun copyWeek(
    meals: List<PlanMeal>,
    from: String,
    to: String,
    ids: List<String>,
): List<PlanMealDraft> {
    val source = weekStart(from)
    val target = weekStart(to)
    val days = (epochDay(target) - epochDay(source)).toInt()
    val taken = meals.filter { weekStart(it.date) == target }.map { it.date to it.mealType }.toSet()
    val copied =
        meals
            .filter { weekStart(it.date) == source }
            .map { it to shiftDate(it.date, days) }
            .filter { (meal, date) -> (date to meal.mealType) !in taken }
    val newId = copied.mapIndexed { index, (meal, _) -> meal.id to ids[index] }.toMap()
    return copied.map { (meal, date) ->
        PlanMealDraft(
            id = newId.getValue(meal.id),
            date = date,
            mealType = meal.mealType,
            foodId = meal.foodId,
            recipeId = meal.recipeId,
            servings = meal.servings,
            people = meal.people,
            cookedServings = meal.cookedServings,
            leftoverOfId = meal.leftoverOfId?.let { newId[it] },
            quickName = meal.quickName,
            quickCalories = meal.quickCalories,
            quickProtein = meal.quickProtein,
            quickCarbs = meal.quickCarbs,
            quickFat = meal.quickFat,
            quickFiber = meal.quickFiber,
        )
    }
}

/** The diary entry a planned meal becomes; null for a keyword, whose calories the user has to give. */
fun plannedEntry(meal: PlanMeal): PlannedEntry? {
    val entry = PlannedEntry(meal.id, meal.date, meal.mealType, meal.servings)
    if (meal.foodId != null) return entry.copy(foodId = meal.foodId)
    if (meal.recipeId != null) return entry.copy(recipeId = meal.recipeId)
    val calories = meal.quickCalories
    if (meal.quickName == null || calories == null || calories == 0.0) return null
    return entry.copy(
        quickName = meal.quickName,
        quickCalories = calories,
        quickProtein = meal.quickProtein,
        quickCarbs = meal.quickCarbs,
        quickFat = meal.quickFat,
        quickFiber = meal.quickFiber,
    )
}
