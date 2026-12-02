package com.bissbilanz.android.ui.components.insights

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.FoodSleepResult
import com.bissbilanz.analytics.InsightKind
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.CollapsibleCard
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.ScaleBar
import com.bissbilanz.android.ui.components.ScaleTick
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.formatLocalizedNumber

/**
 * Food and sleep: the average sleep quality as the figure on a 0 to 10 scale, then the late
 * foods that went with clearly better or worse nights, each with the difference in quality
 * (positive or destructive) and how many nights it is based on.
 */
@Composable
fun FoodSleepCard(
    result: FoodSleepResult?,
    rangeDays: Int,
) {
    CollapsibleCard(title = stringResource(R.string.insights_food_sleep_title), sectionId = "food_sleep") {
        if (result == null || result.foodImpacts.isEmpty()) {
            InsightNote(stringResource(R.string.insights_needs_late_food_nights))
            InsightBasisNote(InsightKind.FOOD_SLEEP, rangeDays)
            return@CollapsibleCard
        }
        val quality = formatLocalizedNumber(result.overallAvgQuality, 1, minDecimals = 1)
        InsightFigure(quality, stringResource(R.string.insights_overall_avg_quality))
        InsightGap()
        SleepQualityScale(result.overallAvgQuality, quality)
        InsightGap(8.dp)
        val shown = result.foodImpacts.take(5)
        shown.forEachIndexed { index, impact ->
            LedgerRow(
                label = impact.foodName,
                suffix = pluralStringResource(R.plurals.insights_nights, impact.occurrences, impact.occurrences),
                value = signedNumber(impact.delta, 1),
                valueColor = if (impact.delta >= 0) Ledger.colors.positive else Ledger.colors.destructive,
                minHeight = 36.dp,
                divider = index != shown.lastIndex,
            )
        }
        InsightBasisNote(InsightKind.FOOD_SLEEP, rangeDays)
    }
}

/** A 0 to 10 sleep quality on its scale, the marker at [quality]. */
@Composable
fun SleepQualityScale(
    quality: Double,
    qualityText: String,
) {
    ScaleBar(
        marker = (quality / 10.0).toFloat(),
        ticks = listOf(ScaleTick(0f, "0"), ScaleTick(0.5f, "5"), ScaleTick(1f, "10")),
        contentDescription = stringResource(R.string.insights_sleep_quality_scale_description, qualityText),
    )
}
