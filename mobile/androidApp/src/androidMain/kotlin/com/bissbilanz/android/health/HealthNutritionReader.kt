package com.bissbilanz.android.health

import com.bissbilanz.analytics.AggRecipe
import com.bissbilanz.analytics.AggRecipeIngredient
import com.bissbilanz.health.HealthEntry
import com.bissbilanz.health.HealthFood
import com.bissbilanz.health.HealthMeal
import com.bissbilanz.health.healthMeals
import com.bissbilanz.health.toHealthFood
import com.bissbilanz.model.Entry
import com.bissbilanz.model.Recipe
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.RecipeRepository
import com.bissbilanz.repository.SupplementRepository
import com.bissbilanz.util.resolvedCalories
import com.bissbilanz.util.resolvedCarbs
import com.bissbilanz.util.resolvedFat
import com.bissbilanz.util.resolvedFiber
import com.bissbilanz.util.resolvedProtein
import kotlin.coroutines.cancellation.CancellationException

/**
 * Puts a day's entries together as meals. An entry states only the five core macros itself:
 * the other nutrients come from the food behind it, a supplement's included, or from a
 * recipe's ingredients.
 */
class HealthNutritionReader(
    private val foodRepository: FoodRepository,
    private val recipeRepository: RecipeRepository,
    private val supplementRepository: SupplementRepository,
) {
    suspend fun meals(
        date: String,
        entries: List<Entry>,
        nutrients: Set<String>,
    ): List<HealthMeal> {
        val sourced = if (nutrients.isEmpty()) emptyList() else entries
        val recipes = sourced.mapNotNull { it.recipeId }.distinct().mapNotNull { recipe(it) }
        return healthMeals(
            date = date,
            entries = entries.map { it.toHealthEntry() },
            foods = foods(sourced.mapNotNull { it.foodId } + recipes.flatMap { recipe -> recipe.ingredients.map { it.foodId } }),
            recipes = recipes.associate { it.id to it.toAggRecipe() },
            keys = MACROS + nutrients,
        )
    }

    private fun Entry.toHealthEntry(): HealthEntry {
        val serving = copy(servings = 1.0)
        val macros =
            MACROS.zip(
                listOf(
                    serving.resolvedCalories(),
                    serving.resolvedProtein(),
                    serving.resolvedCarbs(),
                    serving.resolvedFat(),
                    serving.resolvedFiber(),
                ),
            )
        return HealthEntry(mealType, eatenAt, createdAt, servings, foodId, recipeId, quickNutrients.orEmpty() + macros)
    }

    private suspend fun foods(ids: List<String>): Map<String, HealthFood> {
        if (ids.isEmpty()) return emptyMap()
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

    private companion object {
        val MACROS = setOf("calories", "protein", "carbs", "fat", "fiber")
    }
}
