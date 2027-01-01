package com.bissbilanz.health

import com.bissbilanz.analytics.AggRecipe
import com.bissbilanz.analytics.AggRecipeIngredient
import com.bissbilanz.test.TestFixtures
import kotlinx.datetime.TimeZone
import kotlinx.datetime.toLocalDateTime
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.time.Instant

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
    ) = HealthEntry("Lunch", null, null, servings, foodId, recipeId, own)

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

    private fun logged(
        mealType: String,
        calories: Double,
        eatenAt: String?,
        createdAt: String? = null,
    ) = HealthEntry(mealType, eatenAt, createdAt, 1.0, null, null, mapOf("calories" to calories))

    private val zone = TimeZone.of("Europe/Zurich")

    /** The day's meals as "type from-to kcal" in Zurich's summer time. */
    private fun meals(vararg entries: HealthEntry) =
        healthMeals("2026-06-11", entries.toList(), foods, recipes, setOf("calories"), zone).map {
            val (start, end) =
                listOf(it.startMillis, it.endMillis).map { millis ->
                    Instant
                        .fromEpochMilliseconds(millis)
                        .toLocalDateTime(zone)
                        .toString()
                        .removePrefix("2026-06-11T")
                        .take(5)
                }
            "${it.mealType} $start-$end ${it.amounts["calories"]}"
        }

    @Test
    fun mealsKeepTheTimesTheyWereEatenAt() {
        assertEquals(
            listOf("Breakfast 07:30-07:45 350.0", "Lunch 12:10-12:10 600.0"),
            meals(
                logged("Lunch", 600.0, "2026-06-11T10:10:00.000Z"),
                logged("Breakfast", 250.0, "2026-06-11T07:30:00+02:00"),
                logged("Breakfast", 100.0, null, createdAt = "2026-06-11T05:45:00.000Z"),
            ),
        )
    }

    @Test
    fun snacksOverTheDayStayApart() {
        assertEquals(
            listOf("Snacks 10:00-11:00 200.0", "Snacks 15:30-15:30 150.0"),
            meals(
                logged("Snacks", 150.0, "2026-06-11T13:30:00Z"),
                logged("Snacks", 120.0, "2026-06-11T08:00:00Z"),
                logged("Snacks", 80.0, "2026-06-11T09:00:00Z"),
            ),
        )
    }

    @Test
    fun entriesWithoutATimeOfTheDayTakeTheirMealsOrItsUsualHour() {
        assertEquals(
            listOf("Breakfast 08:00-08:00 300.0", "Lunch 13:00-13:00 700.0", "Dinner 19:00-19:00 500.0"),
            meals(
                logged("Dinner", 500.0, null, createdAt = "2026-06-12T06:00:00Z"),
                logged("Breakfast", 300.0, null),
                logged("Lunch", 600.0, "2026-06-11T11:00:00Z"),
                logged("Lunch", 100.0, "2026-06-12T06:00:00Z"),
            ),
        )
    }

    @Test
    fun aMealWithNothingToWriteIsLeftOut() {
        assertEquals(emptyList(), meals(logged("Lunch", 0.0, "2026-06-11T10:10:00Z")))
    }
}
