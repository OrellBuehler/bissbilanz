package com.bissbilanz.android.ui.components.insights

import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.AdequacyAssessment
import com.bissbilanz.analytics.ConfidenceLevel
import com.bissbilanz.analytics.INSIGHT_ROUGH_MIN_DAYS
import com.bissbilanz.analytics.InsightKind
import com.bissbilanz.analytics.OmegaResult
import com.bissbilanz.analytics.RdaEntry
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.CollapsibleCard
import com.bissbilanz.android.ui.components.SectionStatus
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.formatLocalizedNumber

/**
 * Omega 6 : 3: the ratio as the figure, reported without a verdict, then omega-3 and omega-6
 * each against its adequate intake as a bar row with the adequacy verdict under it, and the
 * note on why the ratio itself is not judged, with its sources.
 */
@Composable
fun OmegaRatioCard(
    result: OmegaResult,
    referenceSet: String,
    references: List<RdaEntry>,
) {
    fun custom(key: String) = references.firstOrNull { it.nutrientKey == key }?.source == "custom"

    // Below the normal 7 days but at or above the rough floor: shown as a rough estimate.
    val rough = InsightKind.OMEGA_RATIO.isRoughEstimate(result.confidence, result.sampleSize)
    val insufficient = result.confidence == ConfidenceLevel.INSUFFICIENT && !rough
    val days = pluralStringResource(R.plurals.insights_days_count, result.sampleSize, result.sampleSize)
    CollapsibleCard(
        title = stringResource(R.string.insights_omega_ratio_title),
        sectionId = "omega_ratio",
        status = if (insufficient) null else ({ SectionStatus(days) }),
    ) {
        if (insufficient) {
            InsightNote(stringResource(R.string.insights_needs_omega_days, INSIGHT_ROUGH_MIN_DAYS))
            return@CollapsibleCard
        }
        InsightFigure(
            value = result.ratio?.let { "${formatLocalizedNumber(it, 1)}:1" } ?: "—",
            label = stringResource(R.string.insights_omega_ratio_label),
        )
        InsightGap(8.dp)
        OmegaAdequacyRow("omega3", result.avgOmega3, result.omega3Adequacy, custom("omega3"), divider = result.omega6Adequacy != null)
        OmegaAdequacyRow("omega6", result.avgOmega6, result.omega6Adequacy, custom("omega6"), divider = false)
        InsightGap()
        if (listOfNotNull(result.omega3Adequacy, result.omega6Adequacy).any { it.targetLow != it.targetHigh }) {
            InsightNote(stringResource(R.string.insights_adequacy_set_sex))
            InsightGap(8.dp)
        }
        InsightNote(stringResource(R.string.insights_omega_note))
        InsightGap(8.dp)
        InsightNote(stringResource(R.string.insights_omega_limitation))
        InsightGap(8.dp)
        InsightNote(
            stringResource(
                when (referenceSet) {
                    "ch" -> R.string.insights_omega_sources_ch
                    "custom" -> R.string.insights_omega_sources_custom
                    else -> R.string.insights_omega_sources
                },
            ),
            style = Ledger.type.caption,
        )
        if (rough) InsightRoughNote(stringResource(R.string.insights_rough_days, result.sampleSize))
    }
}

/**
 * One fatty acid against its adequate intake: the reference beside the name (a range while the
 * biological sex is not set), the daily intake right, a bar to the reference and the verdict
 * under it. Below the AI nothing can be concluded, so that row stays secondary, not a warning.
 */
@Composable
private fun OmegaAdequacyRow(
    nutrientKey: String,
    intake: Double,
    adequacy: AdequacyAssessment?,
    custom: Boolean,
    divider: Boolean,
) {
    adequacy ?: return
    val reference =
        if (adequacy.targetLow != adequacy.targetHigh) {
            "${formatLocalizedNumber(adequacy.targetLow, 1)}–${formatLocalizedNumber(adequacy.targetHigh, 1)} g"
        } else {
            "${formatLocalizedNumber(adequacy.target, 1)} g"
        }
    InsightBarRow(
        label = nutrientDisplayName(nutrientKey),
        suffix = stringResource(if (custom) R.string.insights_reference_custom else R.string.insights_omega_reference, reference),
        value = stringResource(R.string.insights_grams_per_day, formatLocalizedNumber(intake, 1)),
        valueColor = verdictColor(adequacy.verdict),
        progress = (adequacy.pct / 100.0).coerceIn(0.0, 1.0).toFloat(),
        color = if (adequacy.verdict == "no_conclusion") Ledger.colors.tertiary else Ledger.colors.ink,
        caption = if (custom) customVerdictLabel(adequacy.verdict) else verdictLabel(adequacy.verdict),
        captionStyle = Ledger.type.label,
        divider = divider,
    )
}

/** The nutrient adequacy wording; an adequate-intake reference only ever yields these three. */
@Composable
private fun verdictLabel(verdict: String): String =
    stringResource(
        when (verdict) {
            "likely_adequate" -> R.string.insights_adequacy_likely_adequate
            "depends_on_sex" -> R.string.insights_adequacy_depends_on_sex
            else -> R.string.insights_adequacy_no_conclusion
        },
    )

@Composable
private fun customVerdictLabel(verdict: String): String =
    stringResource(if (verdict == "likely_adequate") R.string.insights_adequacy_meets_custom else R.string.insights_adequacy_below_custom)

@Composable
private fun verdictColor(verdict: String): Color =
    when (verdict) {
        "likely_adequate" -> Ledger.colors.ink
        "depends_on_sex" -> Ledger.colors.warning
        else -> Ledger.colors.secondary
    }
