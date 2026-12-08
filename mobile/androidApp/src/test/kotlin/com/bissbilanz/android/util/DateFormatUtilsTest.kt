package com.bissbilanz.android.util

import kotlinx.datetime.LocalDate
import kotlinx.datetime.Month
import kotlinx.datetime.TimeZone
import java.util.Locale
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class DateFormatUtilsTest {
    private val date = LocalDate(2026, 9, 3)

    @Test
    fun germanUsesDottedFourDigitYear() {
        assertEquals("03.09.2026", formatShortDate(date, Locale.GERMANY))
    }

    @Test
    fun swissGermanUsesDottedFourDigitYear() {
        assertEquals("03.09.2026", formatShortDate(date, Locale.forLanguageTag("de-CH")))
    }

    @Test
    fun englishKeepsItsOwnOrderWithFourDigitYear() {
        assertEquals("9/3/2026", formatShortDate(date, Locale.US))
        assertEquals("03/09/2026", formatShortDate(date, Locale.UK))
    }

    @Test
    fun headerDaySpellsOutWeekdayAndShortMonthWithoutTheCurrentYear() {
        val monday = LocalDate(2026, 11, 30)
        val sameYear = LocalDate(2026, 12, 1)
        assertEquals("Monday, 30 Nov", formatHeaderDay(monday, sameYear, Locale.US))
        assertEquals("Montag, 30. Nov.", formatHeaderDay(monday, sameYear, Locale.GERMANY))
    }

    @Test
    fun headerDayAddsTheYearOfAnotherYear() {
        val monday = LocalDate(2026, 11, 30)
        val nextYear = LocalDate(2027, 1, 2)
        assertEquals("Monday, 30 Nov 2026", formatHeaderDay(monday, nextYear, Locale.US))
        assertEquals("Montag, 30. Nov. 2026", formatHeaderDay(monday, nextYear, Locale.GERMANY))
    }

    @Test
    fun isoStringsAreFormattedAndTimestampsUseTheirDatePart() {
        val previous = Locale.getDefault()
        Locale.setDefault(Locale.GERMANY)
        try {
            assertEquals("03.10.2026", formatIsoDate("2026-10-03"))
            assertEquals("03.10.2026", formatIsoDate("2026-10-03T08:15:00Z"))
        } finally {
            Locale.setDefault(previous)
        }
    }

    @Test
    fun monthHeaderUsesTheShortMonthName() {
        assertEquals("Okt. 2026", formatMonthYear(2026, Month.OCTOBER, Locale.GERMANY))
        assertEquals("Oct 2026", formatMonthYear(2026, Month.OCTOBER, Locale.US))
    }

    @Test
    fun nonDateStringsAreShownUnchanged() {
        assertEquals("someday", formatIsoDate("someday"))
        assertEquals("someday", formatIsoDateTime("someday"))
    }

    @Test
    fun instantsShowTheNumericDateAndShortTimeInTheGivenZone() {
        val zurich = TimeZone.of("Europe/Zurich")
        assertEquals("12.11.2026 14:03", formatIsoDateTime("2026-11-12T13:03:00.000Z", zurich, Locale.GERMANY))
        assertEquals("13.11.2026 00:30", formatIsoDateTime("2026-11-12T23:30:00Z", zurich, Locale.GERMANY))
        assertEquals("11/12/2026", formatIsoDateTime("2026-11-12T13:03:00Z", zurich, Locale.US).substringBefore(' '))
    }

    @Test
    fun timesAre24HourInTheGivenZone() {
        val zurich = TimeZone.of("Europe/Zurich")
        assertEquals("07:05", formatIsoTime("2026-11-30T06:05:00.000Z", zurich))
        assertEquals("19:30", formatIsoTime("2026-11-30T18:30:00Z", zurich))
        assertEquals("00:00", formatIsoTime("2026-11-30T23:00:00Z", zurich))
        assertEquals("14:15", formatIsoTime("2026-07-01T12:15:00+00:00", zurich))
        assertNull(formatIsoTime("someday", zurich))
    }

    @Test
    fun aTimeOnAnotherDayThanTheOneAskedForIsNotShown() {
        val zurich = TimeZone.of("Europe/Zurich")
        assertEquals("07:05", formatIsoTime("2026-11-30T06:05:00Z", zurich, onDay = "2026-11-30"))
        assertEquals("00:30", formatIsoTime("2026-11-29T23:30:00Z", zurich, onDay = "2026-11-30"))
        assertNull(formatIsoTime("2026-11-29T23:30:00Z", TimeZone.UTC, onDay = "2026-11-30"))
        assertNull(formatIsoTime("2026-12-01T09:00:00Z", zurich, onDay = "2026-11-30"))
    }
}
