package com.bissbilanz.android.ui.components.insights

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.ConfidenceLevel
import com.bissbilanz.analytics.DIIResult
import com.bissbilanz.analytics.INSIGHT_ROUGH_MIN_DAYS
import com.bissbilanz.analytics.InsightKind
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.CollapsibleCard
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.ScaleBar
import com.bissbilanz.android.ui.components.ScaleTick
import com.bissbilanz.android.ui.components.SectionStatus
import com.bissbilanz.android.ui.theme.Ledger

/** The DII scale runs from -5 (anti-inflammatory) to +5; below zero is the good side. */
private const val DII_SCALE_LIMIT = 5.0

/**
 * Inflammatory index: the DII score as the figure, drawn on a -5 to +5 scale whose good zone
 * is the anti-inflammatory half, then the three nutrients that moved it most.
 */
@Composable
fun DIIScoreCard(result: DIIResult) {
    // Below the normal 7 days but at or above the rough floor: shown as a rough estimate.
    val rough = InsightKind.DII_SCORE.isRoughEstimate(result.confidence, result.sampleSize)
    if (result.confidence == ConfidenceLevel.INSUFFICIENT && !rough) {
        CollapsibleCard(title = stringResource(R.string.insights_dii_title), sectionId = "dii_score") {
            InsightNote(stringResource(R.string.insights_needs_food_days, INSIGHT_ROUGH_MIN_DAYS))
        }
        return
    }
    val classificationLabel =
        when (result.classification) {
            "anti-inflammatory", "anti_inflammatory" -> stringResource(R.string.insights_dii_anti_inflammatory)
            "mildly_pro_inflammatory" -> stringResource(R.string.insights_dii_mildly_pro_inflammatory)
            "pro-inflammatory", "pro_inflammatory" -> stringResource(R.string.insights_dii_pro_inflammatory)
            else -> stringResource(R.string.insights_dii_neutral)
        }
    val classificationColor =
        when (result.classification) {
            "anti-inflammatory", "anti_inflammatory" -> Ledger.colors.positive
            "mildly_pro_inflammatory" -> Ledger.colors.warning
            "pro-inflammatory", "pro_inflammatory" -> Ledger.colors.destructive
            else -> Ledger.colors.secondary
        }
    val scoreText = signedNumber(result.score, 1)
    CollapsibleCard(
        title = stringResource(R.string.insights_dii_title),
        sectionId = "dii_score",
        status = { SectionStatus(classificationLabel, color = classificationColor) },
    ) {
        InsightFigure(scoreText, stringResource(R.string.insights_dii_score_label))
        Spacer(Modifier.height(10.dp))
        ScaleBar(
            marker = ((result.score + DII_SCALE_LIMIT) / (2 * DII_SCALE_LIMIT)).toFloat(),
            bandStart = 0f,
            bandEnd = 0.5f,
            ticks = listOf(ScaleTick(0f, "−5"), ScaleTick(0.5f, "0"), ScaleTick(1f, "+5")),
            contentDescription = stringResource(R.string.insights_dii_scale_description, scoreText),
        )
        if (result.contributors.isNotEmpty()) {
            Spacer(Modifier.height(8.dp))
            val shown = result.contributors.take(3)
            shown.forEachIndexed { index, contributor ->
                LedgerRow(
                    label = nutrientDisplayName(contributor.nutrient),
                    value = signedNumber(contributor.impact, 2),
                    minHeight = 36.dp,
                    divider = index != shown.lastIndex,
                )
            }
        }
        if (rough) InsightRoughNote(stringResource(R.string.insights_rough_days, result.sampleSize))
    }
}
