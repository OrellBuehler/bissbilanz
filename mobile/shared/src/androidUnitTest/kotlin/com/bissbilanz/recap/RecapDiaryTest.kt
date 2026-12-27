package com.bissbilanz.recap

import com.bissbilanz.api.generated.model.SleepEntry
import com.bissbilanz.model.Entry
import com.bissbilanz.test.TestFixtures
import com.bissbilanz.test.inMemoryUserDataDatabase
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.encodeToJsonElement
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals

class RecapDiaryTest {
    private val json = Json { ignoreUnknownKeys = true }
    private val db = inMemoryUserDataDatabase()
    private val fasts = mutableListOf<RecapFast>()
    private val diary = RecapDiary(db, json) { fasts }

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

    private fun entry(
        id: String,
        date: String,
        meal: String = "Breakfast",
        foodId: String? = null,
    ) = Entry(id = id, date = date, mealType = meal, servings = 1.0, foodId = foodId, createdAt = "${date}T0$id:00:00Z")

    @Test
    fun theLocalDiaryBecomesTheSharedInput() {
        val queries = db.userDataDatabaseQueries
        repeat(41) { day -> log(entry("1$day", "2025-${10 + day / 28}-${"%02d".format(day % 28 + 1)}", foodId = "oats")) }
        log(Entry(id = "0", date = "2025-10-01", mealType = "Lunch", servings = 1.0, recipeId = "curry"))
        val oats = TestFixtures.food("oats", "Oats").copy(calories = 741.0, protein = 27.0, carbs = 120.0, fat = 14.0, fiber = 20.0)
        log(entry("1", DAY, foodId = "oats").copy(servings = 0.5, food = oats, eatenAt = "2026-03-01T06:30:00Z"))
        log(
            entry("2", DAY, "Lunch").copy(
                recipeId = "curry",
                foodName = "Curry",
                calories = 640.0,
                protein = 32.0,
                carbs = 70.0,
                fat = 22.0,
                fiber = 8.0,
            ),
        )
        log(
            entry("3", DAY, "Dinner").copy(
                quickName = "Pizza at Gino's",
                quickCalories = 900.0,
                quickProtein = 35.0,
                quickCarbs = 110.0,
                quickFat = 32.0,
                quickFiber = 6.0,
                eatenAt = "2026-03-01T18:15:00Z",
            ),
        )
        log(entry("4", DAY, "Snacks").copy(quickCalories = 120.0))
        val vitamin = TestFixtures.food("vitamin-d", "Vitamin D3").copy(calories = 5.0, protein = 0.0, carbs = 0.0, fat = 0.5, fiber = 0.0)
        log(entry("5", DAY, foodId = "vitamin-d").copy(food = vitamin, supplementId = "d", eatenAt = "2026-03-01T06:30:00Z"))
        queries.insertPreferences(json.encodeToString(TestFixtures.preferences().copy(waterGoalMl = 2500)))
        queries.insertWeightEntry("w1", DAY, 76.0, "2026-03-01T06:00:00Z", "{}")
        queries.insertWeightEntry("w2", DAY, 75.5, "2026-03-01T07:00:00Z", "{}")
        val night =
            SleepEntry(
                id = "s",
                userId = "",
                entryDate = DAY,
                durationMinutes = 450,
                quality = 7.0,
                bedtime = "2026-02-28T22:00:00Z",
                wakeTime = null,
                wakeUps = null,
                sleepLatencyMinutes = null,
                deepSleepMinutes = null,
                lightSleepMinutes = null,
                remSleepMinutes = null,
                source = null,
                notes = null,
            )
        queries.insertSleepEntry("s", DAY, 450, 7, null, json.encodeToString(night))
        queries.insertSupplement("d", "Vitamin D", 1, 0, "{}")
        queries.insertSupplementLog("d-$DAY", "d", DAY, "2026-03-01T06:30:00Z")
        queries.upsertDayProperties(DAY, 0, null, 1800, null, null, null)
        queries.upsertDayProperties("2026-03-02", 1, null, 0, null, null, null)
        fasts += RecapFast("2026-03-01T19:00:00Z", "2026-03-02T11:00:00Z")
        fasts += RecapFast("2024-03-01T19:00:00Z", "2024-03-02T11:00:00Z")

        val expected = json.parseToJsonElement(File("../../tests/fixtures/shared/recap-input.json").readText())

        assertEquals(expected.plain(), json.encodeToJsonElement(diary.gather(2026, "Europe/Zurich")).plain())
    }

    private fun JsonElement.plain(): Any =
        when (this) {
            is JsonObject -> mapValues { it.value.plain() }
            is JsonArray -> map { it.plain() }
            is JsonPrimitive -> if (isString) content else doubleOrNull ?: content
        }

    @Test
    fun loggedDaysAreCountedPerYearFromTheFirstReviewOn() {
        log(entry("1", "2025-12-31"))
        log(entry("2", "2026-01-01"))
        log(entry("3", "2026-01-01"))
        log(entry("4", "2026-12-31"))
        log(entry("5", "2027-01-01"))

        assertEquals(mapOf(2026 to 2, 2027 to 1), diary.loggedDaysPerYear())
    }

    private companion object {
        const val DAY = "2026-03-01"
    }
}
