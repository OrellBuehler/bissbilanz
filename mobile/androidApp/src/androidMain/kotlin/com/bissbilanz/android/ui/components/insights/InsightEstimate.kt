package com.bissbilanz.android.ui.components.insights

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.InsightKind
import com.bissbilanz.analytics.TDEEResult
import com.bissbilanz.analytics.TDEE_ROUGH_MIN_SPAN_DAYS
import com.bissbilanz.analytics.tdeeShortfall
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.util.formatAsInt

/**
 * "Based on the last 28 days" under an insight whose data covers a different number of
 * days than the selected range: the TDEE model's own window, or a wider one for an insight
 * that needs more days than the range holds. Nothing when the two agree.
 */
@Composable
fun InsightBasisNote(
    kind: InsightKind,
    rangeDays: Int,
) {
    val days = kind.windowDays(rangeDays)
    if (days != rangeDays) {
        InsightGap(6.dp)
        InsightNote(stringResource(R.string.insights_based_on_days, days))
    }
}

/** The likely range of a maintenance estimate under its figure; nothing when there is none. */
@Composable
fun LikelyRangeNote(
    low: Double?,
    high: Double?,
    modifier: Modifier = Modifier,
) {
    if (low == null || high == null) return
    InsightNumberNote(
        stringResource(R.string.insights_likely_range, low.formatAsInt(), high.formatAsInt()),
        modifier = modifier,
        style = Ledger.type.bodyDense,
    )
}

/** Why a result is only a rough estimate, in the warning tone. */
@Composable
fun InsightRoughNote(text: String) {
    InsightGap(6.dp)
    InsightNote(text, color = Ledger.colors.warning)
}

/** What a TDEE estimate below the rough floor still lacks, worded as on the web. */
@Composable
fun tdeeNeedsMessage(result: TDEEResult): String {
    val need = tdeeShortfall(result)
    return when {
        need.weighIns > 0 && need.calorieDays > 0 ->
            stringResource(R.string.insights_tdee_needs_both, need.weighIns, need.calorieDays)
        need.weighIns > 0 -> stringResource(R.string.insights_tdee_needs_weighins, need.weighIns)
        need.calorieDays > 0 -> stringResource(R.string.insights_tdee_needs_days, need.calorieDays)
        else -> stringResource(R.string.insights_tdee_needs_span, TDEE_ROUGH_MIN_SPAN_DAYS)
    }
}
