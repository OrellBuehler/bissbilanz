package com.bissbilanz.analytics

import kotlinx.datetime.TimeZone
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.time.Instant

class EatenAtIfOnTest {
    private val zurich = TimeZone.of("Europe/Zurich")
    private val morning = Instant.parse("2026-11-30T07:00:00Z")

    @Test
    fun aMomentOnTheEntrysDayIsWhenItWasEaten() {
        assertEquals("2026-11-30T07:00:00Z", eatenAtIfOn("2026-11-30", morning, zurich))
    }

    @Test
    fun aMomentOnAnotherDayGivesNoTime() {
        assertNull(eatenAtIfOn("2026-11-29", morning, zurich))
        assertNull(eatenAtIfOn("2026-12-01", morning, zurich))
        assertNull(eatenAtIfOn("", morning, zurich))
    }

    @Test
    fun theDayIsTheOneInTheGivenZone() {
        val lateEvening = Instant.parse("2026-11-30T23:30:00Z")

        assertEquals("2026-11-30T23:30:00Z", eatenAtIfOn("2026-12-01", lateEvening, zurich))
        assertNull(eatenAtIfOn("2026-12-01", lateEvening, TimeZone.UTC))
    }
}
