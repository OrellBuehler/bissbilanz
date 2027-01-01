package com.bissbilanz.android.health

import com.bissbilanz.analytics.AggRecipe
import com.bissbilanz.analytics.AggRecipeIngredient
import com.bissbilanz.health.HealthEntry
import com.bissbilanz.health.HealthFood
import com.bissbilanz.health.healthTotals
import com.bissbilanz.health.toHealthFood
import com.bissbilanz.model.Entry
import com.bissbilanz.model.Recipe
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.RecipeRepository
import com.bissbilanz.repository.SupplementRepository
import kotlin.coroutines.cancellation.CancellationException

/**
 * Adds up the nutrients beyond the five core macros, which an entry does not carry: they come
 * from the food behind it, a supplement's included, or from a recipe's ingredients.
 */
class HealthNutritionReader(
    private val foodRepository: FoodRepository,
    private val recipeRepository: RecipeRepository,
    private val supplementRepository: SupplementRepository,
) {
    suspend fun totals(
        entries: List<Entry>,
        keys: Set<String>,
    ): Map<String, Double> {
        if (keys.isEmpty() || entries.isEmpty()) return emptyMap()
        val recipes = entries.mapNotNull { it.recipeId }.distinct().mapNotNull { recipe(it) }
        return healthTotals(
            entries = entries.map { HealthEntry(it.servings, it.foodId, it.recipeId, it.quickNutrients.orEmpty()) },
            foods = foods(entries.mapNotNull { it.foodId } + recipes.flatMap { recipe -> recipe.ingredients.map { it.foodId } }),
            recipes = recipes.associate { it.id to it.toAggRecipe() },
            keys = keys,
        )
    }

    private suspend fun foods(ids: List<String>): Map<String, HealthFood> {
        val foods = foodRepository.cachedFoods(ids).associateTo(mutableMapOf()) { it.id to it.toHealthFood() }
        val missing = ids.toSet() - foods.keys
        if (missing.isNotEmpty()) {
            supplementRepository
                .cachedSupplements()
                .flatMap { it.ingredients }
                .filter { it.foodId in missing }
                .associateTo(foods) { it.foodId to it.food.toHealthFood() }
        }
        return foods
    }

    /**
     * The recipe list comes without ingredients, so a recipe never opened here is asked for.
     * Null when it cannot be had, which the repository has reported already.
     */
    private suspend fun recipe(id: String): Recipe? {
        val cached = recipeRepository.getRecipeCached(id)
        if (cached?.ingredients?.isNotEmpty() == true) return cached
        return try {
            recipeRepository.getRecipe(id)
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            null
        }
    }

    private fun Recipe.toAggRecipe() =
        AggRecipe(id, totalServings, ingredients.map { AggRecipeIngredient(it.foodId, it.quantity, it.servingUnit.value) })
}
