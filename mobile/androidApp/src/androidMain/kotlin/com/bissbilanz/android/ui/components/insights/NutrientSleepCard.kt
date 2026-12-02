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
 * Nutrients and sleep: the nutrient most tied to the night's sleep quality as the figure on a
 * −1 to +1 scale, then every nutrient with a clear link. A plus means more of it went with
 * better sleep.
 */
@Composable
fun NutrientSleepCard(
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
        title = stringResource(R.string.insights_nutrient_sleep_title),
        sectionId = "nutrient_sleep",
        status = top?.let { { SectionStatus(correlationStrength(it.correlation.r)) } },
    ) {
        if (top == null) {
            InsightNote(stringResource(R.string.insights_needs_food_sleep_days_7))
            InsightBasisNote(InsightKind.NUTRIENT_SLEEP, rangeDays)
            return@CollapsibleCard
        }
        CorrelationLedger(
            correlations = filtered,
            figureLabel = { stringResource(R.string.insights_correlation_with_sleep, it) },
        )
        InsightBasisNote(InsightKind.NUTRIENT_SLEEP, rangeDays)
    }
}
