package com.bissbilanz.repository

import com.bissbilanz.model.Entry
import com.bissbilanz.test.inMemoryUserDataDatabase
import kotlinx.serialization.json.Json
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull

class LocalMaintenanceTest {
    private val db = inMemoryUserDataDatabase()
    private val json = Json { ignoreUnknownKeys = true }
    private val local = LocalAnalytics(db, json)

    private fun weigh(vararg days: Int) =
        days.forEach { day ->
            val date = "2026-02-${day.toString().padStart(2, '0')}"
            db.userDataDatabaseQueries.insertWeightEntry(date, date, 80.0, null, "{}")
        }

    private fun logDay(
        date: String,
        calories: Double,
    ) = db.userDataDatabaseQueries.cacheEntryRow(
        Entry(id = "e-$date", date = date, mealType = "Lunch", servings = 1.0, quickName = "Lunch", quickCalories = calories),
        json,
    )

    @Test
    fun aSteadyWeightGivesTheMinimumRange() {
        weigh(1, 8, 15, 22, 28)
        logDay("2026-02-01", 2400.0)

        val result = assertNotNull(local.maintenance("2026-02-01", "2026-02-28", 0.3)).result

        assertEquals(2400.0, result.maintenanceCalories)
        assertEquals(2250.0, result.rangeLow)
        assertEquals(2550.0, result.rangeHigh)
    }

    @Test
    fun twoWeighInsGiveNoRange() {
        weigh(1, 28)
        logDay("2026-02-01", 2400.0)

        val result = assertNotNull(local.maintenance("2026-02-01", "2026-02-28", 0.3)).result

        assertEquals(2400.0, result.maintenanceCalories)
        assertNull(result.rangeLow)
        assertNull(result.rangeHigh)
    }
}
