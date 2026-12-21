package com.bissbilanz.util

import com.bissbilanz.api.generated.model.Supplement
import kotlinx.datetime.LocalDate

/**
 * What the supplement editor's schedule fields hold while the sheet is open, and how it maps to
 * and from a [ScheduleRule]. Weekdays use the server's Sun=0..Sat=6 numbering, month days are
 * 1..31 with [ScheduleRule.LAST_DAY] (-1); each frequency keeps its own picks, so switching to
 * Weeks and back loses nothing. Mirrors the iOS `SupplementScheduleDraft` and the web
 * `schedule-editor.ts`.
 *
 * [today] is the day the sheet opened on: what an empty pick defaults to and the next due day
 * counts from.
 */
data class SupplementScheduleDraft(
    val today: String,
    val frequency: ScheduleFrequency = ScheduleFrequency.DAILY,
    val interval: Int = 1,
    val weekdays: Set<Int> = emptySet(),
    val monthDays: Set<Int> = emptySet(),
    val startDay: String = today,
) {
    /**
     * Switches the unit. The interval keeps to the new unit's maximum, and a unit with nothing
     * picked starts on today's weekday or day of the month.
     */
    fun withFrequency(newValue: ScheduleFrequency): SupplementScheduleDraft {
        val day = ScheduleRule.parseDay(today)
        return copy(
            frequency = newValue,
            interval = interval.coerceAtMost(newValue.maxInterval),
            weekdays =
                if (newValue == ScheduleFrequency.WEEKLY && weekdays.isEmpty() && day != null) {
                    setOf(ScheduleRule.weekdayOf(day))
                } else {
                    weekdays
                },
            monthDays =
                if (newValue == ScheduleFrequency.MONTHLY && monthDays.isEmpty() && day != null) {
                    setOf(day.day)
                } else {
                    monthDays
                },
        )
    }

    fun withInterval(newValue: Int): SupplementScheduleDraft = copy(interval = newValue.coerceIn(1, frequency.maxInterval))

    fun toggleWeekday(day: Int): SupplementScheduleDraft = copy(weekdays = weekdays.toggled(day))

    fun toggleMonthDay(day: Int): SupplementScheduleDraft = copy(monthDays = monthDays.toggled(day))

    fun withStartDay(day: String): SupplementScheduleDraft = copy(startDay = day)

    /** The rule the fields describe; null while Weeks has no weekday or Months no day. */
    val rule: ScheduleRule?
        get() {
            val count = interval.coerceIn(1, frequency.maxInterval)
            return when (frequency) {
                ScheduleFrequency.DAILY -> ScheduleRule(ScheduleFrequency.DAILY, count)

                ScheduleFrequency.WEEKLY -> {
                    if (weekdays.isEmpty()) {
                        null
                    } else {
                        ScheduleRule(ScheduleFrequency.WEEKLY, count, weekdays = ScheduleRule.sortedWeekdays(weekdays))
                    }
                }

                ScheduleFrequency.MONTHLY -> {
                    if (monthDays.isEmpty()) {
                        null
                    } else {
                        ScheduleRule(ScheduleFrequency.MONTHLY, count, monthDays = ScheduleRule.sortedMonthDays(monthDays))
                    }
                }
            }
        }

    /** Weeks or Months with nothing picked: the sheet cannot be saved. */
    val isMissingDays: Boolean get() = rule == null

    val isValid: Boolean get() = rule != null

    /** Every other day or week or month, and so on, needs a day to count from. */
    val needsStartDate: Boolean get() = interval > 1

    /** The day the cycle is counted from, only when there is a cycle. */
    val scheduleStartDate: String? get() = if (needsStartDate) startDay else null

    /** 29, 30 or 31 is picked, so some months do not have the day. */
    val hasShortMonthDay: Boolean get() = frequency == ScheduleFrequency.MONTHLY && monthDays.any { it >= 29 }

    /** The first day on or after [today] the schedule is due. */
    val nextDueDay: LocalDate?
        get() {
            val from = ScheduleRule.parseDay(today) ?: return null
            return SupplementSchedule.nextDueDay(rule, ScheduleRule.parseDay(scheduleStartDate), from)
        }

    /** The canonical `scheduleRule` text to store. */
    val ruleText: String? get() = rule?.format()

    /** `scheduleType` and `scheduleDays` as builds that do not know the rule read them. */
    val legacySchedule: LegacySchedule? get() = rule?.legacySchedule

    companion object {
        /**
         * A supplement's schedule. No rule means a weekly schedule without a day (the only
         * legacy schedule that has none), so the draft starts on Weeks with nothing picked and
         * asks for a day.
         */
        fun of(
            rule: ScheduleRule?,
            startDate: String?,
            today: String,
        ): SupplementScheduleDraft {
            val start = ScheduleRule.parseDay(startDate)?.toString() ?: today
            if (rule == null) return SupplementScheduleDraft(today, ScheduleFrequency.WEEKLY, startDay = start)
            return SupplementScheduleDraft(
                today = today,
                frequency = rule.frequency,
                interval = rule.interval,
                weekdays = rule.weekdays.toSet(),
                monthDays = rule.monthDays.toSet(),
                startDay = start,
            )
        }

        fun of(
            supplement: Supplement,
            today: String,
        ): SupplementScheduleDraft = of(SupplementSchedule.rule(supplement), supplement.scheduleStartDate, today)

        private fun Set<Int>.toggled(value: Int): Set<Int> = if (value in this) this - value else this + value
    }
}
