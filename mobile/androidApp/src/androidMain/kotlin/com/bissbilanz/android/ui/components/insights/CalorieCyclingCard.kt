package com.bissbilanz.android.ui.components.insights

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.CalorieCyclingResult
import com.bissbilanz.analytics.ConfidenceLevel
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.CollapsibleCard
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.SectionStatus
import com.bissbilanz.android.ui.theme.Ledger
import kotlin.math.roundToInt

/**
 * Calorie cycling: the average daily kcal as the figure with the cycling pattern as the
 * section's verdict, then the standard deviation and the count of high and low days.
 */
@Composable
fun CalorieCyclingCard(result: CalorieCyclingResult) {
    if (result.confidence == ConfidenceLevel.INSUFFICIENT) {
        CollapsibleCard(title = stringResource(R.string.insights_calorie_cycling_title), sectionId = "calorie_cycle") {
            InsightNote(stringResource(R.string.insights_needs_food_days_7))
        }
        return
    }
    val patternColor =
        when (result.pattern) {
            "consistent" -> Ledger.colors.positive
            "moderate", "moderate_cycling" -> Ledger.colors.secondary
            else -> Ledger.colors.warning
        }
    val patternLabel =
        when (result.pattern) {
            "consistent" -> {
                stringResource(R.string.insights_cycling_consistent)
            }

            "moderate", "moderate_cycling" -> {
                stringResource(R.string.insights_cycling_moderate)
            }

            "high_cycling" -> {
                stringResource(R.string.insights_cycling_high)
            }

            else -> {
                result.pattern
                    .replace('_', ' ')
                    .replaceFirstChar { it.uppercase() }
            }
        }
    CollapsibleCard(
        title = stringResource(R.string.insights_calorie_cycling_title),
        sectionId = "calorie_cycle",
        status = { SectionStatus(patternLabel, color = patternColor) },
    ) {
        InsightFigure(result.mean.roundToInt().toString(), stringResource(R.string.insights_kcal_avg_daily))
        Spacer(Modifier.height(10.dp))
        LedgerRow(
            label = stringResource(R.string.insights_std_deviation_label),
            value = "±${stringResource(R.string.format_kcal, result.stddev.roundToInt().toString())}",
            minHeight = 36.dp,
        )
        LedgerRow(
            label = stringResource(R.string.insights_high_days_label),
            value = result.highDays.toString(),
            minHeight = 36.dp,
        )
        LedgerRow(
            label = stringResource(R.string.insights_low_days_label),
            value = result.lowDays.toString(),
            minHeight = 36.dp,
        )
    }
}
