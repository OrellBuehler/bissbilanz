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
import com.bissbilanz.analytics.MealRegularityResult
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.CollapsibleCard
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.ScaleBar
import com.bissbilanz.android.ui.components.ScaleTick
import com.bissbilanz.android.ui.components.SectionStatus
import com.bissbilanz.android.ui.theme.Ledger
import kotlin.math.roundToInt

private const val REGULARITY_HIGH_SCORE = 70.0
private const val REGULARITY_MEDIUM_SCORE = 40.0

/**
 * Meal regularity: the 0 to 100 overall score as the figure, drawn on a scale whose good zone
 * starts at 70, then each meal type's regularity as a coloured verdict row.
 */
@Composable
fun MealRegularityCard(result: MealRegularityResult) {
    // Below the normal 7 days but at or above the rough floor: shown as a rough estimate.
    val rough = InsightKind.MEAL_REGULARITY.isRoughEstimate(result.confidence, result.sampleSize)
    if (result.confidence == ConfidenceLevel.INSUFFICIENT && !rough) {
        CollapsibleCard(title = stringResource(R.string.insights_meal_regularity_title), sectionId = "meal_regularity") {
            InsightNote(stringResource(R.string.insights_needs_timed_food_days, INSIGHT_ROUGH_MIN_DAYS))
        }
        return
    }
    val statusLabel =
        when {
            result.overallScore >= REGULARITY_HIGH_SCORE -> stringResource(R.string.insights_regularity_high)
            result.overallScore >= REGULARITY_MEDIUM_SCORE -> stringResource(R.string.insights_regularity_medium)
            else -> stringResource(R.string.insights_regularity_low)
        }
    val statusColor =
        when {
            result.overallScore >= REGULARITY_HIGH_SCORE -> Ledger.colors.positive
            result.overallScore >= REGULARITY_MEDIUM_SCORE -> Ledger.colors.warning
            else -> Ledger.colors.destructive
        }
    val scoreText = result.overallScore.roundToInt().toString()
    CollapsibleCard(
        title = stringResource(R.string.insights_meal_regularity_title),
        sectionId = "meal_regularity",
        status = { SectionStatus(statusLabel, color = statusColor) },
    ) {
        InsightFigure(scoreText, stringResource(R.string.insights_overall_regularity_score))
        Spacer(Modifier.height(10.dp))
        ScaleBar(
            marker = (result.overallScore / 100.0).toFloat(),
            bandStart = (REGULARITY_HIGH_SCORE / 100.0).toFloat(),
            bandEnd = 1f,
            ticks = listOf(ScaleTick(0f, "0"), ScaleTick(0.5f, "50"), ScaleTick(1f, "100")),
            contentDescription = stringResource(R.string.insights_meal_regularity_scale_description, scoreText),
        )
        if (result.meals.isNotEmpty()) {
            Spacer(Modifier.height(8.dp))
            result.meals.forEachIndexed { index, meal ->
                val regularityColor =
                    when (meal.regularity) {
                        "high" -> Ledger.colors.positive
                        "medium" -> Ledger.colors.warning
                        else -> Ledger.colors.destructive
                    }
                val regularityLabel =
                    when (meal.regularity) {
                        "high" -> stringResource(R.string.insights_regularity_high)
                        "medium" -> stringResource(R.string.insights_regularity_medium)
                        "low" -> stringResource(R.string.insights_regularity_low)
                        else -> meal.regularity.replaceFirstChar { it.uppercase() }
                    }
                LedgerRow(
                    label = meal.mealType.replaceFirstChar { it.uppercase() },
                    value = regularityLabel,
                    valueStyle = Ledger.type.labelMedium,
                    valueColor = regularityColor,
                    minHeight = 36.dp,
                    divider = index != result.meals.lastIndex,
                )
            }
        }
        if (rough) InsightRoughNote(stringResource(R.string.insights_rough_days, result.sampleSize))
    }
}
