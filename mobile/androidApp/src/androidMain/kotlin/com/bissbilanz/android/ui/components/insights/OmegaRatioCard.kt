package com.bissbilanz.android.ui.components.insights

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.ConfidenceLevel
import com.bissbilanz.analytics.OmegaResult
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.CollapsibleCard
import com.bissbilanz.android.ui.components.ScaleBar
import com.bissbilanz.android.ui.components.ScaleTick
import com.bissbilanz.android.ui.components.SectionStatus
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.formatLocalizedNumber

/** Where the scale ends: a 10:1 ratio sits at the right edge, the 4:1 limit at 40%. */
private const val OMEGA_SCALE_MAX = 10.0
private const val OMEGA_IDEAL_LIMIT = 4.0

/**
 * Omega 6 : 3: the ratio as the figure with the daily omega-3 and omega-6 beside it, then the
 * ratio on a 1:1 to 10:1 scale whose good zone ends at the 4:1 limit.
 */
@Composable
fun OmegaRatioCard(result: OmegaResult) {
    val insufficient = result.confidence == ConfidenceLevel.INSUFFICIENT
    val statusColor =
        when (result.status) {
            "optimal" -> Ledger.colors.positive
            "elevated" -> Ledger.colors.secondary
            "high" -> Ledger.colors.warning
            else -> Ledger.colors.destructive
        }
    val statusLabel =
        when (result.status) {
            "optimal" -> stringResource(R.string.insights_omega_optimal)
            "elevated" -> stringResource(R.string.insights_omega_elevated)
            "high" -> stringResource(R.string.insights_omega_high)
            else -> stringResource(R.string.insights_omega_critical)
        }
    CollapsibleCard(
        title = stringResource(R.string.insights_omega_ratio_title),
        sectionId = "omega_ratio",
        status = if (insufficient) null else ({ SectionStatus(statusLabel, color = statusColor) }),
    ) {
        if (insufficient) {
            InsightNote(stringResource(R.string.insights_needs_omega_days_7))
            return@CollapsibleCard
        }
        val ratio = result.ratio
        val ratioText = ratio?.let { "${formatLocalizedNumber(it, 1)}:1" } ?: "—"
        InsightFigure(
            value = ratioText,
            label = null,
            aside =
                listOf(
                    "ω-3 " + stringResource(R.string.insights_grams_per_day, formatLocalizedNumber(result.avgOmega3, 1)),
                    "ω-6 " + stringResource(R.string.insights_grams_per_day, formatLocalizedNumber(result.avgOmega6, 1)),
                ),
        )
        if (ratio != null) {
            Spacer(Modifier.height(10.dp))
            ScaleBar(
                marker = (ratio / OMEGA_SCALE_MAX).toFloat(),
                bandStart = 0f,
                bandEnd = (OMEGA_IDEAL_LIMIT / OMEGA_SCALE_MAX).toFloat(),
                ticks =
                    listOf(
                        ScaleTick(0f, "1:1"),
                        ScaleTick((OMEGA_IDEAL_LIMIT / OMEGA_SCALE_MAX).toFloat(), stringResource(R.string.insights_omega_limit_tick)),
                        ScaleTick(1f, "10:1"),
                    ),
                contentDescription = stringResource(R.string.insights_omega_scale_description, ratioText),
            )
        }
        Spacer(Modifier.height(8.dp))
        InsightNote(stringResource(R.string.insights_omega_ideal_ratio))
    }
}
