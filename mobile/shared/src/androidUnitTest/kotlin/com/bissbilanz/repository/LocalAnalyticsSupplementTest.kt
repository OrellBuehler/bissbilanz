package com.bissbilanz.repository

import com.bissbilanz.api.generated.model.SupplementBackingFood
import com.bissbilanz.model.Entry
import com.bissbilanz.model.SupplementIngredient
import com.bissbilanz.test.TestFixtures
import com.bissbilanz.test.inMemoryUserDataDatabase
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import com.bissbilanz.api.generated.model.Supplement as GeneratedSupplement

class LocalAnalyticsSupplementTest {
    private val json = Json { ignoreUnknownKeys = true }
    private val db = inMemoryUserDataDatabase()
    private val days = (10..19).map { "2026-11-$it" }

    private fun log(entry: Entry) {
        db.userDataDatabaseQueries.insertEntry(
            id = entry.id,
            date = entry.date,
            mealType = entry.mealType,
            servings = entry.servings,
            foodId = entry.foodId,
            recipeId = entry.recipeId,
            foodName = entry.foodName,
            calories = 0.0,
            protein = 0.0,
            carbs = 0.0,
            fat = 0.0,
            fiber = 0.0,
            jsonData = json.encodeToString(entry),
            loggedAt = null,
            plannedMealId = null,
        )
    }

    private fun capsules() =
        SupplementBackingFood(
            id = "capsules",
            name = "Omega 3",
            brand = null,
            kind = "supplement",
            servingSize = 1.0,
            servingUnit = "piece",
            calories = 0.0,
            protein = 0.0,
            carbs = 0.0,
            fat = 0.0,
            fiber = 0.0,
            omega3 = 0.6,
        )

    @Test
    fun aSupplementsNutrientsReachTheInsightsWithoutCountingAsAFood() {
        val oats = TestFixtures.food("oats", "Oats").copy(omega3 = null)
        val supplement =
            GeneratedSupplement(
                id = "s1",
                userId = "user-1",
                name = "Omega 3",
                scheduleType = GeneratedSupplement.ScheduleType.daily,
                scheduleDays = null,
                scheduleStartDate = null,
                timeOfDay = null,
                isActive = true,
                sortOrder = 0,
                ingredients =
                    listOf(
                        SupplementIngredient(
                            id = "i1",
                            supplementId = "s1",
                            foodId = "capsules",
                            servings = 1.0,
                            sortOrder = 0,
                            food = capsules(),
                        ),
                    ),
            )
        db.userDataDatabaseQueries.insertSupplement("s1", "Omega 3", 1, 0, json.encodeToString(supplement))
        days.forEach { day ->
            log(Entry(id = "o$day", date = day, mealType = "Breakfast", servings = 1.0, foodId = "oats", food = oats))
            log(Entry(id = "c$day", date = day, mealType = "Breakfast", servings = 1.0, foodId = "capsules", supplementId = "s1"))
        }

        val bundle = assertNotNull(LocalAnalytics(db, json).insights(days.first(), days.last(), "Europe/Zurich", null))
        val omega3 = bundle.nutrientAdequacy.first { it.rda.nutrientKey == "omega3" }

        assertTrue(omega3.lowerBound)
        assertEquals(0.6, omega3.avgIntake, 1e-9)
        assertEquals(10, omega3.coveredDays)
        assertEquals(1.0, bundle.foodDiversity.avgUniquePerWeek)
    }
}
