package com.bissbilanz.util

import com.bissbilanz.api.generated.model.Supplement
import kotlinx.datetime.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The supplement editor's schedule state and how it maps to and from a rule. The same cases
 * the iOS `SupplementScheduleDraft` and the web `schedule-editor.ts` hold to.
 */
class SupplementScheduleDraftTest {
    // 2026-12-21 is a Monday.
    private val today = "2026-12-21"

    private fun draft() = SupplementScheduleDraft(today)

    @Test
    fun aNewSupplementIsDaily() {
        val draft = draft()

        assertEquals("FREQ=DAILY", draft.ruleText)
        assertEquals(LegacySchedule(Supplement.ScheduleType.daily, null), draft.legacySchedule)
        assertTrue(draft.isValid)
        assertFalse(draft.needsStartDate)
        assertNull(draft.scheduleStartDate)
        assertEquals(LocalDate(2026, 12, 21), draft.nextDueDay)
    }

    @Test
    fun everyOtherDayCountsFromAStartDay() {
        val draft = draft().withInterval(2).withStartDay("2026-12-22")

        assertEquals("FREQ=DAILY;INTERVAL=2", draft.ruleText)
        assertEquals(LegacySchedule(Supplement.ScheduleType.every_other_day, null), draft.legacySchedule)
        assertTrue(draft.needsStartDate)
        assertEquals("2026-12-22", draft.scheduleStartDate)
        // Today is the day before the start, so the cycle runs backwards: not due until the 22nd.
        assertEquals(LocalDate(2026, 12, 22), draft.nextDueDay)
    }

    @Test
    fun theIntervalStaysWithinTheUnit() {
        assertEquals(1, draft().withInterval(0).interval)
        assertEquals(1, draft().withInterval(-4).interval)
        assertEquals(365, draft().withInterval(4000).interval)
        assertEquals(52, draft().withFrequency(ScheduleFrequency.WEEKLY).withInterval(400).interval)
        assertEquals(12, draft().withFrequency(ScheduleFrequency.MONTHLY).withInterval(400).interval)
    }

    @Test
    fun switchingToAShorterUnitKeepsTheIntervalWithinIt() {
        val weeks = draft().withInterval(100).withFrequency(ScheduleFrequency.WEEKLY)
        assertEquals(52, weeks.interval)
        assertEquals(12, weeks.withFrequency(ScheduleFrequency.MONTHLY).interval)
    }

    @Test
    fun weeksStartOnTodaysWeekdayAndNeedOne() {
        val weeks = draft().withFrequency(ScheduleFrequency.WEEKLY)

        // A Monday is 1 in the server's Sunday-first numbering.
        assertEquals(setOf(1), weeks.weekdays)
        assertEquals("FREQ=WEEKLY;BYDAY=MO", weeks.ruleText)

        val none = weeks.toggleWeekday(1)
        assertTrue(none.isMissingDays)
        assertFalse(none.isValid)
        assertNull(none.rule)
        assertNull(none.ruleText)
        assertNull(none.legacySchedule)
        assertNull(none.nextDueDay)
    }

    @Test
    fun weekdaysAreListedMondayFirst() {
        val weeks =
            draft()
                .withFrequency(ScheduleFrequency.WEEKLY)
                .toggleWeekday(0)
                .toggleWeekday(4)
                .withInterval(2)

        assertEquals("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH,SU", weeks.ruleText)
        // An old build reads every week on those days, Sunday first.
        assertEquals(LegacySchedule(Supplement.ScheduleType.specific_days, listOf(0, 1, 4)), weeks.legacySchedule)
    }

    @Test
    fun monthsStartOnTodaysDayOfTheMonth() {
        val months = draft().withFrequency(ScheduleFrequency.MONTHLY)

        assertEquals(setOf(21), months.monthDays)
        assertEquals("FREQ=MONTHLY;BYMONTHDAY=21", months.ruleText)
        assertEquals(LegacySchedule(Supplement.ScheduleType.daily, null), months.legacySchedule)
    }

    @Test
    fun theLastDayIsListedLastAndWarnsNothing() {
        val months =
            draft()
                .withFrequency(ScheduleFrequency.MONTHLY)
                .toggleMonthDay(ScheduleRule.LAST_DAY)
                .toggleMonthDay(1)

        assertEquals("FREQ=MONTHLY;BYMONTHDAY=1,21,-1", months.ruleText)
        assertFalse(months.hasShortMonthDay)
    }

    @Test
    fun aDayThatSomeMonthsLackIsFlagged() {
        val months = draft().withFrequency(ScheduleFrequency.MONTHLY)

        assertFalse(months.hasShortMonthDay)
        assertTrue(months.toggleMonthDay(29).hasShortMonthDay)
        assertTrue(months.toggleMonthDay(31).hasShortMonthDay)
        assertFalse(months.toggleMonthDay(28).hasShortMonthDay)
        // Only Months can skip a month.
        assertFalse(months.toggleMonthDay(31).withFrequency(ScheduleFrequency.DAILY).hasShortMonthDay)
    }

    @Test
    fun monthsNeedADay() {
        val none = draft().withFrequency(ScheduleFrequency.MONTHLY).toggleMonthDay(21)

        assertTrue(none.isMissingDays)
        assertNull(none.ruleText)
    }

    @Test
    fun eachUnitKeepsItsOwnPicks() {
        val draft =
            draft()
                .withFrequency(ScheduleFrequency.WEEKLY)
                .toggleWeekday(3)
                .withFrequency(ScheduleFrequency.MONTHLY)
                .toggleMonthDay(15)
                .withFrequency(ScheduleFrequency.WEEKLY)

        assertEquals("FREQ=WEEKLY;BYDAY=MO,WE", draft.ruleText)
        assertEquals("FREQ=MONTHLY;BYMONTHDAY=15,21", draft.withFrequency(ScheduleFrequency.MONTHLY).ruleText)
    }

    @Test
    fun theNextDueDayCountsFromToday() {
        // The default day (today's 21st) is dropped for the last day: the 31st is next.
        val lastDay =
            draft()
                .withFrequency(ScheduleFrequency.MONTHLY)
                .toggleMonthDay(21)
                .toggleMonthDay(ScheduleRule.LAST_DAY)
        assertEquals(LocalDate(2026, 12, 31), lastDay.nextDueDay)

        // Every 12 months on the 10th, counted from this 10th: a year after it.
        val yearly =
            draft()
                .withFrequency(ScheduleFrequency.MONTHLY)
                .toggleMonthDay(21)
                .toggleMonthDay(10)
                .withInterval(12)
                .withStartDay("2026-12-10")
        assertEquals(LocalDate(2027, 12, 10), yearly.nextDueDay)
    }

    @Test
    fun aRuleThatNeverComesUpHasNoNextDay() {
        val never =
            draft()
                .withFrequency(ScheduleFrequency.MONTHLY)
                .toggleMonthDay(21)
                .toggleMonthDay(30)
                .withInterval(12)
                .withStartDay("2026-02-10")

        assertTrue(never.isValid)
        assertNull(never.nextDueDay)
    }

    @Test
    fun anExistingSupplementOpensWithItsRule() {
        val supplement =
            supplement(
                scheduleType = Supplement.ScheduleType.specific_days,
                scheduleDays = listOf(1),
                scheduleStartDate = "2026-12-14",
                scheduleRule = "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH",
            )

        val draft = SupplementScheduleDraft.of(supplement, today)

        assertEquals(ScheduleFrequency.WEEKLY, draft.frequency)
        assertEquals(2, draft.interval)
        assertEquals(setOf(1, 4), draft.weekdays)
        assertEquals("2026-12-14", draft.startDay)
        assertEquals("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH", draft.ruleText)
        assertEquals("2026-12-14", draft.scheduleStartDate)
    }

    @Test
    fun anOlderSupplementOpensWithTheRuleItsLegacyFieldsDescribe() {
        val everyOther =
            SupplementScheduleDraft.of(
                supplement(Supplement.ScheduleType.every_other_day, scheduleStartDate = "2026-12-01"),
                today,
            )
        assertEquals("FREQ=DAILY;INTERVAL=2", everyOther.ruleText)
        assertEquals("2026-12-01", everyOther.startDay)

        val days = SupplementScheduleDraft.of(supplement(Supplement.ScheduleType.specific_days, scheduleDays = listOf(5, 1)), today)
        assertEquals("FREQ=WEEKLY;BYDAY=MO,FR", days.ruleText)
    }

    @Test
    fun aSupplementWithoutADayOpensOnWeeksAskingForOne() {
        val draft = SupplementScheduleDraft.of(supplement(Supplement.ScheduleType.weekly, scheduleDays = emptyList()), today)

        assertEquals(ScheduleFrequency.WEEKLY, draft.frequency)
        assertTrue(draft.weekdays.isEmpty())
        assertFalse(draft.isValid)
    }

    @Test
    fun anUnreadableStartDateFallsBackToToday() {
        val draft = SupplementScheduleDraft.of(supplement(Supplement.ScheduleType.daily, scheduleStartDate = "2026-02-30"), today)
        assertEquals(today, draft.startDay)

        val none = SupplementScheduleDraft.of(supplement(Supplement.ScheduleType.daily), today)
        assertEquals(today, none.startDay)
    }

    private fun supplement(
        scheduleType: Supplement.ScheduleType,
        scheduleDays: List<Int>? = null,
        scheduleStartDate: String? = null,
        scheduleRule: String? = null,
    ) = Supplement(
        id = "s1",
        userId = "u1",
        name = "Vitamin D",
        scheduleType = scheduleType,
        scheduleDays = scheduleDays,
        scheduleStartDate = scheduleStartDate,
        isActive = true,
        sortOrder = 0,
        timeOfDay = null,
        ingredients = emptyList(),
        scheduleRule = scheduleRule,
    )
}
