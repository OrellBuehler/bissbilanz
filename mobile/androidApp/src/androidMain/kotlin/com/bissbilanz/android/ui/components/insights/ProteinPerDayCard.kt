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
import com.bissbilanz.analytics.PROTEIN_PER_DAY_BAND_HIGH_G_PER_KG
import com.bissbilanz.analytics.PROTEIN_PER_DAY_BAND_LOW_G_PER_KG
import com.bissbilanz.analytics.PROTEIN_PER_DAY_SCALE_MAX_G_PER_KG
import com.bissbilanz.analytics.ProteinPerDayResult
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.CollapsibleCard
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.ScaleBar
import com.bissbilanz.android.ui.components.ScaleTick
import com.bissbilanz.android.ui.components.mealTypeDisplayName
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.formatLocalizedNumber

private fun onScale(gPerKg: Double): Float = (gPerKg / PROTEIN_PER_DAY_SCALE_MAX_G_PER_KG).toFloat()

/** Whole grams, one decimal below 10 g, like the web's `formatGrams`. */
private fun grams(value: Double): String = "${formatLocalizedNumber(value, if (value < 10) 1 else 0)} g"

/**
 * Protein per day: grams per kg of body weight as the figure, drawn on a scale with the
 * studied band marked, then the grams and the lowest meal. Without a weight the grams are the
 * figure and a line asks for one.
 */
@Composable
fun ProteinPerDayCard(result: ProteinPerDayResult) {
    // Below the normal 7 days but at or above the rough floor: shown as a rough estimate.
    val rough = InsightKind.PROTEIN_DISTRIBUTION.isRoughEstimate(result.confidence, result.sampleSize)
    if (result.confidence == ConfidenceLevel.INSUFFICIENT && !rough) {
        CollapsibleCard(title = stringResource(R.string.insights_protein_per_day), sectionId = "protein_dist") {
            InsightNote(stringResource(R.string.insights_needs_food_days, INSIGHT_ROUGH_MIN_DAYS))
        }
        return
    }
    CollapsibleCard(title = stringResource(R.string.insights_protein_per_day), sectionId = "protein_dist") {
        val perKg = result.perKg
        val lowestMeal = result.lowestMeal
        if (perKg != null) {
            val perKgText = formatLocalizedNumber(perKg, 1, minDecimals = 1)
            val low = formatLocalizedNumber(PROTEIN_PER_DAY_BAND_LOW_G_PER_KG, 1)
            val high = formatLocalizedNumber(PROTEIN_PER_DAY_BAND_HIGH_G_PER_KG, 1)
            InsightFigure(perKgText, stringResource(R.string.insights_protein_per_kg))
            Spacer(Modifier.height(10.dp))
            ScaleBar(
                marker = onScale(perKg),
                bandStart = onScale(PROTEIN_PER_DAY_BAND_LOW_G_PER_KG),
                bandEnd = onScale(PROTEIN_PER_DAY_BAND_HIGH_G_PER_KG),
                ticks =
                    listOf(
                        ScaleTick(0f, "0"),
                        ScaleTick(onScale(PROTEIN_PER_DAY_BAND_LOW_G_PER_KG), low),
                        ScaleTick(onScale(PROTEIN_PER_DAY_BAND_HIGH_G_PER_KG), high),
                    ),
                contentDescription =
                    stringResource(
                        R.string.insights_protein_scale,
                        perKgText,
                        formatLocalizedNumber(PROTEIN_PER_DAY_SCALE_MAX_G_PER_KG, 1),
                        low,
                        high,
                    ),
            )
            Spacer(Modifier.height(8.dp))
            LedgerRow(
                label = stringResource(R.string.insights_protein_average),
                value = "${formatLocalizedNumber(result.avgPerDay, 0)} g",
                minHeight = 36.dp,
                divider = lowestMeal != null,
            )
        } else {
            InsightFigure(formatLocalizedNumber(result.avgPerDay, 0), stringResource(R.string.insights_protein_grams_per_day))
            InsightGap(6.dp)
            InsightNote(stringResource(R.string.insights_protein_weight_needed), style = Ledger.type.bodyDense)
        }
        if (lowestMeal != null) {
            LedgerRow(
                label = stringResource(R.string.insights_protein_lowest_meal, mealTypeDisplayName(lowestMeal.mealType)),
                value = grams(lowestMeal.avgProtein),
                minHeight = 36.dp,
                divider = false,
            )
        }
        InsightGap(6.dp)
        InsightNumberNote(stringResource(R.string.insights_protein_guide))
        if (rough) InsightRoughNote(stringResource(R.string.insights_rough_days, result.sampleSize))
    }
}
