package com.bissbilanz.android.ui.components.insights

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.ConfidenceLevel
import com.bissbilanz.analytics.INSIGHT_ROUGH_MIN_DAYS
import com.bissbilanz.analytics.InsightKind
import com.bissbilanz.analytics.NutrientAdequacyItem
import com.bissbilanz.analytics.getConfidenceLevel
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.CollapsibleCard
import com.bissbilanz.android.ui.theme.Ledger
import kotlin.math.roundToInt

private const val ADEQUATE = 0.8
private const val LOW = 0.5

/**
 * Nutrient adequacy: how many nutrients reach 80% of their recommended intake as the figure,
 * then each nutrient with its share as a bar; a share under 80% is set in the warning tone,
 * under 50% in the destructive one.
 */
@Composable
fun NutrientAdequacyCard(
    adequacy: List<NutrientAdequacyItem>,
    days: Int,
    referenceSet: String,
) {
    // Fewer than 7 logged days but at least the rough floor: shown as a rough estimate.
    val confidence = getConfidenceLevel(days)
    val rough = InsightKind.NUTRIENT_ADEQUACY.isRoughEstimate(confidence, days)
    CollapsibleCard(title = stringResource(R.string.insights_nutrient_adequacy_title), sectionId = "nutrient_adequacy") {
        if (adequacy.isEmpty() || (confidence == ConfidenceLevel.INSUFFICIENT && !rough)) {
            InsightNote(stringResource(R.string.insights_needs_food_days, INSIGHT_ROUGH_MIN_DAYS))
            return@CollapsibleCard
        }
        val adequate = adequacy.count { it.ratio >= ADEQUATE }
        InsightFigure("$adequate/${adequacy.size}", stringResource(R.string.insights_adequacy_figure_label))
        InsightGap(8.dp)
        adequacy.forEachIndexed { index, (rda, ratio) ->
            InsightBarRow(
                label = nutrientDisplayName(rda.nutrientKey),
                suffix =
                    if (referenceSet != "us" && rda.source == "us") stringResource(R.string.insights_reference_from_us) else null,
                value = "${(ratio * 100).roundToInt()}%",
                progress = ratio.coerceIn(0.0, 1.0).toFloat(),
                divider = index != adequacy.lastIndex,
                valueColor =
                    when {
                        ratio < LOW -> Ledger.colors.destructive
                        ratio < ADEQUATE -> Ledger.colors.warning
                        else -> Ledger.colors.ink
                    },
            )
        }
        when (referenceSet) {
            "ch" -> R.string.insights_reference_basis_ch
            "custom" -> R.string.insights_reference_basis_custom
            else -> null
        }?.let {
            InsightGap(8.dp)
            InsightNote(stringResource(it))
        }
        if (rough) InsightRoughNote(stringResource(R.string.insights_rough_days, days))
    }
}
