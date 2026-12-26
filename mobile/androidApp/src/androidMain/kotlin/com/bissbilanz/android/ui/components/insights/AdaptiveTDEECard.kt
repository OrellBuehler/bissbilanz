package com.bissbilanz.android.ui.components.insights

import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.ConfidenceLevel
import com.bissbilanz.analytics.InsightKind
import com.bissbilanz.analytics.TDEEResult
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.CollapsibleCard
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.SectionStatus
import com.bissbilanz.android.ui.theme.Ledger
import kotlin.math.roundToInt

/**
 * Adaptive TDEE: the estimated daily expenditure as the figure with the weight trend as the
 * section's status, its likely range, the average intake as a bar against that expenditure, then the weekly
 * rate of change.
 */
@Composable
fun AdaptiveTDEECard(
    result: TDEEResult,
    rangeDays: Int,
) {
    val insufficient = result.confidence == ConfidenceLevel.INSUFFICIENT
    val trendLabel =
        when (result.trend) {
            "gain" -> stringResource(R.string.insights_trend_gain)
            "loss" -> stringResource(R.string.insights_trend_loss)
            "maintenance" -> stringResource(R.string.insights_trend_maintenance)
            else -> result.trend.replaceFirstChar { it.uppercase() }
        }
    CollapsibleCard(
        title = stringResource(R.string.insights_tdee_title),
        sectionId = "adaptive_tdee",
        status = if (insufficient) null else ({ SectionStatus(trendLabel) }),
    ) {
        if (insufficient) {
            InsightNote(tdeeNeedsMessage(result))
            InsightBasisNote(InsightKind.ADAPTIVE_TDEE, rangeDays)
            return@CollapsibleCard
        }
        val tdee = result.estimatedTDEE
        if (tdee == null) {
            InsightNote(stringResource(R.string.insights_tdee_insufficient_weight_data))
        } else {
            InsightFigure("${tdee.roundToInt()}", stringResource(R.string.insights_kcal_per_day_unit))
            LikelyRangeNote(result.rangeLow, result.rangeHigh, Modifier.padding(top = 6.dp))
        }
        InsightGap(8.dp)
        val intake = stringResource(R.string.insights_kcal_per_day, result.avgIntake.roundToInt())
        if (tdee != null && tdee > 0) {
            InsightBarRow(
                label = stringResource(R.string.insights_avg_intake),
                value = intake,
                progress = (result.avgIntake / tdee).toFloat(),
                color = Ledger.colors.accent,
                valueColor = Ledger.colors.secondary,
            )
        } else {
            LedgerRow(label = stringResource(R.string.insights_avg_intake), value = intake, minHeight = 36.dp)
        }
        LedgerRow(
            label = stringResource(R.string.insights_weekly_rate),
            value = stringResource(R.string.insights_kg_per_week, "", signedNumber(result.weeklyRate, 2)),
            minHeight = 36.dp,
            divider = false,
        )
        if (result.roughEstimate) {
            InsightRoughNote(stringResource(R.string.insights_rough_tdee, result.sampleSize, result.calorieDays))
        }
        InsightBasisNote(InsightKind.ADAPTIVE_TDEE, rangeDays)
    }
}
