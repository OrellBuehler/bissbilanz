package com.bissbilanz.mealplan

import com.bissbilanz.analytics.shiftDate
import com.bissbilanz.util.UnitDimension
import com.bissbilanz.util.convertQuantityForMacros
import com.bissbilanz.util.unitDimensionOrNull

/*
 * The Swiss food guide for adults (FSVO and SSN, 2024) as far as a plan can be measured
 * against it: five portions of vegetables and fruit a day, legumes at least once and meat
 * at most three times a week, a small handful of nuts or seeds every day, at most one
 * portion of something sweet or salty or of a sweet drink a day.
 */
const val PRODUCE_PER_DAY = 5
const val MEAT_PER_WEEK = 3
const val FISH_PER_WEEK = 2
const val SWEETS_PER_DAY = 1
const val PRODUCE_PORTION = 120
const val NUTS_PORTION = 15
const val SNACK_PORTION = 20
const val SWEET_DRINK_PORTION = 200

/** Less than this of an ingredient (a spoon of fish sauce) does not make it a fish dish. */
const val MIN_PART_GRAMS = 20

private val GROUPS = listOf("produce", "legumes", "meat", "fish", "nuts", "sweets")

private class Part(
    val food: PlanFood,
    val amount: Double,
    val liquid: Boolean,
    val servings: Double,
    val whole: Boolean,
) {
    fun countsAs(group: String) = countsAs(food.name, food.labels, group)
}

private fun isLiquid(unit: String) = unitDimensionOrNull(unit) != UnitDimension.MASS

private fun amountOf(
    quantity: Double,
    unit: String,
) = convertQuantityForMacros(quantity, unit, if (isLiquid(unit)) "ml" else "g")

internal class PlanLookup(
    foods: List<PlanFood>,
    recipes: List<PlanRecipe>,
) {
    val foods = foods.associateBy { it.id }
    val recipes = recipes.associateBy { it.id }
}

private fun partsOf(
    foodId: String?,
    recipeId: String?,
    servings: Double,
    lookup: PlanLookup,
): List<Part> {
    val food = foodId?.let { lookup.foods[it] }
    if (food != null) {
        val amount = amountOf(food.servingSize, food.servingUnit) * servings
        return listOf(Part(food, amount, isLiquid(food.servingUnit), servings, whole = true))
    }
    val recipe = recipeId?.let { lookup.recipes[it] }
    if (recipe == null || !(recipe.totalServings > 0)) return emptyList()
    return recipe.ingredients.mapNotNull { ingredient ->
        lookup.foods[ingredient.foodId]?.let { ofFood ->
            val share = servings / recipe.totalServings
            val amount = amountOf(ingredient.quantity, ingredient.servingUnit) * share
            Part(ofFood, amount, isLiquid(ingredient.servingUnit), 1.0, whole = false)
        }
    }
}

/** How much of a group a meal has: portions, but 1 or 0 for `legumes`, `meat` and `fish`. */
private fun amountIn(
    group: String,
    parts: List<Part>,
): Double {
    val counted = parts.filter { it.countsAs(group) }
    return when (group) {
        "produce" -> counted.map { if (it.whole && it.countsAs("dish")) it.servings else it.amount / PRODUCE_PORTION }.sum()
        "sweets" -> counted.map { it.amount / (if (it.liquid) SWEET_DRINK_PORTION else SNACK_PORTION) }.sum()
        "nuts" -> counted.map { it.amount / NUTS_PORTION }.sum()
        else -> if (counted.any { it.whole || it.amount >= MIN_PART_GRAMS }) 1.0 else 0.0
    }
}

internal fun groupAmounts(
    foodId: String?,
    recipeId: String?,
    servings: Double,
    lookup: PlanLookup,
): Map<String, Double>? {
    val parts = partsOf(foodId, recipeId, servings, lookup)
    if (parts.isEmpty()) return null
    return GROUPS.associateWith { amountIn(it, parts) }
}

private fun verdictOf(
    group: String,
    value: Double,
    days: Int,
): String =
    when (group) {
        "produce" -> if (value >= PRODUCE_PER_DAY) "met" else "below"
        "legumes" -> if (value >= 1) "met" else "below"
        "meat" -> if (value <= MEAT_PER_WEEK) "met" else "above"
        "fish" ->
            when {
                value < 1 -> "below"
                value <= FISH_PER_WEEK -> "met"
                else -> "above"
            }
        "nuts" -> if (value >= days) "met" else "below"
        else -> if (value <= SWEETS_PER_DAY) "met" else "above"
    }

private class Counted(
    val date: String,
    val slot: String,
    val amounts: Map<String, Double>,
)

/** How the week of [date] compares with the Swiss food guide, from labels and ingredients. */
fun planBalance(
    meals: List<PlanMeal>,
    date: String,
    foods: List<PlanFood>,
    recipes: List<PlanRecipe>,
): PlanBalance {
    val start = weekStart(date)
    val end = shiftDate(start, 6)
    val lookup = PlanLookup(foods, recipes)
    val ofWeek = meals.filter { it.date >= start && it.date <= end }
    val counted =
        ofWeek.mapNotNull { meal ->
            groupAmounts(meal.foodId, meal.recipeId, meal.servings, lookup)?.let {
                Counted(meal.date, "${meal.date}|${meal.mealType}", it)
            }
        }
    val days = counted.map { it.date }.toSet().size
    if (days == 0) return PlanBalance(days, ofWeek.size, emptyList(), 0)

    fun total(
        group: String,
        by: (Counted) -> String,
    ): Collection<Double> {
        val totals = LinkedHashMap<String, Double>()
        for (meal in counted) {
            totals[by(meal)] = (totals[by(meal)] ?: 0.0) + meal.amounts.getValue(group)
        }
        return totals.values
    }

    fun valueOf(group: String): Double =
        when (group) {
            "produce", "sweets" -> roundTo(total(group) { it.date }.sum() / days, 1)
            "nuts" -> total(group) { it.date }.count { roundTo(it, 1) >= 1 }.toDouble()
            else -> total(group) { it.slot }.count { it > 0 }.toDouble()
        }

    val groups =
        GROUPS.map { group ->
            val value = valueOf(group)
            BalanceRow(group, value, verdictOf(group, value, days))
        }
    return PlanBalance(days, ofWeek.size - counted.size, groups, groups.count { it.verdict == "met" })
}
