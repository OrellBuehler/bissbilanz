package com.bissbilanz.analytics

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class ProteinPerDayTest {
    private fun days(
        count: Int,
        vararg meals: Pair<String, Double>,
    ) = (1..count).flatMap { day ->
        meals.map { (mealType, protein) -> Triple("2026-03-${day.toString().padStart(2, '0')}", mealType, protein) }
    }

    @Test
    fun averagesTheDaysAndNamesTheLowestMeal() {
        val result = computeProteinPerDay(days(14, "Breakfast" to 9.0, "Lunch" to 45.0, "Dinner" to 54.0, "Snacks" to 0.0), 80.0)

        assertEquals(108.0, result.avgPerDay)
        assertEquals(1.35, result.perKg)
        assertEquals(LowestProteinMeal("Breakfast", 9.0), result.lowestMeal)
        assertEquals(ConfidenceLevel.MEDIUM, result.confidence)
        assertEquals(14, result.sampleSize)
    }

    @Test
    fun hasNoValuePerKgWithoutAWeight() {
        assertNull(computeProteinPerDay(days(7, "Lunch" to 100.0), null).perKg)
        assertNull(computeProteinPerDay(emptyList(), 80.0).perKg)
    }

    @Test
    fun aTieFollowsTheMealOrderElseTheAlphabet() {
        val entries = days(8, "Lunch" to 25.0, "Brunch" to 25.0, "Dinner" to 50.0)

        assertEquals("Brunch", computeProteinPerDay(entries, 70.0).lowestMeal?.mealType)
        assertEquals("Lunch", computeProteinPerDay(entries, 70.0, listOf("Dinner", "Lunch")).lowestMeal?.mealType)
    }
}
