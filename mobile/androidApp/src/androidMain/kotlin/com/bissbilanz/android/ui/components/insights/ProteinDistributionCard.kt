package com.bissbilanz.android.ui.components.insights

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.ConfidenceLevel
import com.bissbilanz.analytics.INSIGHT_ROUGH_MIN_DAYS
import com.bissbilanz.analytics.InsightKind
import com.bissbilanz.analytics.ProteinDistributionResult
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.CollapsibleCard
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.ScaleBar
import com.bissbilanz.android.ui.components.ScaleTick
import com.bissbilanz.android.ui.components.SectionStatus
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.formatLocalizedNumber
import kotlin.math.roundToInt

private const val DISTRIBUTION_EVEN_SCORE = 70.0
private const val DISTRIBUTION_MIXED_SCORE = 40.0

/**
 * Protein distribution: the 0 to 100 evenness score as the figure, drawn on a scale whose good
 * zone starts at 70, then the average protein per meal and how many meals fell short.
 */
@Composable
fun ProteinDistributionCard(result: ProteinDistributionResult) {
    // Below the normal 7 days but at or above the rough floor: shown as a rough estimate.
    val rough = InsightKind.PROTEIN_DISTRIBUTION.isRoughEstimate(result.confidence, result.sampleSize)
    if (result.confidence == ConfidenceLevel.INSUFFICIENT && !rough) {
        CollapsibleCard(title = stringResource(R.string.insights_protein_distribution_title), sectionId = "protein_dist") {
            InsightNote(stringResource(R.string.insights_needs_food_days, INSIGHT_ROUGH_MIN_DAYS))
        }
        return
    }
    val statusLabel =
        when {
            result.score >= DISTRIBUTION_EVEN_SCORE -> stringResource(R.string.insights_distribution_even)
            result.score >= DISTRIBUTION_MIXED_SCORE -> stringResource(R.string.insights_distribution_mixed)
            else -> stringResource(R.string.insights_distribution_uneven)
        }
    val statusColor =
        when {
            result.score >= DISTRIBUTION_EVEN_SCORE -> Ledger.colors.positive
            result.score >= DISTRIBUTION_MIXED_SCORE -> Ledger.colors.warning
            else -> Ledger.colors.destructive
        }
    val scoreText = result.score.roundToInt().toString()
    CollapsibleCard(
        title = stringResource(R.string.insights_protein_distribution_title),
        sectionId = "protein_dist",
        status = { SectionStatus(statusLabel, color = statusColor) },
    ) {
        InsightFigure(scoreText, stringResource(R.string.insights_distribution_score))
        Spacer(Modifier.height(10.dp))
        ScaleBar(
            marker = (result.score / 100.0).toFloat(),
            bandStart = (DISTRIBUTION_EVEN_SCORE / 100.0).toFloat(),
            bandEnd = 1f,
            ticks = listOf(ScaleTick(0f, "0"), ScaleTick(0.5f, "50"), ScaleTick(1f, "100")),
            contentDescription = stringResource(R.string.insights_protein_distribution_scale_description, scoreText),
        )
        Spacer(Modifier.height(8.dp))
        LedgerRow(
            label = stringResource(R.string.insights_avg_per_meal_label),
            value = "${formatLocalizedNumber(result.avgPerMeal, 1)} g",
            minHeight = 36.dp,
        )
        LedgerRow(
            label = stringResource(R.string.insights_meals_below_threshold_label),
            value = "${result.mealsBelowThreshold} / ${result.totalMeals}",
            minHeight = 36.dp,
            divider = false,
        )
        if (rough) InsightRoughNote(stringResource(R.string.insights_rough_days, result.sampleSize))
    }
}
