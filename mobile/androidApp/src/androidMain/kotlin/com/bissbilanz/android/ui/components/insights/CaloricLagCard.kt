package com.bissbilanz.android.ui.components.insights

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.CaloricLagResult
import com.bissbilanz.analytics.InsightKind
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.CollapsibleCard
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.SectionStatus
import com.bissbilanz.android.ui.theme.Ledger

/**
 * Caloric lag: how many days after a day's intake the scale moves, as the figure with the
 * strength of that link as the status, then every tested lag with its correlation, the
 * winning one set in ink.
 */
@Composable
fun CaloricLagCard(
    result: CaloricLagResult,
    rangeDays: Int,
) {
    val bestLag = result.bestLag
    val best = result.results.firstOrNull { it.lag == bestLag }?.correlation
    CollapsibleCard(
        title = stringResource(R.string.insights_caloric_lag_title),
        sectionId = "caloric_lag",
        status = best?.let { { SectionStatus(correlationStrength(it.r)) } },
    ) {
        if (bestLag == null) {
            InsightNote(stringResource(R.string.insights_caloric_lag_none))
            InsightBasisNote(InsightKind.CALORIC_LAG, rangeDays)
            return@CollapsibleCard
        }
        InsightFigure("$bestLag", pluralStringResource(R.plurals.insights_caloric_lag_unit, bestLag))
        InsightGap(8.dp)
        val shown = result.results.filter { it.correlation != null }
        shown.forEachIndexed { index, lagResult ->
            val correlation = lagResult.correlation ?: return@forEachIndexed
            val isBest = lagResult.lag == bestLag
            LedgerRow(
                label = stringResource(R.string.insights_caloric_lag_day, lagResult.lag),
                value = signedNumber(correlation.r, 2),
                valueStyle = if (isBest) Ledger.type.rowTotal else Ledger.type.rowValue,
                valueColor = if (isBest) Ledger.colors.ink else Ledger.colors.secondary,
                minHeight = 36.dp,
                divider = index != shown.lastIndex,
            )
        }
        InsightBasisNote(InsightKind.CALORIC_LAG, rangeDays)
    }
}
