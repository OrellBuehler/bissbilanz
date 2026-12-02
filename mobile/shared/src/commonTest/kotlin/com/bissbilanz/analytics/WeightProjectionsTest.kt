package com.bissbilanz.analytics

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class WeightProjectionsTest {
    private fun entry(
        date: String,
        kg: Double,
    ) = WeightChartInput(date = date, weightKg = kg)

    @Test
    fun projectsALinearLossFromTheNewestEntry() {
        val result =
            weightProjections(
                listOf(entry("2026-11-30", 99.0), entry("2026-11-10", 101.0), entry("2026-11-20", 100.0)),
            )!!
        assertEquals(97.6, result.in14d, 1e-9)
        assertEquals(96.0, result.in30d, 1e-9)
        assertEquals(93.0, result.in60d, 1e-9)
    }

    @Test
    fun ignoresEntriesOlderThanTheWindow() {
        val result =
            weightProjections(
                listOf(
                    entry("2026-01-01", 60.0),
                    entry("2026-11-10", 101.0),
                    entry("2026-11-20", 100.0),
                    entry("2026-11-30", 99.0),
                ),
            )!!
        assertEquals(96.0, result.in30d, 1e-9)
    }

    @Test
    fun keepsAnEntryExactlyOnTheWindowEdge() {
        val result =
            weightProjections(
                listOf(entry("2026-09-01", 108.0), entry("2026-11-20", 100.0), entry("2026-11-30", 99.0)),
            )!!
        assertEquals(96.0, result.in30d, 1e-9)
    }

    @Test
    fun needsThreeEntriesOnMoreThanOneDay() {
        assertNull(weightProjections(emptyList()))
        assertNull(weightProjections(listOf(entry("2026-11-20", 100.0), entry("2026-11-30", 99.0))))
        assertNull(
            weightProjections(
                listOf(entry("2026-11-30", 99.0), entry("2026-11-30", 99.2), entry("2026-11-30", 99.4)),
            ),
        )
    }

    @Test
    fun skipsEntriesWithoutAReadableDate() {
        assertNull(
            weightProjections(listOf(entry("nope", 1.0), entry("2026-11-20", 100.0), entry("2026-11-30", 99.0))),
        )
    }

    @Test
    fun weeklyDeltaComparesTheTwoLatestWeeks() {
        val delta =
            weightDelta7d(
                listOf(
                    entry("2026-11-30", 99.0),
                    entry("2026-11-24", 100.0),
                    entry("2026-11-23", 101.0),
                    entry("2026-11-17", 102.0),
                    entry("2026-11-16", 110.0),
                ),
            )!!
        assertEquals(-2.0, delta, 1e-9)
    }

    @Test
    fun weeklyDeltaNeedsBothWeeks() {
        assertNull(weightDelta7d(emptyList()))
        assertNull(weightDelta7d(listOf(entry("2026-11-30", 99.0), entry("2026-11-28", 100.0))))
        assertNull(weightDelta7d(listOf(entry("2026-11-30", 99.0), entry("2026-11-10", 100.0))))
    }
}
