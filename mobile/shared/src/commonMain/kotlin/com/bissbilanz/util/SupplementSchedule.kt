package com.bissbilanz.util

import com.bissbilanz.api.generated.model.Supplement
import kotlinx.datetime.LocalDate
import kotlinx.datetime.LocalDateTime
import kotlinx.datetime.LocalTime
import kotlinx.datetime.number

enum class ScheduleFrequency(
    val code: String,
    val maxInterval: Int,
) {
    DAILY("DAILY", 365),
    WEEKLY("WEEKLY", 52),
    MONTHLY("MONTHLY", 12),
    ;

    companion object {
        fun fromCode(code: String?): ScheduleFrequency? = entries.firstOrNull { it.code == code }
    }
}

/**
 * `scheduleType` and `scheduleDays` as a build that does not know the rule reads them: the
 * nearest schedule that is due at least as often.
 */
data class LegacySchedule(
    val scheduleType: Supplement.ScheduleType,
    val scheduleDays: List<Int>?,
)

/**
 * A supplement's schedule as a recurrence rule: a subset of iCalendar's RRULE (`FREQ=DAILY`,
 * `WEEKLY` or `MONTHLY`, `INTERVAL`, `BYDAY` for weekly, `BYMONTHDAY` for monthly) counted from
 * the supplement's `scheduleStartDate`. [weekdays] use the server's Sun=0..Sat=6 numbering and
 * are kept Monday first, [monthDays] are 1..31 with [LAST_DAY] (-1) for the month's last day,
 * last.
 *
 * Mirrors `src/lib/utils/supplement-schedule.ts` on the web and
 * `iosApp/PhoneShared/Utilities/SupplementSchedule.swift` on iOS; `SharedFixturesTest` pins all
 * of it against `tests/fixtures/shared/supplement-schedule.json`. Days are plain calendar days,
 * never instants, so daylight saving changes nothing.
 */
data class ScheduleRule(
    val frequency: ScheduleFrequency,
    val interval: Int = 1,
    val weekdays: List<Int> = emptyList(),
    val monthDays: List<Int> = emptyList(),
) {
    /**
     * The canonical text: `FREQ`, then `INTERVAL` when above 1, then `BYDAY` Monday first or
     * `BYMONTHDAY` ascending with -1 last.
     */
    fun format(): String {
        val parts = mutableListOf("FREQ=${frequency.code}")
        if (interval > 1) parts.add("INTERVAL=$interval")
        when (frequency) {
            ScheduleFrequency.DAILY -> Unit

            ScheduleFrequency.WEEKLY ->
                parts.add(
                    "BYDAY=" +
                        sortedWeekdays(weekdays)
                            .filter { it in WEEKDAY_CODES.indices }
                            .joinToString(",") { WEEKDAY_CODES[it] },
                )

            ScheduleFrequency.MONTHLY -> parts.add("BYMONTHDAY=" + sortedMonthDays(monthDays).joinToString(","))
        }
        return parts.joinToString(";")
    }

    /** What `scheduleType` and `scheduleDays` are set to for builds that do not know the rule. */
    val legacySchedule: LegacySchedule
        get() =
            when {
                frequency == ScheduleFrequency.WEEKLY ->
                    LegacySchedule(Supplement.ScheduleType.specific_days, weekdays.sorted())

                frequency == ScheduleFrequency.DAILY && interval == 2 ->
                    LegacySchedule(Supplement.ScheduleType.every_other_day, null)

                else -> LegacySchedule(Supplement.ScheduleType.daily, null)
            }

    /**
     * Whether [day] is due. A day is in the cycle when the days (daily), weeks (weekly, Monday
     * to Sunday, so a start on any day anchors its whole week) or calendar months (monthly)
     * since [start] are a multiple of the interval; the count runs backwards before the start,
     * and an interval of 1, no start or an unreadable one is always in the cycle. A month
     * without the day (the 31st in April) is skipped.
     */
    fun isDue(
        day: LocalDate,
        start: LocalDate?,
    ): Boolean {
        val epochDay = day.epochDay()
        return when (frequency) {
            ScheduleFrequency.DAILY -> inCycle(start) { epochDay - it.epochDay() }

            ScheduleFrequency.WEEKLY ->
                weekdayOf(day) in weekdays && inCycle(start) { weekIndex(epochDay) - weekIndex(it.epochDay()) }

            ScheduleFrequency.MONTHLY -> {
                val last = day.day == lengthOfMonth(day.year, day.month.number)
                (day.day in monthDays || (last && LAST_DAY in monthDays)) &&
                    inCycle(start) { monthIndex(day) - monthIndex(it) }
            }
        }
    }

    private inline fun inCycle(
        start: LocalDate?,
        elapsed: (LocalDate) -> Int,
    ): Boolean = interval == 1 || start == null || elapsed(start).mod(interval) == 0

    companion object {
        const val LAST_DAY = -1
        const val MAX_LENGTH = 120
        const val HORIZON_DAYS = 400

        private val WEEKDAY_CODES = listOf("SU", "MO", "TU", "WE", "TH", "FR", "SA")

        /** The weekday of [day] in the server's numbering: Sunday 0 to Saturday 6. */
        fun weekdayOf(day: LocalDate): Int = (day.epochDay() + 4).mod(7)

        /** 0 for Monday .. 6 for Sunday: the order weekdays are listed and weeks are counted in. */
        fun mondayIndex(weekday: Int): Int = (weekday + 6) % 7

        fun sortedWeekdays(days: Iterable<Int>): List<Int> = days.distinct().sortedBy { mondayIndex(it) }

        fun sortedMonthDays(days: Iterable<Int>): List<Int> = days.distinct().sortedBy { if (it == LAST_DAY) 32 else it }

        /**
         * The rule a text describes, or null when it is not one: reading is lenient (case,
         * spaces, an `RRULE:` prefix, part order, repeated days), everything outside the subset
         * is refused.
         */
        fun parse(text: String?): ScheduleRule? {
            if (text == null || text.length > MAX_LENGTH) return null
            val body = text.trim().uppercase().removePrefix("RRULE:")
            if (body.isEmpty()) return null

            val parts = mutableMapOf<String, String>()
            for (part in body.split(';')) {
                val at = part.indexOf('=')
                if (at <= 0) return null
                val key = part.substring(0, at).trim()
                val value = part.substring(at + 1).trim()
                if (value.isEmpty() || key in parts) return null
                parts[key] = value
            }

            val frequency = ScheduleFrequency.fromCode(parts.remove("FREQ")) ?: return null

            var interval = 1
            parts.remove("INTERVAL")?.let { raw ->
                val parsed = wholeNumber(raw)
                if (parsed == null || parsed < 1 || parsed > frequency.maxInterval) return null
                interval = parsed
            }

            var weekdays = emptyList<Int>()
            parts.remove("BYDAY")?.let { raw ->
                if (frequency != ScheduleFrequency.WEEKLY) return null
                val days = raw.split(',').map { WEEKDAY_CODES.indexOf(it.trim()) }
                if (-1 in days) return null
                weekdays = sortedWeekdays(days)
            }

            var monthDays = emptyList<Int>()
            parts.remove("BYMONTHDAY")?.let { raw ->
                if (frequency != ScheduleFrequency.MONTHLY) return null
                val days = raw.split(',').map { wholeNumber(it.trim()) }
                if (days.any { it == null || !(it == LAST_DAY || it in 1..31) }) return null
                monthDays = sortedMonthDays(days.filterNotNull())
            }

            if (parts.isNotEmpty()) return null
            if (frequency == ScheduleFrequency.WEEKLY && weekdays.isEmpty()) return null
            if (frequency == ScheduleFrequency.MONTHLY && monthDays.isEmpty()) return null
            return ScheduleRule(frequency, interval, weekdays, monthDays)
        }

        /** [text] in canonical form, or null when it is not a readable rule. */
        fun normalize(text: String?): String? = parse(text)?.format()

        /**
         * The rule `scheduleType` and `scheduleDays` describe, or null when they describe none
         * (a weekly schedule without a usable day).
         */
        fun fromLegacy(
            scheduleType: Supplement.ScheduleType,
            scheduleDays: List<Int>?,
        ): ScheduleRule? =
            when (scheduleType) {
                Supplement.ScheduleType.daily -> ScheduleRule(ScheduleFrequency.DAILY)

                Supplement.ScheduleType.every_other_day -> ScheduleRule(ScheduleFrequency.DAILY, interval = 2)

                Supplement.ScheduleType.weekly, Supplement.ScheduleType.specific_days -> {
                    val days = scheduleDays.orEmpty().filter { it in 0..6 }
                    if (days.isEmpty()) null else ScheduleRule(ScheduleFrequency.WEEKLY, weekdays = sortedWeekdays(days))
                }
            }

        /** An optional minus and one to four ASCII digits, nothing else. */
        private fun wholeNumber(text: String): Int? {
            val digits = if (text.startsWith("-")) text.substring(1) else text
            if (digits.length !in 1..4 || !digits.all { it in '0'..'9' }) return null
            return text.toInt()
        }

        /** A strict "YYYY-MM-DD"; anything else, and a day the calendar does not have, is null. */
        fun parseDay(text: String?): LocalDate? {
            if (text == null || text.length != 10 || text[4] != '-' || text[7] != '-') return null
            val year = digitsOf(text, 0, 4) ?: return null
            val month = digitsOf(text, 5, 7) ?: return null
            val day = digitsOf(text, 8, 10) ?: return null
            if (month !in 1..12 || day < 1 || day > lengthOfMonth(year, month)) return null
            return LocalDate(year, month, day)
        }

        private fun digitsOf(
            text: String,
            from: Int,
            to: Int,
        ): Int? {
            var value = 0
            for (index in from until to) {
                val char = text[index]
                if (char !in '0'..'9') return null
                value = value * 10 + (char - '0')
            }
            return value
        }

        private fun lengthOfMonth(
            year: Int,
            month: Int,
        ): Int =
            when (month) {
                2 -> if ((year % 4 == 0 && year % 100 != 0) || year % 400 == 0) 29 else 28
                4, 6, 9, 11 -> 30
                else -> 31
            }

        private fun LocalDate.epochDay(): Int = toEpochDays().toInt()

        private fun weekIndex(epochDay: Int): Int = (epochDay + 3).floorDiv(7)

        private fun monthIndex(day: LocalDate): Int = day.year * 12 + day.month.number
    }
}

/**
 * Schedule maths for supplements — which days a supplement is due, when its reminder times fall
 * and when it is next due. A supplement's schedule is its [ScheduleRule]: the `scheduleRule`
 * text when it can be read, otherwise the rule `scheduleType` and `scheduleDays` describe.
 * Mirrors `src/lib/utils/supplement-schedule.ts` on the web and
 * `iosApp/PhoneShared/Utilities/SupplementSchedule.swift` on iOS — the three must agree.
 */
object SupplementSchedule {
    /**
     * How far ahead [nextOccurrence] will look before giving up: as far as the rule's own
     * next-due-day search ([ScheduleRule.HORIZON_DAYS]), since a rule can be due as rarely as
     * once a year and Android arms only the next alarm.
     */
    const val DEFAULT_HORIZON_DAYS = ScheduleRule.HORIZON_DAYS

    /** The rule a supplement follows: [scheduleRule] when readable, else the legacy fields' rule. */
    fun rule(
        scheduleRule: String?,
        scheduleType: Supplement.ScheduleType,
        scheduleDays: List<Int>?,
    ): ScheduleRule? = ScheduleRule.parse(scheduleRule) ?: ScheduleRule.fromLegacy(scheduleType, scheduleDays)

    fun rule(supplement: Supplement): ScheduleRule? = rule(supplement.scheduleRule, supplement.scheduleType, supplement.scheduleDays)

    /** Whether [rule] is due on [day] ("YYYY-MM-DD"). No rule or an unreadable day is never due. */
    fun isScheduleDue(
        rule: ScheduleRule?,
        startDate: String?,
        day: String,
    ): Boolean {
        val on = ScheduleRule.parseDay(day) ?: return false
        return rule?.isDue(on, ScheduleRule.parseDay(startDate)) ?: false
    }

    /**
     * The first day on or after [from] that [rule] is due, looking [ScheduleRule.HORIZON_DAYS]
     * ahead; null when there is none (a rule that never comes up, an unreadable day).
     */
    fun nextScheduleDay(
        rule: ScheduleRule?,
        startDate: String?,
        from: String,
    ): String? {
        val first = ScheduleRule.parseDay(from) ?: return null
        return nextDueDay(rule, ScheduleRule.parseDay(startDate), first)?.toString()
    }

    /** [nextScheduleDay] on dates: the first day on or after [from] that [rule] is due, or null. */
    fun nextDueDay(
        rule: ScheduleRule?,
        start: LocalDate?,
        from: LocalDate,
    ): LocalDate? {
        if (rule == null) return null
        var day = from
        repeat(ScheduleRule.HORIZON_DAYS + 1) {
            if (rule.isDue(day, start)) return day
            day = day.plusDays(1)
        }
        return null
    }

    /**
     * Determine if a supplement is due on a given date: through its rule, so a weekly one only
     * on its days, an every-other-week one every second week, a monthly one on its day of the
     * month. Without a readable schedule (a weekly one with no day) it is never due.
     */
    fun isSupplementDue(
        scheduleType: Supplement.ScheduleType,
        scheduleDays: List<Int>?,
        scheduleStartDate: String?,
        date: LocalDate,
        scheduleRule: String? = null,
    ): Boolean =
        rule(scheduleRule, scheduleType, scheduleDays)
            ?.isDue(date, ScheduleRule.parseDay(scheduleStartDate)) ?: false

    fun isDueOn(
        supplement: Supplement,
        date: LocalDate,
    ): Boolean =
        isSupplementDue(
            supplement.scheduleType,
            supplement.scheduleDays,
            supplement.scheduleStartDate,
            date,
            supplement.scheduleRule,
        )

    /**
     * Strictly parse an `HH:MM` wall-clock reminder time. Returns null on anything else so a
     * corrupted server value degrades to "no reminder" instead of crashing the scheduler.
     */
    fun parseReminderTime(hhmm: String): LocalTime? {
        if (hhmm.length != 5 || hhmm[2] != ':') return null
        val hour = hhmm.substring(0, 2).toIntOrNull() ?: return null
        val minute = hhmm.substring(3, 5).toIntOrNull() ?: return null
        if (hour !in 0..23 || minute !in 0..59) return null
        return LocalTime(hour, minute)
    }

    /**
     * The first due-day occurrence of [hhmm] strictly after [from], or null when the supplement
     * is inactive, the time is unparseable, or nothing falls inside [horizonDays] (a weekly
     * schedule without a day is never due, a monthly one can be due once a year).
     */
    fun nextOccurrence(
        supplement: Supplement,
        hhmm: String,
        from: LocalDateTime,
        horizonDays: Int = DEFAULT_HORIZON_DAYS,
    ): LocalDateTime? {
        if (!supplement.isActive) return null
        val time = parseReminderTime(hhmm) ?: return null
        val rule = rule(supplement) ?: return null
        val start = ScheduleRule.parseDay(supplement.scheduleStartDate)
        var day = from.date
        repeat(horizonDays + 1) {
            if (rule.isDue(day, start)) {
                val candidate = LocalDateTime(day, time)
                if (candidate > from) return candidate
            }
            day = day.plusDays(1)
        }
        return null
    }

    /**
     * Every due-day occurrence of [hhmm] in `[from, from + windowDays)`, ascending. Used by the
     * iOS-style rolling window; Android arms only [nextOccurrence].
     */
    fun occurrences(
        supplement: Supplement,
        hhmm: String,
        from: LocalDateTime,
        windowDays: Int,
    ): List<LocalDateTime> {
        if (!supplement.isActive) return emptyList()
        val time = parseReminderTime(hhmm) ?: return emptyList()
        val rule = rule(supplement) ?: return emptyList()
        val start = ScheduleRule.parseDay(supplement.scheduleStartDate)
        val result = mutableListOf<LocalDateTime>()
        var day = from.date
        repeat(windowDays) {
            if (rule.isDue(day, start)) {
                val candidate = LocalDateTime(day, time)
                if (candidate > from) result.add(candidate)
            }
            day = day.plusDays(1)
        }
        return result
    }
}

private fun LocalDate.plusDays(days: Int): LocalDate = LocalDate.fromEpochDays(toEpochDays() + days)
