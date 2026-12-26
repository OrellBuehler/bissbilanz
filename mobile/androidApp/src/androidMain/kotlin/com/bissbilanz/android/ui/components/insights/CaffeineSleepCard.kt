package com.bissbilanz.android.ui.components.insights

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.CAFFEINE_BEDTIME_NIGHTS
import com.bissbilanz.analytics.CaffeineSleepResult
import com.bissbilanz.analytics.ConfidenceLevel
import com.bissbilanz.analytics.InsightKind
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.CollapsibleCard
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.formatLocalizedNumber
import java.time.LocalTime

private const val GOOD_QUALITY = 7.0
private const val FAIR_QUALITY = 5.0

/** "19:00": the 24-hour clock of the other cards on the sleep tab and of the web. */
private fun clock(minutesOfDay: Int): String = LocalTime.of(minutesOfDay / 60, minutesOfDay % 60).toString()

/**
 * Caffeine and sleep: the personal caffeine cutoff as the figure, or the time for the usual dose
 * when none held up in the test; then the times by dose with the bedtime they count back from
 * and where they come from; then the average sleep quality after caffeine at each hour as a bar
 * on the 0 to 10 scale, the number in the positive, warning or destructive tone, the hours after
 * a personal cutoff marked and dimmed.
 */
@Composable
fun CaffeineSleepCard(
    result: CaffeineSleepResult?,
    rangeDays: Int,
) {
    CollapsibleCard(title = stringResource(R.string.insights_caffeine_sleep_title), sectionId = "caffeine_sleep") {
        if (result == null || result.confidence == ConfidenceLevel.INSUFFICIENT) {
            InsightNote(stringResource(R.string.insights_needs_caffeine_nights_7))
            InsightBasisNote(InsightKind.CAFFEINE_SLEEP, rangeDays)
            return@CollapsibleCard
        }
        val cutoffHour = result.estimatedCutoffHour
        val usualDoseMg = result.usualDoseMg
        val usualCutoffMinutes = result.usualCutoffMinutes
        if (cutoffHour != null) {
            InsightFigure(clock(cutoffHour * 60), stringResource(R.string.insights_caffeine_cutoff_label))
            InsightGap(8.dp)
        } else if (usualDoseMg != null && usualCutoffMinutes != null) {
            InsightFigure(clock(usualCutoffMinutes), stringResource(R.string.insights_caffeine_usual, usualDoseMg))
            InsightGap(8.dp)
        }
        DoseCutoffRows(result)
        if (result.hourlyImpact.isNotEmpty()) {
            InsightGap(12.dp)
            InsightNote(stringResource(R.string.insights_caffeine_quality))
            result.hourlyImpact.forEachIndexed { index, impact ->
                val afterCutoff = cutoffHour != null && impact.hour >= cutoffHour
                InsightBarRow(
                    label = clock(impact.hour * 60),
                    labelStyle = Ledger.type.rowValueLarge,
                    suffix = if (afterCutoff) stringResource(R.string.insights_caffeine_after_cutoff) else null,
                    value = formatLocalizedNumber(impact.avgQuality, 1, minDecimals = 1),
                    progress = (impact.avgQuality / 10.0).toFloat(),
                    color = if (afterCutoff) Ledger.colors.tertiary else Ledger.colors.ink,
                    divider = index != result.hourlyImpact.lastIndex,
                    valueColor =
                        when {
                            impact.avgQuality >= GOOD_QUALITY -> Ledger.colors.positive
                            impact.avgQuality >= FAIR_QUALITY -> Ledger.colors.warning
                            else -> Ledger.colors.destructive
                        },
                )
            }
            result.pValue?.let {
                InsightGap(6.dp)
                InsightNumberNote(
                    stringResource(
                        R.string.insights_caffeine_tested,
                        result.comparisons,
                        formatLocalizedNumber(it, 3, minDecimals = 3),
                    ),
                )
            }
            InsightGap(6.dp)
            InsightNote(stringResource(R.string.insights_correlation_disclaimer))
        }
        InsightBasisNote(InsightKind.CAFFEINE_SLEEP, rangeDays)
    }
}

/** Until when each dose fits; only the smallest and the largest one were measured. */
@Composable
private fun DoseCutoffRows(result: CaffeineSleepResult) {
    result.doseCutoffs.forEachIndexed { index, dose ->
        val maxMg = dose.maxMg
        LedgerRow(
            label =
                if (maxMg == null) {
                    stringResource(R.string.insights_caffeine_more)
                } else {
                    stringResource(R.string.insights_caffeine_up_to, maxMg)
                },
            suffix = if (index > 0 && maxMg != null) stringResource(R.string.insights_caffeine_estimate) else null,
            value = stringResource(R.string.insights_caffeine_until, clock(dose.cutoffMinutes)),
            minHeight = 36.dp,
            divider = index != result.doseCutoffs.lastIndex,
        )
    }
    InsightGap(6.dp)
    val bedtime = clock(result.bedtimeMinutes)
    InsightNumberNote(
        if (result.bedtimeAssumed) {
            stringResource(R.string.insights_caffeine_bedtime_assumed, bedtime)
        } else {
            stringResource(R.string.insights_caffeine_bedtime, bedtime, CAFFEINE_BEDTIME_NIGHTS)
        },
        style = Ledger.type.bodyDense,
    )
    InsightGap(6.dp)
    InsightNumberNote(stringResource(R.string.insights_caffeine_evidence))
}
