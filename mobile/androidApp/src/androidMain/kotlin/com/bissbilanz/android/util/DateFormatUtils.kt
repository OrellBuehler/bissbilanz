package com.bissbilanz.android.util

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import com.bissbilanz.android.R
import kotlinx.datetime.DateTimeUnit
import kotlinx.datetime.DayOfWeek
import kotlinx.datetime.LocalDate
import kotlinx.datetime.Month
import kotlinx.datetime.TimeZone
import kotlinx.datetime.atStartOfDayIn
import kotlinx.datetime.isoDayNumber
import kotlinx.datetime.minus
import kotlinx.datetime.number
import kotlinx.datetime.plus
import kotlinx.datetime.toLocalDateTime
import kotlinx.datetime.todayIn
import java.time.chrono.IsoChronology
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeFormatterBuilder
import java.time.format.FormatStyle
import java.time.format.TextStyle
import java.util.Locale
import kotlin.time.Clock
import kotlin.time.Instant

/** Locale-aware month name (e.g. "January" / "Januar"), replacing the raw enum constant name. */
fun Month.displayName(style: TextStyle = TextStyle.FULL): String =
    java.time.Month
        .of(this.number)
        .getDisplayName(style, Locale.getDefault())

/** Locale-aware weekday name (e.g. "Mon" / "Mo."), replacing the raw enum constant name. */
fun DayOfWeek.displayName(style: TextStyle = TextStyle.SHORT): String =
    java.time.DayOfWeek
        .of(this.isoDayNumber)
        .getDisplayName(style, Locale.getDefault())

private val twoDigitYear = Regex("(?<!y)yy(?!y)")

/**
 * Numeric short date in the locale's own order and separators ("03.09.2026" in German,
 * "9/3/2026" in en-US). The platform's SHORT style abbreviates the year to two digits, so
 * it is widened to keep the date unambiguous. Never wraps in a button, unlike the long form.
 */
fun formatShortDate(
    date: LocalDate,
    locale: Locale = Locale.getDefault(),
): String {
    val pattern =
        DateTimeFormatterBuilder
            .getLocalizedDateTimePattern(FormatStyle.SHORT, null, IsoChronology.INSTANCE, locale)
            .replace(twoDigitYear, "yyyy")
    return DateTimeFormatter
        .ofPattern(pattern, locale)
        .format(java.time.LocalDate.of(date.year, date.month.number, date.day))
}

/** Numeric day and month without the year ("30.11." in German, "11/30" in English), for ranges. */
fun formatDayMonth(
    date: LocalDate,
    locale: Locale = Locale.getDefault(),
): String =
    DateTimeFormatter
        .ofPattern(
            android.text.format.DateFormat
                .getBestDateTimePattern(locale, "dM"),
            locale,
        ).format(java.time.LocalDate.of(date.year, date.month.number, date.day))

/** "24.11. – 30.11.": the [days] days ending on [end], as an insights range eyebrow. */
fun formatDayRange(
    end: LocalDate,
    days: Int,
): String = "${formatDayMonth(end.minus(days - 1, DateTimeUnit.DAY))} – ${formatDayMonth(end)}"

/**
 * Abbreviated month and year for a month header ("Okt. 2026" / "Oct 2026"); the full
 * month name is too wide for a header between two arrow buttons in German.
 */
fun formatMonthYear(
    year: Int,
    month: Month,
    locale: Locale = Locale.getDefault(),
): String = "${java.time.Month.of(month.number).getDisplayName(TextStyle.SHORT, locale)} $year"

/** Time until [slackMs] after the next local midnight, for re-checking which day is "today". */
fun millisUntilNextDay(
    timeZone: TimeZone = TimeZone.currentSystemDefault(),
    slackMs: Long = 1_000,
): Long {
    val nextMidnight =
        Clock.System
            .todayIn(timeZone)
            .plus(1, DateTimeUnit.DAY)
            .atStartOfDayIn(timeZone)
    return (nextMidnight - Clock.System.now()).inWholeMilliseconds.coerceAtLeast(0) + slackMs
}

/**
 * [formatShortDate] for the "2026-10-03" strings the API and local database hand out. Anything
 * that is not an ISO date is shown unchanged rather than hidden.
 */
fun formatIsoDate(iso: String): String = runCatching { LocalDate.parse(iso.take(10)) }.getOrNull()?.let { formatShortDate(it) } ?: iso

fun formatIsoDateTime(
    iso: String,
    timeZone: TimeZone = TimeZone.currentSystemDefault(),
    locale: Locale = Locale.getDefault(),
): String {
    val local = Instant.parseOrNull(iso)?.toLocalDateTime(timeZone) ?: return iso
    val time =
        DateTimeFormatter
            .ofLocalizedTime(FormatStyle.SHORT)
            .withLocale(locale)
            .format(java.time.LocalTime.of(local.hour, local.minute))
    return "${formatShortDate(local.date, locale)} $time"
}

fun formatIsoTime(
    iso: String,
    timeZone: TimeZone = TimeZone.currentSystemDefault(),
    onDay: String? = null,
): String? {
    val local = Instant.parseOrNull(iso)?.toLocalDateTime(timeZone) ?: return null
    if (onDay != null && local.date.toString() != onDay) return null
    return "${local.hour.toString().padStart(2, '0')}:${local.minute.toString().padStart(2, '0')}"
}

/**
 * A single day in a header eyebrow, as the Ledger mockups set it: weekday, day and short
 * month in the app language ("Monday, 30 Nov" / "Montag, 30. Nov."), with the year only
 * when it is not [today]'s. The one place a date is spelled out; rows, buttons and pickers
 * stay numeric ([formatShortDate]).
 */
fun formatHeaderDay(
    date: LocalDate,
    today: LocalDate = Clock.System.todayIn(TimeZone.currentSystemDefault()),
    locale: Locale = Locale.getDefault(),
): String {
    val base = if (locale.language == "de") "EEEE, d. MMM" else "EEEE, d MMM"
    val pattern = if (date.year == today.year) base else "$base yyyy"
    return DateTimeFormatter
        .ofPattern(pattern, locale)
        .format(java.time.LocalDate.of(date.year, date.month.number, date.day))
}

/** [dayLabel] for a header eyebrow: "Today" / "Yesterday" / "Tomorrow", otherwise [formatHeaderDay]. */
@Composable
fun headerDayLabel(date: LocalDate): String {
    val today = Clock.System.todayIn(TimeZone.currentSystemDefault())
    return when (date) {
        today -> stringResource(R.string.weight_widget_today)
        today.minus(1, DateTimeUnit.DAY) -> stringResource(R.string.dashboard_yesterday)
        today.plus(1, DateTimeUnit.DAY) -> stringResource(R.string.dashboard_tomorrow)
        else -> formatHeaderDay(date, today)
    }
}

/**
 * How a day is named in the UI: "Today" / "Yesterday" / "Tomorrow", otherwise the
 * localised numeric date. Shared so the dashboard's day stepper and the day log's
 * title agree — the day log used to render the raw ISO string.
 */
@Composable
fun dayLabel(date: LocalDate): String {
    val today = Clock.System.todayIn(TimeZone.currentSystemDefault())
    return when (date) {
        today -> stringResource(R.string.weight_widget_today)
        today.minus(1, DateTimeUnit.DAY) -> stringResource(R.string.dashboard_yesterday)
        today.plus(1, DateTimeUnit.DAY) -> stringResource(R.string.dashboard_tomorrow)
        else -> formatShortDate(date)
    }
}
