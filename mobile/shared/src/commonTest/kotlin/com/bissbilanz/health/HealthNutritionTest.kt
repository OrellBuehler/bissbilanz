package com.bissbilanz.health

import com.bissbilanz.analytics.AggRecipe
import com.bissbilanz.analytics.AggRecipeIngredient
import com.bissbilanz.test.TestFixtures
import kotlin.test.Test
import kotlin.test.assertEquals

class HealthNutritionTest {
    private val foods =
        mapOf(
            "spinach" to HealthFood(100.0, "g", mapOf("iron" to 3.0, "vitaminC" to 28.0)),
            "milk" to HealthFood(1.0, "l", mapOf("calcium" to 1200.0)),
        )
    private val recipes =
        mapOf(
            "gratin" to
                AggRecipe(
                    "gratin",
                    totalServings = 4.0,
                    ingredients =
                        listOf(
                            AggRecipeIngredient("spinach", 0.8, "kg"),
                            AggRecipeIngredient("milk", 500.0, "ml"),
                            AggRecipeIngredient("gone", 100.0, "g"),
                        ),
                ),
        )

    private fun entry(
        servings: Double = 1.0,
        foodId: String? = null,
        recipeId: String? = null,
        own: Map<String, Double> = emptyMap(),
    ) = HealthEntry(servings, foodId, recipeId, own)

    private fun totals(
        vararg entries: HealthEntry,
        keys: Set<String> = setOf("iron", "calcium", "vitaminC", "sodium"),
    ) = healthTotals(entries.toList(), foods, recipes, keys)

    @Test
    fun foodsCountByServings() {
        assertEquals(mapOf("iron" to 9.0), totals(entry(2.0, "spinach"), entry(1.0, "spinach"), keys = setOf("iron")))
    }

    @Test
    fun recipesCountWhatTheirIngredientsHold() {
        assertEquals(mapOf("iron" to 12.0, "vitaminC" to 112.0, "calcium" to 300.0), totals(entry(2.0, recipeId = "gratin")))
    }

    @Test
    fun quickLogsCountWhatTheyState() {
        assertEquals(mapOf("sodium" to 800.0), totals(entry(2.0, own = mapOf("sodium" to 400.0, "salt" to 1.0))))
    }

    @Test
    fun whatAnEntryStatesItselfComesBeforeItsFood() {
        assertEquals(mapOf("iron" to 5.0, "vitaminC" to 28.0), totals(entry(foodId = "spinach", own = mapOf("iron" to 5.0))))
    }

    @Test
    fun unknownAndZeroAmountsAreLeftOut() {
        assertEquals(emptyMap(), totals(entry(foodId = "gone"), entry(recipeId = "gone"), entry(own = mapOf("iron" to 0.0))))
    }

    @Test
    fun aFoodBringsItsExtendedNutrients() {
        val food = TestFixtures.food().copy(iron = 2.0).toHealthFood()
        assertEquals(HealthFood(100.0, "g", mapOf("iron" to 2.0)), food)
    }
}
