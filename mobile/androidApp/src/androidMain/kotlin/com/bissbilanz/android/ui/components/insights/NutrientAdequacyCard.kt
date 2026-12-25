package com.bissbilanz.android.ui.components.insights

import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.ConfidenceLevel
import com.bissbilanz.analytics.INSIGHT_ROUGH_MIN_DAYS
import com.bissbilanz.analytics.InsightKind
import com.bissbilanz.analytics.NutrientAdequacyItem
import com.bissbilanz.analytics.getConfidenceLevel
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.CollapsibleCard
import com.bissbilanz.android.ui.components.Eyebrow
import com.bissbilanz.android.ui.components.appendWithMonoNumbers
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.formatLocalizedNumber
import kotlin.math.roundToInt

/**
 * Nutrient adequacy, judged as on the web: how many nutrients are likely adequate as the figure,
 * then each measured nutrient with its share of the reference as a bar, the verdict, the average
 * intake and the days it was measured on; nutrients nothing measured are listed apart. A lower
 * bound, which supplements brought while most food carried no value, reads "≥" and "at least".
 */
@Composable
fun NutrientAdequacyCard(
    adequacy: List<NutrientAdequacyItem>,
    days: Int,
    referenceSet: String,
    biologicalSex: String?,
) {
    // Fewer than 7 logged days but at least the rough floor: shown as a rough estimate.
    val confidence = getConfidenceLevel(days)
    val rough = InsightKind.NUTRIENT_ADEQUACY.isRoughEstimate(confidence, days)
    CollapsibleCard(title = stringResource(R.string.insights_nutrient_adequacy_title), sectionId = "nutrient_adequacy") {
        if (adequacy.isEmpty() || (confidence == ConfidenceLevel.INSUFFICIENT && !rough)) {
            InsightNote(stringResource(R.string.insights_needs_food_days, INSIGHT_ROUGH_MIN_DAYS))
            return@CollapsibleCard
        }
        val (measured, unmeasured) = adequacy.partition { it.coveredDays > 0 }
        if (measured.isNotEmpty()) {
            val adequate = measured.count { it.assessment.verdict == "likely_adequate" }
            InsightFigure("$adequate/${measured.size}", stringResource(R.string.insights_adequacy_figure_label))
            InsightGap(8.dp)
            measured.forEachIndexed { index, item ->
                AdequacyRow(item, referenceSet, divider = index != measured.lastIndex)
            }
        }
        if (unmeasured.isNotEmpty()) {
            InsightGap()
            Eyebrow(stringResource(R.string.insights_adequacy_unmeasured, unmeasured.size))
            InsightGap(6.dp)
            InsightNote(unmeasured.map { nutrientDisplayName(it.rda.nutrientKey) }.joinToString(", "))
            InsightGap(6.dp)
            InsightNote(stringResource(R.string.insights_adequacy_unmeasured_hint))
        }
        val sex =
            stringResource(
                when (biologicalSex) {
                    "male" -> R.string.insights_sex_male
                    "female" -> R.string.insights_sex_female
                    else -> R.string.insights_sex_unset
                },
            )
        InsightGap()
        InsightNote(
            stringResource(
                when (referenceSet) {
                    "ch" -> R.string.insights_reference_basis_ch
                    "custom" -> R.string.insights_reference_basis_custom
                    else -> R.string.insights_reference_basis_us
                },
                sex,
            ),
        )
        if (measured.any { it.lowerBound }) {
            InsightGap(8.dp)
            InsightNote(stringResource(R.string.insights_adequacy_lower_bound_note))
        }
        if (biologicalSex == null) {
            InsightGap(8.dp)
            InsightNote(stringResource(R.string.insights_adequacy_set_sex))
        }
        if (rough) InsightRoughNote(stringResource(R.string.insights_rough_days, days))
    }
}

@Composable
private fun AdequacyRow(
    item: NutrientAdequacyItem,
    referenceSet: String,
    divider: Boolean,
) {
    val assessment = item.assessment
    val pct =
        when {
            item.lowerBound -> "≥ ${assessment.pctLow.roundToInt()}%"
            assessment.pctLow.roundToInt() != assessment.pctHigh.roundToInt() ->
                "${assessment.pctLow.roundToInt()}–${assessment.pctHigh.roundToInt()}%"
            else -> "${assessment.pct.roundToInt()}%"
        }
    val intake = "${formatLocalizedNumber(item.avgIntake, 1)} ${item.rda.unit}"
    val caption =
        listOf(
            adequacyLabel(item, referenceSet),
            if (item.lowerBound) stringResource(R.string.insights_adequacy_at_least, intake) else intake,
            stringResource(R.string.insights_adequacy_days, item.coveredDays),
        ).joinToString(" · ")
    InsightBarRow(
        label = nutrientDisplayName(item.rda.nutrientKey),
        value = pct,
        progress = (assessment.pct / 100.0).coerceIn(0.0, 1.0).toFloat(),
        color = if (assessment.verdict == "no_conclusion") Ledger.colors.tertiary else Ledger.colors.ink,
        valueColor = verdictTone(assessment.verdict),
        caption = buildAnnotatedString { appendWithMonoNumbers(caption) },
        captionStyle = Ledger.type.label,
        divider = divider,
    )
}

@Composable
private fun adequacyLabel(
    item: NutrientAdequacyItem,
    referenceSet: String,
): String {
    val assessment = item.assessment
    val source = item.rda.source
    val open = item.lowerBound && assessment.verdict == "no_conclusion"
    val custom =
        when {
            source != "custom" || open -> null
            assessment.verdict == "likely_adequate" ->
                if (assessment.type == "cdrr") R.string.insights_adequacy_within_custom else R.string.insights_adequacy_meets_custom
            assessment.verdict == "no_conclusion" -> R.string.insights_adequacy_below_custom
            assessment.verdict == "above_limit" -> R.string.insights_adequacy_above_custom
            else -> null
        }
    if (custom != null) return stringResource(custom)
    val label =
        when (assessment.verdict) {
            "likely_adequate" -> stringResource(R.string.insights_adequacy_likely_adequate)
            "no_conclusion" if open -> stringResource(R.string.insights_adequacy_lower_bound)
            "uncertain" ->
                stringResource(
                    if (source == "ch" && assessment.type == "rda") {
                        R.string.insights_adequacy_below_recommended
                    } else {
                        R.string.insights_adequacy_uncertain
                    },
                )
            "likely_inadequate" -> stringResource(R.string.insights_adequacy_likely_inadequate)
            "above_limit" ->
                stringResource(R.string.insights_adequacy_above_limit, "${formatLocalizedNumber(assessment.target, 1)} ${item.rda.unit}")
            "depends_on_sex" -> stringResource(R.string.insights_adequacy_depends_on_sex)
            else -> stringResource(R.string.insights_adequacy_no_conclusion)
        }
    return if (referenceSet != "us" && source == "us") "$label · ${stringResource(R.string.insights_reference_from_us)}" else label
}

@Composable
private fun verdictTone(verdict: String): Color =
    when (verdict) {
        "likely_adequate" -> Ledger.colors.ink
        "uncertain", "depends_on_sex", "above_limit" -> Ledger.colors.warning
        "likely_inadequate" -> Ledger.colors.destructive
        else -> Ledger.colors.secondary
    }
