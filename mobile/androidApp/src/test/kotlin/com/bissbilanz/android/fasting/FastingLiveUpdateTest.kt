package com.bissbilanz.android.fasting

import android.os.Build
import kotlinx.datetime.TimeZone
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Instant

class FastingLiveUpdateTest {
    private val start = Instant.parse("2026-11-30T18:00:00Z")
    private val zurich = TimeZone.of("Europe/Zurich")

    private fun session(targetHours: Int = 16) =
        FastingSession(id = "fast", startedAtEpochMs = start.toEpochMilliseconds(), targetHours = targetHours)

    @Test
    fun progressIsWholePercentTowardsTheTarget() {
        assertEquals(0, FastingLiveUpdate.progress(session(), start))
        assertEquals(50, FastingLiveUpdate.progress(session(), start + 8.hours))
        assertEquals(85, FastingLiveUpdate.progress(session(), start + 13.hours + 42.minutes))
    }

    @Test
    fun progressStopsAtTheMaximumAndNeverGoesBelowZero() {
        assertEquals(FastingLiveUpdate.PROGRESS_MAX, FastingLiveUpdate.progress(session(), start + 30.hours))
        assertEquals(0, FastingLiveUpdate.progress(session(), start - 1.hours))
    }

    @Test
    fun theTargetIsReachedAtItsEndAndAfter() {
        assertFalse(FastingLiveUpdate.reached(session(), start + 16.hours - 1.minutes))
        assertTrue(FastingLiveUpdate.reached(session(), start + 16.hours))
        assertTrue(FastingLiveUpdate.reached(session(), start + 20.hours))
    }

    @Test
    fun theRefreshStepIsAFortiethOfTheFastWithinTenToThirtyMinutes() {
        assertEquals(24.minutes, FastingLiveUpdate.refreshStep(session(16)))
        assertEquals(10.minutes, FastingLiveUpdate.refreshStep(session(1)))
        assertEquals(30.minutes, FastingLiveUpdate.refreshStep(session(36)))
    }

    @Test
    fun theNextRefreshIsTheNextStepCountedFromTheStart() {
        assertEquals(start + 24.minutes, FastingLiveUpdate.nextRefresh(session(), start))
        assertEquals(start + 48.minutes, FastingLiveUpdate.nextRefresh(session(), start + 24.minutes))
        assertEquals(start + 14.hours, FastingLiveUpdate.nextRefresh(session(), start + 13.hours + 42.minutes))
    }

    @Test
    fun theLastStepLandsOnTheTarget() {
        assertEquals(start + 7.hours, FastingLiveUpdate.nextRefresh(session(7), start + 6.hours + 55.minutes, zurich))
    }

    @Test
    fun aTargetReachedTodayIsRedrawnOnceAtMidnightToGainItsDate() {
        val morning =
            FastingSession(id = "fast", startedAtEpochMs = Instant.parse("2026-11-30T05:48:00Z").toEpochMilliseconds(), targetHours = 16)
        val midnight = Instant.parse("2026-11-30T23:00:00Z")

        assertEquals(midnight, FastingLiveUpdate.nextRefresh(morning, morning.targetEnd, zurich))
        assertEquals(midnight, FastingLiveUpdate.nextRefresh(morning, morning.targetEnd + 10.minutes, zurich))
        assertNull(FastingLiveUpdate.nextRefresh(morning, midnight, zurich))
        assertNull(FastingLiveUpdate.nextRefresh(morning, midnight + 20.hours, zurich))
    }

    @Test
    fun aClockBehindTheStartWaitsForTheFirstStep() {
        assertEquals(start + 24.minutes, FastingLiveUpdate.nextRefresh(session(), start - 2.hours))
    }

    @Test
    fun promotionIsOnlyRequestedFromAndroid16Qpr2() {
        assertFalse(FastingLiveUpdate.requestsPromotion(Build.VERSION_CODES.O, 2_600_000))
        assertFalse(FastingLiveUpdate.requestsPromotion(Build.VERSION_CODES.VANILLA_ICE_CREAM, 3_500_000))
        assertFalse(FastingLiveUpdate.requestsPromotion(Build.VERSION_CODES.BAKLAVA, Build.VERSION_CODES_FULL.BAKLAVA))
        assertTrue(FastingLiveUpdate.requestsPromotion(Build.VERSION_CODES.BAKLAVA, Build.VERSION_CODES_FULL.BAKLAVA_1))
        assertTrue(FastingLiveUpdate.requestsPromotion(Build.VERSION_CODES.BAKLAVA + 1, Build.VERSION_CODES_FULL.CINNAMON_BUN))
    }
}
