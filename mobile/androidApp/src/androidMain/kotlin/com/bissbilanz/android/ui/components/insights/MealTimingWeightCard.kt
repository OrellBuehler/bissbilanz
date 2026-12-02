package com.bissbilanz.android.ui.components.insights

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.MealTimingSummary
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.CollapsibleCard
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.util.formatLocalizedNumber
import kotlin.math.roundToInt

/**
 * Meal timing: the average eating window as the figure, the meals per hour of the day as a
 * small ink chart, then the average first and last meal and how often a meal came late.
 */
@Composable
fun MealTimingWeightCard(summary: MealTimingSummary?) {
    CollapsibleCard(title = stringResource(R.string.insights_meal_timing_title), sectionId = "meal_timing_weight") {
        if (summary == null || summary.dailyWindows.isEmpty()) {
            InsightNote(stringResource(R.string.insights_needs_timed_food_entries))
            return@CollapsibleCard
        }
        InsightFigure(
            formatLocalizedNumber(summary.avgWindowMinutes / 60.0, 1),
            stringResource(R.string.insights_eating_window_figure_label),
        )
        if (summary.hourlyDistribution.any { it > 0 }) {
            InsightGap()
            val peak = summary.hourlyDistribution.indices.maxBy { summary.hourlyDistribution[it] }
            HourHistogram(
                counts = summary.hourlyDistribution,
                contentDescription = stringResource(R.string.insights_meal_hours_description, peak),
            )
        }
        InsightGap(8.dp)
        LedgerRow(label = stringResource(R.string.insights_first_meal), value = summary.avgFirstMealTime, minHeight = 36.dp)
        LedgerRow(label = stringResource(R.string.insights_last_meal), value = summary.avgLastMealTime, minHeight = 36.dp)
        LedgerRow(
            label = stringResource(R.string.insights_late_night_eating),
            suffix = stringResource(R.string.insights_of_days),
            value = "${summary.lateNightFrequency.roundToInt()}%",
            minHeight = 36.dp,
            divider = false,
        )
    }
}
