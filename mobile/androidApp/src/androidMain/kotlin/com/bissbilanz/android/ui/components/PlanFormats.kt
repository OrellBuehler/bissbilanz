package com.bissbilanz.android.ui.components

import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import com.bissbilanz.android.R
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.mealplan.shoppingAmount
import kotlinx.datetime.LocalDate
import kotlinx.datetime.toJavaLocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

/** The server's limit for a planned note and a shopping item. */
internal const val NAME_INPUT_LIMIT = 200

/** "Mon" / "Di", without the dot German puts after it. */
internal fun planWeekday(
    date: String,
    locale: Locale = Locale.getDefault(),
): String =
    DateTimeFormatter
        .ofPattern("EEE", locale)
        .format(LocalDate.parse(date).toJavaLocalDate())
        .removeSuffix(".")

private fun planMonthDay(
    date: String,
    locale: Locale,
): String =
    DateTimeFormatter
        .ofPattern(if (locale.language == "de") "d. MMM" else "d MMM", locale)
        .format(LocalDate.parse(date).toJavaLocalDate())

/** "28 December" / "28. Dezember", as the assistant is asked. */
internal fun planDayAndMonth(
    date: String,
    locale: Locale = Locale.getDefault(),
): String =
    DateTimeFormatter
        .ofPattern(if (locale.language == "de") "d. MMMM" else "d MMMM", locale)
        .format(LocalDate.parse(date).toJavaLocalDate())

/** "Mon 28 Dec" / "Mo 28. Dez." */
internal fun planDayLabel(
    date: String,
    locale: Locale = Locale.getDefault(),
): String = "${planWeekday(date, locale)} ${planMonthDay(date, locale)}"

/** "28 Dec to 3 Jan" / "28. Dez. bis 3. Jan.", one day alone when both are the same. */
@Composable
internal fun planRangeLabel(
    from: String,
    to: String,
    compact: Boolean = false,
): String {
    val locale = LocalConfiguration.current.locales[0]
    val first = planMonthDay(from, locale)
    return if (from ==
        to
    ) {
        first
    } else {
        stringResource(if (compact) R.string.plan_range_compact else R.string.plan_range, first, planMonthDay(to, locale))
    }
}

/** The short meal word of a row ("Mittag"); a custom meal keeps its name. */
@Composable
internal fun shortMealName(mealType: String): String =
    when (mealType.lowercase()) {
        "breakfast" -> stringResource(R.string.meal_short_breakfast)
        "lunch" -> stringResource(R.string.meal_short_lunch)
        "dinner" -> stringResource(R.string.meal_short_dinner)
        "snack", "snacks" -> stringResource(R.string.meal_short_snack)
        else -> mealTypeDisplayName(mealType)
    }

internal fun planNumber(value: Double): String = formatLocalizedNumber(value, 2)

/** How a shopping amount is written: "2 × 450 g", "2 ×", "700 g", "1.2 kg". */
@Composable
internal fun amountText(
    amount: Double?,
    unit: String?,
    count: Double?,
): String {
    val parts = shoppingAmount(amount, unit, count)
    val times = parts.count?.let { "${planNumber(it)} ×" }
    val value = parts.value?.let { servingLabel(it, parts.unit.orEmpty()) }
    return listOfNotNull(times, value).joinToString(" ")
}
