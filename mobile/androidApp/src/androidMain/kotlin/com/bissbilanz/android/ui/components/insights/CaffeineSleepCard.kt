package com.bissbilanz.android.ui.components.insights

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.CaffeineSleepResult
import com.bissbilanz.analytics.ConfidenceLevel
import com.bissbilanz.analytics.InsightKind
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.CollapsibleCard
import com.bissbilanz.android.ui.components.formatTimeOfDay
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.formatLocalizedNumber

private const val GOOD_QUALITY = 7.0
private const val FAIR_QUALITY = 5.0

/**
 * Caffeine and sleep: the personal caffeine cut-off as the figure (or a note when no clear
 * one shows), then the average sleep quality after caffeine at each hour as a bar on the 0 to
 * 10 scale, the number in the positive, warning or destructive tone.
 */
@Composable
fun CaffeineSleepCard(
    result: CaffeineSleepResult?,
    rangeDays: Int,
) {
    CollapsibleCard(title = stringResource(R.string.insights_caffeine_sleep_title), sectionId = "caffeine_sleep") {
        if (result == null || result.confidence == ConfidenceLevel.INSUFFICIENT) {
            InsightNote(stringResource(R.string.insights_needs_caffeine_nights_7))
            InsightBasisNote(InsightKind.CAFFEINE_SLEEP, rangeDays)
            return@CollapsibleCard
        }
        val cutoffHour = result.estimatedCutoffHour
        if (cutoffHour != null) {
            InsightFigure(formatTimeOfDay(cutoffHour, 0), stringResource(R.string.insights_caffeine_cutoff_label))
        } else {
            InsightNote(stringResource(R.string.insights_caffeine_no_cutoff))
        }
        if (result.hourlyImpact.isNotEmpty()) {
            InsightGap(8.dp)
            val shown = result.hourlyImpact.take(8)
            shown.forEachIndexed { index, impact ->
                InsightBarRow(
                    label = formatTimeOfDay(impact.hour, 0),
                    labelStyle = Ledger.type.rowValueLarge,
                    value = formatLocalizedNumber(impact.avgQuality, 1, minDecimals = 1),
                    progress = (impact.avgQuality / 10.0).toFloat(),
                    divider = index != shown.lastIndex,
                    valueColor =
                        when {
                            impact.avgQuality >= GOOD_QUALITY -> Ledger.colors.positive
                            impact.avgQuality >= FAIR_QUALITY -> Ledger.colors.warning
                            else -> Ledger.colors.destructive
                        },
                )
            }
        }
        InsightBasisNote(InsightKind.CAFFEINE_SLEEP, rangeDays)
    }
}
