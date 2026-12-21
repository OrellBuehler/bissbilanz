package com.bissbilanz.android.ui.components

import android.content.res.Resources
import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import com.bissbilanz.android.R
import com.bissbilanz.android.util.formatShortDate
import com.bissbilanz.model.Supplement
import com.bissbilanz.util.ScheduleFrequency
import com.bissbilanz.util.ScheduleRule
import com.bissbilanz.util.SupplementSchedule
import kotlinx.datetime.DateTimeUnit
import kotlinx.datetime.LocalDate
import kotlinx.datetime.plus

/** Localized label for a supplement's time-of-day schedule option. */
@Composable
fun timeOfDayDisplayName(value: String): String =
    when (value) {
        "morning" -> stringResource(R.string.supplement_time_morning)
        "noon" -> stringResource(R.string.supplement_time_noon)
        "evening" -> stringResource(R.string.supplement_time_evening)
        "anytime" -> stringResource(R.string.supplement_time_anytime)
        else -> value.replaceFirstChar { it.uppercase() }
    }

/** Localized label for a supplement dosage unit. Units like "mg" or "IU" are the same in both languages. */
@Composable
fun dosageUnitDisplayName(unit: String): String =
    when (unit) {
        "drops" -> stringResource(R.string.supplement_unit_drops)
        "capsules" -> stringResource(R.string.supplement_unit_capsules)
        "tablets" -> stringResource(R.string.supplement_unit_tablets)
        else -> unit
    }

/**
 * Day-of-week labels indexed by the server's `scheduleDays` encoding: 0 = Sunday
 * through 6 = Saturday, matching `formatSchedule` on the web and the `isoDayNumber % 7`
 * rotation in [com.bissbilanz.util.SupplementSchedule].
 */
@Composable
fun weekdayLabels(): List<String> =
    listOf(
        stringResource(R.string.supplement_day_sun),
        stringResource(R.string.supplement_day_mon),
        stringResource(R.string.supplement_day_tue),
        stringResource(R.string.supplement_day_wed),
        stringResource(R.string.supplement_day_thu),
        stringResource(R.string.supplement_day_fri),
        stringResource(R.string.supplement_day_sat),
    )

private val WEEKDAY_NAMES =
    listOf(
        R.string.supplement_day_sun,
        R.string.supplement_day_mon,
        R.string.supplement_day_tue,
        R.string.supplement_day_wed,
        R.string.supplement_day_thu,
        R.string.supplement_day_fri,
        R.string.supplement_day_sat,
    )

/** The resources of the composition, re-read when the configuration (the app language) changes. */
@Composable
@ReadOnlyComposable
private fun currentResources(): Resources {
    LocalConfiguration.current
    return LocalContext.current.resources
}

/**
 * A schedule in words, in the language of [resources]: "Daily", "Every other day", "Every 3
 * days", "Mon, Thu", "Every other week: Mon, Thu", "Monthly on day 1, 15", "Every 3 months on
 * the last day". The one wording every screen uses, the same as the web's `scheduleRuleLabel`
 * and the iOS `L10n.supplementScheduleLabel`.
 */
fun scheduleRuleLabel(
    rule: ScheduleRule,
    resources: Resources,
): String =
    when (rule.frequency) {
        ScheduleFrequency.DAILY ->
            when (rule.interval) {
                1 -> resources.getString(R.string.supplement_edit_daily)
                2 -> resources.getString(R.string.supplement_schedule_every_other_day)
                else -> resources.getString(R.string.supplement_schedule_every_n_days, rule.interval)
            }

        ScheduleFrequency.WEEKLY -> {
            val days =
                ScheduleRule
                    .sortedWeekdays(rule.weekdays)
                    .filter { it in WEEKDAY_NAMES.indices }
                    .joinToString(", ") { resources.getString(WEEKDAY_NAMES[it]) }
            when (rule.interval) {
                1 -> days
                2 -> resources.getString(R.string.supplement_schedule_every_other_week, days)
                else -> resources.getString(R.string.supplement_schedule_every_n_weeks, rule.interval, days)
            }
        }

        ScheduleFrequency.MONTHLY -> {
            val sorted = ScheduleRule.sortedMonthDays(rule.monthDays)
            val onlyLastDay = sorted.size == 1 && sorted.first() == ScheduleRule.LAST_DAY
            val days =
                sorted.joinToString(", ") {
                    if (it == ScheduleRule.LAST_DAY) {
                        resources.getString(R.string.supplement_schedule_month_day_last)
                    } else {
                        resources.getString(R.string.supplement_schedule_month_day, it)
                    }
                }
            when {
                rule.interval == 1 && onlyLastDay -> resources.getString(R.string.supplement_schedule_monthly_last)
                rule.interval == 1 -> resources.getString(R.string.supplement_schedule_monthly, days)
                rule.interval == 2 && onlyLastDay -> resources.getString(R.string.supplement_schedule_every_other_month_last)
                rule.interval == 2 -> resources.getString(R.string.supplement_schedule_every_other_month, days)
                onlyLastDay -> resources.getString(R.string.supplement_schedule_every_n_months_last, rule.interval)
                else -> resources.getString(R.string.supplement_schedule_every_n_months, rule.interval, days)
            }
        }
    }

@Composable
fun scheduleRuleLabel(rule: ScheduleRule): String = scheduleRuleLabel(rule, currentResources())

/**
 * Localized one-line summary of a supplement's schedule: the label of its recurrence rule, or,
 * for a weekly schedule that has no day (never due), "No days set" rather than silently
 * looking like "daily".
 */
@Composable
fun scheduleDisplayName(supplement: Supplement): String {
    val rule = SupplementSchedule.rule(supplement)
    return if (rule == null) stringResource(R.string.supplement_schedule_no_days) else scheduleRuleLabel(rule)
}

/** "today", "tomorrow" or the date of [day], for the end of a sentence ("Next dose: today"). */
@Composable
fun scheduleDayText(
    day: LocalDate,
    today: LocalDate,
): String =
    when (day) {
        today -> stringResource(R.string.weight_widget_today).lowercase()
        today.plus(1, DateTimeUnit.DAY) -> stringResource(R.string.dashboard_tomorrow).lowercase()
        else -> formatShortDate(day)
    }
