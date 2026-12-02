package com.bissbilanz.android.ui.components.insights

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.MealTimingSummary
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.CollapsibleCard
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.formatLocalizedNumber
import kotlin.math.roundToInt

private const val LATE_RARE_PCT = 20
private const val LATE_OFTEN_PCT = 40

/**
 * Pre-sleep window: the average time of the last meal as the figure, then the first meal,
 * the eating window and how often a meal came late at night, that share in the positive,
 * warning or destructive tone.
 */
@Composable
fun PreSleepWindowCard(summary: MealTimingSummary?) {
    CollapsibleCard(title = stringResource(R.string.insights_pre_sleep_window_title), sectionId = "pre_sleep_window") {
        if (summary == null || summary.dailyWindows.isEmpty()) {
            InsightNote(stringResource(R.string.insights_needs_timed_food_entries))
            return@CollapsibleCard
        }
        InsightFigure(summary.avgLastMealTime, stringResource(R.string.insights_last_meal))
        InsightGap(8.dp)
        LedgerRow(label = stringResource(R.string.insights_first_meal), value = summary.avgFirstMealTime, minHeight = 36.dp)
        LedgerRow(
            label = stringResource(R.string.insights_eating_window),
            value = stringResource(R.string.insights_hours_value, formatLocalizedNumber(summary.avgWindowMinutes / 60.0, 1)),
            minHeight = 36.dp,
        )
        val lateNightPct = summary.lateNightFrequency
        LedgerRow(
            label = stringResource(R.string.insights_late_night_eating),
            suffix = stringResource(R.string.insights_of_days),
            value = "${lateNightPct.roundToInt()}%",
            valueStyle = Ledger.type.rowTotal,
            valueColor =
                when {
                    lateNightPct < LATE_RARE_PCT -> Ledger.colors.positive
                    lateNightPct <= LATE_OFTEN_PCT -> Ledger.colors.warning
                    else -> Ledger.colors.destructive
                },
            minHeight = 36.dp,
            divider = false,
        )
    }
}
