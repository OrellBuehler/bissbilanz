package com.bissbilanz.android.ui.components.insights

import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.res.stringResource
import com.bissbilanz.analytics.ConfidenceLevel
import com.bissbilanz.analytics.InsightKind
import com.bissbilanz.analytics.NutrientCorrelation
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.CollapsibleCard
import com.bissbilanz.android.ui.components.SectionStatus
import kotlin.math.abs

/**
 * Macro impact on weight: the nutrient most tied to the next day's weight as the figure,
 * drawn on a −1 to +1 scale, then every nutrient with a clear link as a ledger of
 * correlations. A plus means more of it went with a higher weight.
 */
@Composable
fun MacroImpactCard(
    correlations: List<NutrientCorrelation>,
    rangeDays: Int,
) {
    val filtered =
        remember(correlations) {
            correlations
                .filter { it.correlation.confidence != ConfidenceLevel.INSUFFICIENT }
                .sortedByDescending { abs(it.correlation.r) }
        }
    val top = filtered.firstOrNull()
    CollapsibleCard(
        title = stringResource(R.string.insights_macro_impact_title),
        sectionId = "macro_impact",
        status = top?.let { { SectionStatus(correlationStrength(it.correlation.r)) } },
    ) {
        if (top == null) {
            InsightNote(stringResource(R.string.insights_needs_macro_weight_days_7))
            InsightBasisNote(InsightKind.MACRO_IMPACT, rangeDays)
            return@CollapsibleCard
        }
        CorrelationLedger(
            correlations = filtered,
            figureLabel = { stringResource(R.string.insights_correlation_with_weight, it) },
        )
        InsightBasisNote(InsightKind.MACRO_IMPACT, rangeDays)
    }
}
