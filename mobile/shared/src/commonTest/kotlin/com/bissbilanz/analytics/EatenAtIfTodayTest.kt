package com.bissbilanz.analytics

import kotlinx.datetime.TimeZone
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.time.Instant

class EatenAtIfTodayTest {
    private val zurich = TimeZone.of("Europe/Zurich")
    private val morning = Instant.parse("2026-11-30T07:00:00Z")

    @Test
    fun anEntryForTodayIsEatenNow() {
        assertEquals("2026-11-30T07:00:00Z", eatenAtIfToday("2026-11-30", morning, zurich))
    }

    @Test
    fun anEntryForAnotherDayGetsNoTime() {
        assertNull(eatenAtIfToday("2026-11-29", morning, zurich))
        assertNull(eatenAtIfToday("2026-12-01", morning, zurich))
        assertNull(eatenAtIfToday("", morning, zurich))
    }

    @Test
    fun todayIsTheDeviceZonesDay() {
        val lateEvening = Instant.parse("2026-11-30T23:30:00Z")

        assertEquals("2026-11-30T23:30:00Z", eatenAtIfToday("2026-12-01", lateEvening, zurich))
        assertNull(eatenAtIfToday("2026-12-01", lateEvening, TimeZone.UTC))
    }
}
