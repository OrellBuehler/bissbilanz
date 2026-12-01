package com.bissbilanz.android.ui.components.insights

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.ConfidenceLevel
import com.bissbilanz.analytics.FoodDiversityResult
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.CollapsibleCard
import com.bissbilanz.android.ui.components.SectionStatus
import com.bissbilanz.android.ui.theme.Ledger
import kotlin.math.roundToInt

/**
 * Food diversity: the average number of unique foods per week as the figure with the trend as
 * the section's verdict, then how many entries it rests on.
 */
@Composable
fun FoodDiversityCard(result: FoodDiversityResult) {
    if (result.confidence == ConfidenceLevel.INSUFFICIENT) {
        CollapsibleCard(title = stringResource(R.string.insights_food_diversity_title), sectionId = "food_diversity") {
            InsightNote(stringResource(R.string.insights_needs_food_weeks_7))
        }
        return
    }
    val trendColor =
        when (result.trend) {
            "increasing" -> Ledger.colors.positive
            "stable" -> Ledger.colors.secondary
            else -> Ledger.colors.warning
        }
    val trendLabel =
        when (result.trend) {
            "increasing" -> stringResource(R.string.insights_diversity_increasing)
            "stable" -> stringResource(R.string.insights_diversity_stable)
            "decreasing" -> stringResource(R.string.insights_diversity_decreasing)
            else -> result.trend.replaceFirstChar { it.uppercase() }
        }
    CollapsibleCard(
        title = stringResource(R.string.insights_food_diversity_title),
        sectionId = "food_diversity",
        status = { SectionStatus(trendLabel, color = trendColor) },
    ) {
        InsightFigure(result.avgUniquePerWeek.roundToInt().toString(), stringResource(R.string.insights_unique_foods_per_week))
        Spacer(Modifier.height(8.dp))
        InsightNote(stringResource(R.string.insights_diversity_based_on, result.sampleSize))
    }
}
