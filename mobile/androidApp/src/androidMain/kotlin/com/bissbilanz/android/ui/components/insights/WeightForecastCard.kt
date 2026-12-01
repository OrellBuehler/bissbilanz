package com.bissbilanz.android.ui.components.insights

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.ConfidenceLevel
import com.bissbilanz.analytics.WeightForecast
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.CollapsibleCard
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.util.formatLocalizedNumber

/**
 * Weight forecast: the smoothed current weight as the figure, then the weekly rate and where
 * it leads in 30, 60 and 90 days.
 */
@Composable
fun WeightForecastCard(result: WeightForecast) {
    if (result.confidence == ConfidenceLevel.INSUFFICIENT) {
        CollapsibleCard(title = stringResource(R.string.insights_weight_forecast_title), sectionId = "weight_forecast") {
            InsightNote(stringResource(R.string.insights_needs_tdee_data))
        }
        return
    }
    CollapsibleCard(title = stringResource(R.string.insights_weight_forecast_title), sectionId = "weight_forecast") {
        val current = result.currentWeight
        if (current == null) {
            InsightNote(stringResource(R.string.insights_no_recent_weight_entries))
            return@CollapsibleCard
        }
        InsightFigure(formatLocalizedNumber(current, 1, minDecimals = 1), stringResource(R.string.weight_kg_unit))
        InsightGap(8.dp)
        LedgerRow(
            label = stringResource(R.string.insights_weekly_rate),
            value = stringResource(R.string.insights_kg_per_week, "", signedNumber(result.weeklyRate, 2)),
            minHeight = 36.dp,
        )
        ForecastRow(label = stringResource(R.string.insights_forecast_30_days), value = result.day30)
        ForecastRow(label = stringResource(R.string.insights_forecast_60_days), value = result.day60)
        ForecastRow(label = stringResource(R.string.insights_forecast_90_days), value = result.day90)
    }
}

@Composable
private fun ForecastRow(
    label: String,
    value: Double?,
) {
    LedgerRow(
        label = label,
        value = value?.let { stringResource(R.string.weight_kg_value, formatLocalizedNumber(it, 1, minDecimals = 1)) } ?: "—",
        minHeight = 36.dp,
    )
}
