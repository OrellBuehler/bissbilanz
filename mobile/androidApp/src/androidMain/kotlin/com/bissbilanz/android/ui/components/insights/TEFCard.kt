package com.bissbilanz.android.ui.components.insights

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.ConfidenceLevel
import com.bissbilanz.analytics.TEFResult
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.CollapsibleCard
import com.bissbilanz.android.ui.components.LedgerRow
import kotlin.math.roundToInt

/**
 * Thermic effect of food: the kcal burned in digestion per day as the figure, their share of
 * the calories eaten as a row, then what TEF is.
 */
@Composable
fun TEFCard(result: TEFResult) {
    if (result.confidence == ConfidenceLevel.INSUFFICIENT) {
        CollapsibleCard(title = stringResource(R.string.insights_tef_title), sectionId = "tef") {
            InsightNote(stringResource(R.string.insights_needs_food_days_7))
        }
        return
    }
    CollapsibleCard(title = stringResource(R.string.insights_tef_title), sectionId = "tef") {
        InsightFigure(result.avgTEF.roundToInt().toString(), stringResource(R.string.insights_kcal_per_day_unit))
        Spacer(Modifier.height(10.dp))
        LedgerRow(
            label = stringResource(R.string.insights_tef_share_label),
            value = "${result.avgTEFPct.roundToInt()}%",
            minHeight = 36.dp,
        )
        Spacer(Modifier.height(8.dp))
        InsightNote(stringResource(R.string.insights_tef_explanation))
    }
}
