package com.bissbilanz.analytics

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class InsightWindowsTest {
    @Test
    fun plainSummariesFollowTheRange() {
        for (range in listOf(7, 30, 90)) {
            assertEquals(range, InsightKind.DII_SCORE.windowDays(range))
            assertEquals(range, InsightKind.MEAL_TIMING.windowDays(range))
        }
    }

    @Test
    fun insightsThatNeedMoreDaysGetThem() {
        assertEquals(14, InsightKind.SODIUM_WEIGHT.windowDays(7))
        assertEquals(14, InsightKind.CAFFEINE_SLEEP.windowDays(7))
        assertEquals(28, InsightKind.WEEKDAY_WEEKEND.windowDays(7))
        assertEquals(49, InsightKind.FOOD_DIVERSITY.windowDays(30))
        assertEquals(30, InsightKind.SODIUM_WEIGHT.windowDays(30))
        assertEquals(90, InsightKind.FOOD_DIVERSITY.windowDays(90))
    }

    @Test
    fun theTdeeModelKeepsItsOwnWindow() {
        for (range in listOf(7, 30, 90)) {
            assertEquals(14, InsightKind.ADAPTIVE_TDEE.windowDays(range))
            assertEquals(14, InsightKind.PLATEAU_DETECTION.windowDays(range))
            assertEquals(14, InsightKind.WEIGHT_FORECAST.windowDays(range))
        }
    }

    @Test
    fun theLoadCoversTheWidestWindow() {
        assertEquals(49, insightsLoadDays(7))
        assertEquals(49, insightsLoadDays(30))
        assertEquals(90, insightsLoadDays(90))
    }

    @Test
    fun roughEstimatesStartAtTheFloor() {
        assertFalse(InsightKind.TEF.isRoughEstimate(ConfidenceLevel.INSUFFICIENT, 2))
        assertTrue(InsightKind.TEF.isRoughEstimate(ConfidenceLevel.INSUFFICIENT, 3))
        assertFalse(InsightKind.TEF.isRoughEstimate(ConfidenceLevel.LOW, 7))
        assertTrue(InsightKind.FOOD_DIVERSITY.isRoughEstimate(ConfidenceLevel.INSUFFICIENT, 2))
        assertFalse(InsightKind.WEEKDAY_WEEKEND.isRoughEstimate(ConfidenceLevel.INSUFFICIENT, 1))
    }

    @Test
    fun omegaSharesTheNutrientAdequacyTier() {
        assertEquals(InsightKind.NUTRIENT_ADEQUACY.roughFloor, InsightKind.OMEGA_RATIO.roughFloor)
        assertFalse(InsightKind.OMEGA_RATIO.isRoughEstimate(ConfidenceLevel.INSUFFICIENT, 2))
        assertTrue(InsightKind.OMEGA_RATIO.isRoughEstimate(ConfidenceLevel.INSUFFICIENT, 3))
        assertEquals(30, InsightKind.OMEGA_RATIO.windowDays(30))
    }

    @Test
    fun correlationsAreNeverRelaxed() {
        InsightKind.entries.filter { it.roughFloor == null }.forEach {
            assertFalse(it.isRoughEstimate(ConfidenceLevel.INSUFFICIENT, 6), it.id)
        }
        assertEquals(null, InsightKind.FOOD_SLEEP.roughFloor)
        assertEquals(null, InsightKind.CALORIC_LAG.roughFloor)
    }

    @Test
    fun idsRoundTrip() {
        InsightKind.entries.forEach { assertEquals(it, InsightKind.fromId(it.id)) }
    }
}
