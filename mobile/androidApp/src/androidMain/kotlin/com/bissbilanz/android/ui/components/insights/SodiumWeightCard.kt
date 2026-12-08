package com.bissbilanz.android.ui.components.insights

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.ConfidenceLevel
import com.bissbilanz.analytics.InsightKind
import com.bissbilanz.analytics.SodiumWeightResult
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.CollapsibleCard
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.SectionStatus
import com.bissbilanz.android.util.formatLocalizedNumber
import kotlin.math.roundToInt

/**
 * Sodium and weight: the correlation between a day's sodium and the next day's weight as the
 * figure, drawn on a −1 to +1 scale with its strength as the status, then the average sodium,
 * the high-sodium days and what the scale did after them.
 */
@Composable
fun SodiumWeightCard(
    result: SodiumWeightResult,
    rangeDays: Int,
) {
    if (result.confidence == ConfidenceLevel.INSUFFICIENT) {
        CollapsibleCard(title = stringResource(R.string.insights_sodium_weight_title), sectionId = "sodium_weight") {
            InsightNote(stringResource(R.string.insights_needs_sodium_weight_days_7))
            InsightBasisNote(InsightKind.SODIUM_WEIGHT, rangeDays)
        }
        return
    }
    val r = result.correlation.r
    val rText = signedNumber(r, 2)
    CollapsibleCard(
        title = stringResource(R.string.insights_sodium_weight_title),
        sectionId = "sodium_weight",
        status = { SectionStatus(correlationStrength(r)) },
    ) {
        InsightFigure(rText, stringResource(R.string.insights_sodium_correlation_label))
        InsightGap()
        CorrelationScale(r, stringResource(R.string.insights_correlation_scale_description, rText))
        InsightGap(8.dp)
        LedgerRow(
            label = stringResource(R.string.insights_sodium_avg),
            value = stringResource(R.string.insights_mg_per_day, result.avgSodium.roundToInt()),
            minHeight = 36.dp,
        )
        LedgerRow(
            label = stringResource(R.string.insights_sodium_days_above, "${formatLocalizedNumber(result.ceilingMg, 1)} mg"),
            value = "${result.highSodiumDays}",
            minHeight = 36.dp,
            divider = result.avgWeightDeltaAfterHighSodium != null,
        )
        result.avgWeightDeltaAfterHighSodium?.let { delta ->
            LedgerRow(
                label = stringResource(R.string.insights_sodium_next_day_label),
                value = stringResource(R.string.weight_kg_value, signedNumber(delta, 2)),
                minHeight = 36.dp,
                divider = false,
            )
        }
        InsightBasisNote(InsightKind.SODIUM_WEIGHT, rangeDays)
    }
}
