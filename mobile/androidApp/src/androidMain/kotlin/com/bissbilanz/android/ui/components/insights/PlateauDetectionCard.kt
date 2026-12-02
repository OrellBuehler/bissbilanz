package com.bissbilanz.android.ui.components.insights

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.ConfidenceLevel
import com.bissbilanz.analytics.InsightKind
import com.bissbilanz.analytics.PlateauResult
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.CollapsibleCard
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.SectionStatus
import com.bissbilanz.android.ui.theme.Ledger
import kotlin.math.roundToInt

/**
 * Plateau detection: whether the weight has stalled as the section's status, the days the
 * test covered as the figure, then the likely cause and the estimated deficit.
 */
@Composable
fun PlateauDetectionCard(
    result: PlateauResult,
    rangeDays: Int,
) {
    if (result.confidence == ConfidenceLevel.INSUFFICIENT) {
        CollapsibleCard(title = stringResource(R.string.insights_plateau_title), sectionId = "plateau_detect") {
            InsightNote(stringResource(R.string.insights_needs_weigh_ins_7))
            InsightBasisNote(InsightKind.PLATEAU_DETECTION, rangeDays)
        }
        return
    }
    val statusLabel = stringResource(if (result.isPlateaued) R.string.insights_plateau_detected else R.string.insights_plateau_none)
    val statusColor = if (result.isPlateaued) Ledger.colors.warning else Ledger.colors.positive
    CollapsibleCard(
        title = stringResource(R.string.insights_plateau_title),
        sectionId = "plateau_detect",
        status = { SectionStatus(statusLabel, color = statusColor) },
    ) {
        InsightFigure("${result.plateauDays}", stringResource(R.string.insights_plateau_days))
        InsightGap(8.dp)
        val causeLabel =
            when (result.cause) {
                "intake_variance" -> stringResource(R.string.insights_plateau_cause_intake_variance)
                "water_retention" -> stringResource(R.string.insights_plateau_cause_water_retention)
                "adaptive_metabolism" -> stringResource(R.string.insights_plateau_cause_adaptive_metabolism)
                else -> stringResource(R.string.insights_plateau_cause_none)
            }
        LedgerRow(
            label = stringResource(R.string.insights_plateau_cause_label),
            value = causeLabel,
            valueStyle = Ledger.type.labelMedium,
            minHeight = 36.dp,
            divider = result.estimatedDeficit != null,
        )
        result.estimatedDeficit?.let { deficit ->
            LedgerRow(
                label = stringResource(R.string.insights_plateau_est_deficit),
                value = stringResource(R.string.insights_kcal_per_day, deficit.roundToInt()),
                minHeight = 36.dp,
                divider = false,
            )
        }
        InsightBasisNote(InsightKind.PLATEAU_DETECTION, rangeDays)
    }
}
