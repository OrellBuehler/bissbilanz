package com.bissbilanz.android.ui.components.insights

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.ConfidenceLevel
import com.bissbilanz.analytics.FrontLoadingResult
import com.bissbilanz.analytics.INSIGHT_ROUGH_MIN_DAYS
import com.bissbilanz.analytics.InsightKind
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.CollapsibleCard
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.MacroSplitBar
import com.bissbilanz.android.ui.components.ShareCaption
import com.bissbilanz.android.ui.components.SplitSegment
import com.bissbilanz.android.ui.theme.Ledger
import kotlin.math.roundToInt

/**
 * Calorie front-loading: the share of calories eaten before 2pm as the figure and as a split
 * bar with its legend, then on how many days that share passed half.
 */
@Composable
fun CalorieFrontLoadingCard(result: FrontLoadingResult) {
    // Below the normal 7 days but at or above the rough floor: shown as a rough estimate.
    val rough = InsightKind.CALORIE_FRONT_LOADING.isRoughEstimate(result.confidence, result.sampleSize)
    if (result.confidence == ConfidenceLevel.INSUFFICIENT && !rough) {
        CollapsibleCard(title = stringResource(R.string.insights_front_loading_title), sectionId = "calorie_front") {
            InsightNote(stringResource(R.string.insights_needs_timed_food_days, INSIGHT_ROUGH_MIN_DAYS))
        }
        return
    }
    val morning = result.avgMorningPct.roundToInt().coerceIn(0, 100)
    val afternoon = 100 - morning
    CollapsibleCard(title = stringResource(R.string.insights_front_loading_title), sectionId = "calorie_front") {
        InsightFigure("$morning%", stringResource(R.string.insights_front_loading_before_2pm))
        Spacer(Modifier.height(10.dp))
        MacroSplitBar(
            segments =
                listOf(
                    SplitSegment(morning.toFloat(), Ledger.colors.ink),
                    SplitSegment(afternoon.toFloat(), Ledger.colors.tertiary),
                ),
            contentDescription = stringResource(R.string.insights_front_loading_split_description, morning, afternoon),
        )
        Spacer(Modifier.height(10.dp))
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            ShareCaption(stringResource(R.string.insights_front_loading_before), "$morning%")
            ShareCaption(stringResource(R.string.insights_front_loading_after), "$afternoon%")
        }
        Spacer(Modifier.height(6.dp))
        LedgerRow(
            label = stringResource(R.string.insights_front_loading_days_label),
            value = "${result.daysAbove50Pct} / ${result.totalDays}",
            minHeight = 36.dp,
            divider = false,
        )
        if (rough) InsightRoughNote(stringResource(R.string.insights_rough_days, result.sampleSize))
    }
}
