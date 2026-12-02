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
import com.bissbilanz.analytics.NOVAResult
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.CollapsibleCard
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.MacroSplitBar
import com.bissbilanz.android.ui.components.SectionStatus
import com.bissbilanz.android.ui.components.ShareCaption
import com.bissbilanz.android.ui.components.SplitSegment
import com.bissbilanz.android.ui.theme.Ledger
import kotlin.math.roundToInt

/**
 * Processing (NOVA): the share of ultra-processed calories as the figure, the unprocessed and
 * processed shares as a split bar with its legend, then each NOVA group's share as a row.
 */
@Composable
fun NOVAScoreCard(result: NOVAResult) {
    if (result.confidence == ConfidenceLevel.INSUFFICIENT) {
        CollapsibleCard(title = stringResource(R.string.insights_nova_score_title), sectionId = "nova_score") {
            InsightNote(stringResource(R.string.insights_needs_food_entries_7))
        }
        return
    }
    val totalKcal = result.groupDistribution.values.sum()

    fun share(vararg groups: Int): Double =
        if (totalKcal > 0) groups.sumOf { result.groupDistribution[it] ?: 0.0 } / totalKcal * 100.0 else 0.0
    val unprocessed = share(1, 2)
    val processed = share(3)
    val ultra = share(4)

    CollapsibleCard(
        title = stringResource(R.string.insights_nova_score_title),
        sectionId = "nova_score",
        status = {
            SectionStatus(stringResource(R.string.insights_nova_entries, result.sampleSize, result.coveragePct.roundToInt()))
        },
    ) {
        InsightFigure("${result.ultraProcessedPct.roundToInt()}%", stringResource(R.string.insights_nova_ultra_processed_label))
        Spacer(Modifier.height(10.dp))
        MacroSplitBar(
            segments =
                listOf(
                    SplitSegment(unprocessed.toFloat(), Ledger.colors.ink),
                    SplitSegment(processed.toFloat(), Ledger.colors.tertiary),
                    SplitSegment(ultra.toFloat(), Ledger.colors.destructive),
                ),
            contentDescription =
                stringResource(R.string.insights_nova_split_description, unprocessed.roundToInt(), (processed + ultra).roundToInt()),
        )
        Spacer(Modifier.height(10.dp))
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            ShareCaption(stringResource(R.string.insights_nova_unprocessed), "${unprocessed.roundToInt()}%")
            ShareCaption(stringResource(R.string.insights_nova_processed), "${(processed + ultra).roundToInt()}%")
        }
        Spacer(Modifier.height(6.dp))
        val groupLabels =
            mapOf(
                1 to stringResource(R.string.insights_nova_group_1),
                2 to stringResource(R.string.food_detail_nova_2),
                3 to stringResource(R.string.food_detail_nova_3),
                4 to stringResource(R.string.insights_nova_group_4),
            )
        val groups = (1..4).filter { result.groupDistribution[it] != null }
        for (group in groups) {
            LedgerRow(
                label = stringResource(R.string.insights_nova_row_format, group, groupLabels.getValue(group)),
                value = "${share(group).roundToInt()}%",
                minHeight = 36.dp,
                divider = group != groups.last(),
            )
        }
    }
}
