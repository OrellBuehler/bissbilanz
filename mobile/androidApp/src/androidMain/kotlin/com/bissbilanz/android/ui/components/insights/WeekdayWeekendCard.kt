package com.bissbilanz.android.ui.components.insights

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.ConfidenceLevel
import com.bissbilanz.analytics.INSIGHT_ROUGH_MIN_DAYS_PER_SIDE
import com.bissbilanz.analytics.InsightKind
import com.bissbilanz.analytics.WeekdayWeekendResult
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.CollapsibleCard
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.util.formatAsInt
import kotlin.math.roundToInt

private const val LABEL_WEIGHT = 1.3f

/**
 * Weekday vs weekend: the weekend's kcal difference as the figure with its percentage beside
 * it, then a two-column table of the average calories and macros on weekdays and weekends.
 */
@Composable
fun WeekdayWeekendCard(
    result: WeekdayWeekendResult,
    rangeDays: Int,
) {
    // Fewer than 7 days on a side but at least the rough floor: shown as a rough estimate.
    val kind = InsightKind.WEEKDAY_WEEKEND
    val rough = kind.isRoughEstimate(result.confidence, minOf(result.weekday.days, result.weekend.days))
    if (result.confidence == ConfidenceLevel.INSUFFICIENT && !rough) {
        CollapsibleCard(title = stringResource(R.string.insights_weekday_weekend_title), sectionId = "weekday_weekend") {
            InsightNote(stringResource(R.string.insights_needs_weekday_weekend_days, INSIGHT_ROUGH_MIN_DAYS_PER_SIDE))
            InsightBasisNote(kind, rangeDays)
        }
        return
    }
    CollapsibleCard(title = stringResource(R.string.insights_weekday_weekend_title), sectionId = "weekday_weekend") {
        InsightFigure(
            value = signedNumber(result.calorieDelta.roundToInt().toDouble(), 0),
            label = stringResource(R.string.insights_kcal_on_weekends),
            aside = listOf("${signedNumber(result.calorieDeltaPct.roundToInt().toDouble(), 0)}%"),
        )
        Spacer(Modifier.height(10.dp))
        ComparisonHeader(stringResource(R.string.insights_weekday), stringResource(R.string.insights_weekend))
        ComparisonRow(
            label = stringResource(R.string.macro_calories),
            weekday = stringResource(R.string.format_kcal, result.weekday.avgCalories.formatAsInt()),
            weekend = stringResource(R.string.format_kcal, result.weekend.avgCalories.formatAsInt()),
        )
        ComparisonRow(stringResource(R.string.macro_protein), grams(result.weekday.avgProtein), grams(result.weekend.avgProtein))
        ComparisonRow(stringResource(R.string.macro_carbs), grams(result.weekday.avgCarbs), grams(result.weekend.avgCarbs))
        ComparisonRow(stringResource(R.string.macro_fat), grams(result.weekday.avgFat), grams(result.weekend.avgFat), divider = false)
        if (rough) {
            InsightRoughNote(
                stringResource(R.string.insights_rough_weekday_weekend, result.weekday.days, result.weekend.days),
            )
        }
        InsightBasisNote(kind, rangeDays)
    }
}

private fun grams(value: Double): String = "${value.formatAsInt()} g"

@Composable
private fun ComparisonHeader(
    weekday: String,
    weekend: String,
) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(bottom = 2.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Spacer(Modifier.weight(LABEL_WEIGHT))
        ColumnLabel(weekday)
        ColumnLabel(weekend)
    }
}

@Composable
private fun RowScope.ColumnLabel(text: String) {
    Text(
        text,
        modifier = Modifier.weight(1f),
        style = Ledger.type.caption,
        color = Ledger.colors.secondary,
        textAlign = TextAlign.End,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
    )
}

@Composable
private fun ComparisonRow(
    label: String,
    weekday: String,
    weekend: String,
    divider: Boolean = true,
) {
    Column(modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier.fillMaxWidth().heightIn(min = 36.dp).padding(vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(
                label,
                modifier = Modifier.weight(LABEL_WEIGHT),
                style = Ledger.type.bodyDense,
                color = Ledger.colors.ink,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            ComparisonValue(weekday)
            ComparisonValue(weekend)
        }
        if (divider) HairlineRule()
    }
}

@Composable
private fun RowScope.ComparisonValue(text: String) {
    Text(
        text,
        modifier = Modifier.weight(1f),
        style = Ledger.type.rowValue,
        color = Ledger.colors.ink,
        textAlign = TextAlign.End,
        maxLines = 1,
    )
}
