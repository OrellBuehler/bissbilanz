package com.bissbilanz.health

import com.bissbilanz.analytics.AggRecipe
import com.bissbilanz.api.generated.model.Food
import com.bissbilanz.api.generated.model.SupplementBackingFood
import com.bissbilanz.foodpackage.nutrientValues
import com.bissbilanz.util.convertQuantityForMacros

/**
 * A logged entry on its way to Apple Health or Health Connect. [own] is what it states itself
 * for one serving, by nutrient key: the five core macros and a quick log's other nutrients.
 */
data class HealthEntry(
    val servings: Double,
    val foodId: String?,
    val recipeId: String?,
    val own: Map<String, Double>,
)

/** What one serving of a food holds, by nutrient key. */
data class HealthFood(
    val servingSize: Double,
    val servingUnit: String,
    val nutrients: Map<String, Double>,
)

fun Food.toHealthFood() = HealthFood(servingSize, servingUnit.value, nutrientValues())

/** The food behind a supplement's ingredient, which is in no food list. */
fun SupplementBackingFood.toHealthFood() = HealthFood(servingSize, servingUnit, nutrientValues())

/**
 * What [entries] add up to for each of [keys], written to the health app by both phones. An
 * entry's own value counts first, then its food's, then the sum over its recipe's ingredients.
 * A nutrient nobody states is left out rather than written as zero.
 */
fun healthTotals(
    entries: List<HealthEntry>,
    foods: Map<String, HealthFood>,
    recipes: Map<String, AggRecipe>,
    keys: Set<String>,
): Map<String, Double> {
    val totals = mutableMapOf<String, Double>()
    for (entry in entries) {
        val food = entry.foodId?.let(foods::get)
        val recipe = entry.recipeId?.let(recipes::get)
        for (key in keys) {
            val perServing = entry.own[key] ?: food?.nutrients?.get(key) ?: recipe?.perServing(key, foods) ?: continue
            val amount = perServing * entry.servings
            if (amount > 0) totals[key] = (totals[key] ?: 0.0) + amount
        }
    }
    return totals
}

private fun AggRecipe.perServing(
    key: String,
    foods: Map<String, HealthFood>,
): Double? {
    if (totalServings <= 0) return null
    val amounts =
        ingredients.mapNotNull { ingredient ->
            val food = foods[ingredient.foodId]?.takeIf { it.servingSize > 0 } ?: return@mapNotNull null
            val perServing = food.nutrients[key] ?: return@mapNotNull null
            perServing * convertQuantityForMacros(ingredient.quantity, ingredient.servingUnit, food.servingUnit) / food.servingSize
        }
    return if (amounts.isEmpty()) null else amounts.sum() / totalServings
}
