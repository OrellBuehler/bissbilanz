package com.bissbilanz.util

import com.bissbilanz.api.generated.model.Supplement
import kotlinx.datetime.LocalDate
import kotlinx.datetime.LocalDateTime
import kotlinx.datetime.LocalTime
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Ported case-for-case from `tests/utils/supplements.test.ts` — the web copy of this logic is
 * the reference implementation, and the two must never drift — plus the recurrence rule on top
 * (`SharedFixturesTest.supplementScheduleFixture` runs the shared cases).
 */
class SupplementScheduleTest {
    private fun date(iso: String) = LocalDate.parse(iso)

    @Test
    fun dailyIsAlwaysDue() {
        assertTrue(SupplementSchedule.isSupplementDue(Supplement.ScheduleType.daily, null, null, date("2026-02-17")))
        assertTrue(SupplementSchedule.isSupplementDue(Supplement.ScheduleType.daily, null, null, date("2026-02-18")))
    }

    @Test
    fun everyOtherDayIsDueOnEvenDaysFromStart() {
        val start = "2026-02-01"
        val type = Supplement.ScheduleType.every_other_day
        assertTrue(SupplementSchedule.isSupplementDue(type, null, start, date("2026-02-01")))
        assertFalse(SupplementSchedule.isSupplementDue(type, null, start, date("2026-02-02")))
        assertTrue(SupplementSchedule.isSupplementDue(type, null, start, date("2026-02-03")))
    }

    @Test
    fun everyOtherDayDefaultsToDueWithoutStartDate() {
        val type = Supplement.ScheduleType.every_other_day
        assertTrue(SupplementSchedule.isSupplementDue(type, null, null, date("2026-02-17")))
    }

    @Test
    fun everyOtherDayTreatsAnUnparseableStartDateAsNoStartDate() {
        val type = Supplement.ScheduleType.every_other_day
        assertTrue(SupplementSchedule.isSupplementDue(type, null, "not-a-date", date("2026-02-17")))
    }

    @Test
    fun weeklyIsDueOnMatchingDayOfWeek() {
        // 2026-02-17 is a Tuesday -> server day 2
        val type = Supplement.ScheduleType.weekly
        assertTrue(SupplementSchedule.isSupplementDue(type, listOf(2), null, date("2026-02-17")))
        assertFalse(SupplementSchedule.isSupplementDue(type, listOf(1), null, date("2026-02-17")))
    }

    @Test
    fun specificDaysIsDueOnMatchingDays() {
        val type = Supplement.ScheduleType.specific_days
        val monWedFri = listOf(1, 3, 5)
        // Tuesday -> not in list
        assertFalse(SupplementSchedule.isSupplementDue(type, monWedFri, null, date("2026-02-17")))
        // Wednesday -> in list
        assertTrue(SupplementSchedule.isSupplementDue(type, monWedFri, null, date("2026-02-18")))
    }

    @Test
    fun sundayMapsToDayZero() {
        // 2026-02-22 is a Sunday; ISO gives it 7, the server numbering gives it 0.
        val type = Supplement.ScheduleType.specific_days
        assertTrue(SupplementSchedule.isSupplementDue(type, listOf(0), null, date("2026-02-22")))
        assertFalse(SupplementSchedule.isSupplementDue(type, listOf(7), null, date("2026-02-22")))
    }

    @Test
    fun specificDaysIsNeverDueWithoutDays() {
        val type = Supplement.ScheduleType.specific_days
        assertFalse(SupplementSchedule.isSupplementDue(type, emptyList(), null, date("2026-02-17")))
        assertFalse(SupplementSchedule.isSupplementDue(type, null, null, date("2026-02-17")))
    }

    @Test
    fun parseReminderTimeAcceptsWellFormedTimes() {
        assertEquals(LocalTime(8, 0), SupplementSchedule.parseReminderTime("08:00"))
        assertEquals(LocalTime(0, 0), SupplementSchedule.parseReminderTime("00:00"))
        assertEquals(LocalTime(23, 59), SupplementSchedule.parseReminderTime("23:59"))
    }

    @Test
    fun parseReminderTimeRejectsAnythingElse() {
        for (bad in listOf("8:00", "24:00", "08:60", "08:00:00", "", "0800", "ab:cd", "08-00")) {
            assertNull(SupplementSchedule.parseReminderTime(bad), "expected null for \"$bad\"")
        }
    }

    @Test
    fun nextOccurrenceSkipsToTheNextDueDay() {
        // Tuesday 2026-02-17 09:00, supplement due Mon/Wed/Fri -> next is Wednesday 08:00
        val supplement = supplement(Supplement.ScheduleType.specific_days, scheduleDays = listOf(1, 3, 5))
        val next = SupplementSchedule.nextOccurrence(supplement, "08:00", LocalDateTime(2026, 2, 17, 9, 0))
        assertEquals(LocalDateTime(2026, 2, 18, 8, 0), next)
    }

    @Test
    fun nextOccurrenceRollsToTomorrowWhenTodaysTimeHasPassed() {
        val supplement = supplement(Supplement.ScheduleType.daily)
        val next = SupplementSchedule.nextOccurrence(supplement, "08:00", LocalDateTime(2026, 2, 17, 9, 0))
        assertEquals(LocalDateTime(2026, 2, 18, 8, 0), next)
    }

    @Test
    fun nextOccurrenceKeepsTodayWhenTheTimeIsStillAhead() {
        val supplement = supplement(Supplement.ScheduleType.daily)
        val next = SupplementSchedule.nextOccurrence(supplement, "20:00", LocalDateTime(2026, 2, 17, 9, 0))
        assertEquals(LocalDateTime(2026, 2, 17, 20, 0), next)
    }

    @Test
    fun nextOccurrenceIsNullForANeverDueSupplement() {
        val supplement = supplement(Supplement.ScheduleType.specific_days, scheduleDays = emptyList())
        assertNull(SupplementSchedule.nextOccurrence(supplement, "08:00", LocalDateTime(2026, 2, 17, 9, 0)))
    }

    @Test
    fun nextOccurrenceIsNullForInactiveSupplementsAndBadTimes() {
        val inactive = supplement(Supplement.ScheduleType.daily, isActive = false)
        assertNull(SupplementSchedule.nextOccurrence(inactive, "08:00", LocalDateTime(2026, 2, 17, 9, 0)))
        val active = supplement(Supplement.ScheduleType.daily)
        assertNull(SupplementSchedule.nextOccurrence(active, "8:00", LocalDateTime(2026, 2, 17, 9, 0)))
    }

    @Test
    fun occurrencesEnumeratesTheWindowAscending() {
        val supplement = supplement(Supplement.ScheduleType.every_other_day, scheduleStartDate = "2026-02-01")
        val found = SupplementSchedule.occurrences(supplement, "08:00", LocalDateTime(2026, 2, 17, 0, 0), windowDays = 5)
        // Feb 1 is day 0, so odd-numbered February dates are due.
        assertEquals(
            listOf(
                LocalDateTime(2026, 2, 17, 8, 0),
                LocalDateTime(2026, 2, 19, 8, 0),
                LocalDateTime(2026, 2, 21, 8, 0),
            ),
            found,
        )
    }

    @Test
    fun occurrencesExcludesTimesAlreadyPast() {
        val supplement = supplement(Supplement.ScheduleType.daily)
        val found = SupplementSchedule.occurrences(supplement, "08:00", LocalDateTime(2026, 2, 17, 9, 0), windowDays = 2)
        assertEquals(listOf(LocalDateTime(2026, 2, 18, 8, 0)), found)
    }

    @Test
    fun theRuleDecidesOverTheLegacyFields() {
        // Every second week on Monday, with the legacy fields an old build reads: weekly Mondays.
        val supplement =
            supplement(
                Supplement.ScheduleType.specific_days,
                scheduleDays = listOf(1),
                scheduleStartDate = "2026-12-21",
                scheduleRule = "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO",
            )
        assertTrue(SupplementSchedule.isDueOn(supplement, date("2026-12-21")))
        assertFalse(SupplementSchedule.isDueOn(supplement, date("2026-12-28")))
        assertTrue(SupplementSchedule.isDueOn(supplement, date("2027-01-04")))
    }

    @Test
    fun anUnreadableRuleFallsBackToTheLegacyFields() {
        val supplement =
            supplement(Supplement.ScheduleType.specific_days, scheduleDays = listOf(3), scheduleRule = "FREQ=YEARLY;BYMONTH=1")
        // 2026-02-18 is a Wednesday.
        assertTrue(SupplementSchedule.isDueOn(supplement, date("2026-02-18")))
        assertFalse(SupplementSchedule.isDueOn(supplement, date("2026-02-19")))
    }

    @Test
    fun aMonthlyRuleIsDueOnItsDaysAndSkipsMonthsWithoutThem() {
        val supplement =
            supplement(Supplement.ScheduleType.daily, scheduleStartDate = "2026-01-31", scheduleRule = "FREQ=MONTHLY;BYMONTHDAY=31,-1")
        assertTrue(SupplementSchedule.isDueOn(supplement, date("2026-03-31")))
        // April has no 31st, so only its last day counts.
        assertFalse(SupplementSchedule.isDueOn(supplement, date("2026-04-29")))
        assertTrue(SupplementSchedule.isDueOn(supplement, date("2026-04-30")))
    }

    @Test
    fun isSupplementDueTakesTheRuleAsItsLastArgument() {
        assertTrue(
            SupplementSchedule.isSupplementDue(
                Supplement.ScheduleType.daily,
                null,
                "2026-02-01",
                date("2026-02-03"),
                "FREQ=DAILY;INTERVAL=2",
            ),
        )
        assertFalse(
            SupplementSchedule.isSupplementDue(
                Supplement.ScheduleType.daily,
                null,
                "2026-02-01",
                date("2026-02-02"),
                "FREQ=DAILY;INTERVAL=2",
            ),
        )
    }

    @Test
    fun theResolvedRuleIsTheRuleOrTheLegacyFields() {
        assertEquals(
            "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH",
            SupplementSchedule
                .rule(supplement(Supplement.ScheduleType.daily, scheduleRule = "rrule:interval=2;freq=weekly;byday=th,mo"))
                ?.format(),
        )
        assertEquals(
            "FREQ=DAILY;INTERVAL=2",
            SupplementSchedule.rule(supplement(Supplement.ScheduleType.every_other_day))?.format(),
        )
        assertNull(SupplementSchedule.rule(supplement(Supplement.ScheduleType.weekly, scheduleDays = emptyList())))
    }

    @Test
    fun nextOccurrenceFindsASparseSupplementWithinTheHorizon() {
        // Due once a year, on 10 December: the horizon has to reach it from just after.
        val yearly =
            supplement(
                Supplement.ScheduleType.daily,
                scheduleStartDate = "2026-12-10",
                scheduleRule = "FREQ=MONTHLY;INTERVAL=12;BYMONTHDAY=10",
            )
        val next = SupplementSchedule.nextOccurrence(yearly, "08:00", LocalDateTime(2026, 12, 11, 9, 0))
        assertEquals(LocalDateTime(2027, 12, 10, 8, 0), next)
        // The old 60-day horizon would have given up.
        assertNull(SupplementSchedule.nextOccurrence(yearly, "08:00", LocalDateTime(2026, 12, 11, 9, 0), horizonDays = 60))
    }

    @Test
    fun nextOccurrenceSkipsTheOffWeekOfAnEveryOtherWeekRule() {
        val supplement =
            supplement(
                Supplement.ScheduleType.specific_days,
                scheduleDays = listOf(1),
                scheduleStartDate = "2026-12-21",
                scheduleRule = "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO",
            )
        val next = SupplementSchedule.nextOccurrence(supplement, "08:00", LocalDateTime(2026, 12, 21, 9, 0))
        assertEquals(LocalDateTime(2027, 1, 4, 8, 0), next)
    }

    @Test
    fun nextOccurrenceIsNullForARuleThatNeverComesUp() {
        // The 30th of a month, every 12 months from February: February has no 30th.
        val never =
            supplement(
                Supplement.ScheduleType.daily,
                scheduleStartDate = "2026-02-10",
                scheduleRule = "FREQ=MONTHLY;INTERVAL=12;BYMONTHDAY=30",
            )
        assertNull(SupplementSchedule.nextOccurrence(never, "08:00", LocalDateTime(2026, 12, 21, 9, 0)))
    }

    @Test
    fun occurrencesFollowTheRule() {
        val supplement = supplement(Supplement.ScheduleType.daily, scheduleStartDate = "2026-12-21", scheduleRule = "FREQ=DAILY;INTERVAL=3")
        val found = SupplementSchedule.occurrences(supplement, "08:00", LocalDateTime(2026, 12, 21, 0, 0), windowDays = 8)
        assertEquals(
            listOf(LocalDateTime(2026, 12, 21, 8, 0), LocalDateTime(2026, 12, 24, 8, 0), LocalDateTime(2026, 12, 27, 8, 0)),
            found,
        )
    }

    @Test
    fun nextDueDayAndScheduleDayWork() {
        val rule = ScheduleRule.parse("FREQ=DAILY;INTERVAL=3")
        assertEquals("2026-12-24", SupplementSchedule.nextScheduleDay(rule, "2026-12-21", "2026-12-22"))
        assertEquals(LocalDate(2026, 12, 24), SupplementSchedule.nextDueDay(rule, LocalDate(2026, 12, 21), LocalDate(2026, 12, 22)))
        assertNull(SupplementSchedule.nextScheduleDay(null, "2026-12-21", "2026-12-22"))
        assertNull(SupplementSchedule.nextScheduleDay(rule, "2026-12-21", "not a day"))
    }

    @Test
    fun dayStringsAreReadStrictly() {
        assertEquals(LocalDate(2028, 2, 29), ScheduleRule.parseDay("2028-02-29"))
        val unreadable =
            listOf(
                "2026-02-29",
                "2026-13-01",
                "2026-00-10",
                "2026-04-31",
                "2026-4-1",
                "20260401",
                "2026-04-01T00:00",
                "",
                "abcd-ef-gh",
            )
        for (bad in unreadable) {
            assertNull(ScheduleRule.parseDay(bad), "expected null for \"$bad\"")
        }
        assertNull(ScheduleRule.parseDay(null))
    }

    @Test
    fun theWeekdayOfADayIsTheServersNumbering() {
        // 2026-02-22 is a Sunday, 2026-02-23 a Monday, 2026-02-28 a Saturday.
        assertEquals(0, ScheduleRule.weekdayOf(LocalDate(2026, 2, 22)))
        assertEquals(1, ScheduleRule.weekdayOf(LocalDate(2026, 2, 23)))
        assertEquals(6, ScheduleRule.weekdayOf(LocalDate(2026, 2, 28)))
    }

    @Test
    fun theLegacyMappingIsTheNearestScheduleDueAtLeastAsOften() {
        assertEquals(
            LegacySchedule(Supplement.ScheduleType.specific_days, listOf(0, 1, 4)),
            ScheduleRule.parse("FREQ=WEEKLY;INTERVAL=3;BYDAY=MO,TH,SU")?.legacySchedule,
        )
        assertEquals(
            LegacySchedule(Supplement.ScheduleType.every_other_day, null),
            ScheduleRule.parse("FREQ=DAILY;INTERVAL=2")?.legacySchedule,
        )
        assertEquals(
            LegacySchedule(Supplement.ScheduleType.daily, null),
            ScheduleRule.parse("FREQ=MONTHLY;BYMONTHDAY=-1")?.legacySchedule,
        )
    }

    private fun supplement(
        scheduleType: Supplement.ScheduleType,
        scheduleDays: List<Int>? = null,
        scheduleStartDate: String? = null,
        isActive: Boolean = true,
        scheduleRule: String? = null,
    ) = Supplement(
        id = "s1",
        userId = "u1",
        name = "Vitamin D",
        scheduleType = scheduleType,
        scheduleDays = scheduleDays,
        scheduleStartDate = scheduleStartDate,
        isActive = isActive,
        sortOrder = 0,
        timeOfDay = null,
        ingredients = emptyList(),
        scheduleRule = scheduleRule,
    )
}
