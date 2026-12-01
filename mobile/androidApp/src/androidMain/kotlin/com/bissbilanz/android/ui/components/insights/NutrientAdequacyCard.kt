package com.bissbilanz.android.ui.components.insights

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.NutrientAdequacyItem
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
fun NutrientAdequacyCard(adequacy: List<NutrientAdequacyItem>) {
    CollapsibleCard(title = stringResource(R.string.insights_nutrient_adequacy_title), sectionId = "nutrient_adequacy") {
        if (adequacy.isEmpty()) {
            InsightNote(stringResource(R.string.insights_not_enough_data))
            return@CollapsibleCard
        }
        val adequate = adequacy.count { it.ratio >= ADEQUATE }
        InsightFigure("$adequate/${adequacy.size}", stringResource(R.string.insights_adequacy_figure_label))
        InsightGap(8.dp)
        adequacy.forEach { (rda, ratio) ->
            InsightBarRow(
                label = nutrientDisplayName(rda.nutrientKey),
                value = "${(ratio * 100).roundToInt()}%",
                progress = ratio.coerceIn(0.0, 1.0).toFloat(),
                valueColor =
                    when {
                        ratio < LOW -> Ledger.colors.destructive
                        ratio < ADEQUATE -> Ledger.colors.warning
                        else -> Ledger.colors.ink
                    },
            )
        }
    }
}
