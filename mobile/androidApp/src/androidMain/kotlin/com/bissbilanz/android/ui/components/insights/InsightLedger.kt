package com.bissbilanz.android.ui.components.insights

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.NutrientCorrelation
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.LedgerBar
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.ScaleBar
import com.bissbilanz.android.ui.components.ScaleTick
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import kotlin.math.abs

/**
 * A ledger row with a thin bar under it: [label] (with an optional 13sp [suffix]) left, a mono
 * [value] right, then a 4dp bar filled to [progress] in [color] on a hairline track, an
 * optional mono [caption] and the hairline (unless [divider] is off, for the last row of a ledger). Used where every row of a ledger has its own
 * share or score: goal adherence, nutrient adequacy, a macro's top sources, caffeine by hour.
 */
@Composable
fun InsightBarRow(
    label: String,
    value: String,
    progress: Float,
    modifier: Modifier = Modifier,
    suffix: String? = null,
    caption: CharSequence? = null,
    color: Color = Ledger.colors.ink,
    valueColor: Color = Ledger.colors.ink,
    labelStyle: TextStyle = Ledger.type.bodyDense,
    captionStyle: TextStyle = Ledger.type.meta,
    onClick: (() -> Unit)? = null,
    divider: Boolean = true,
    leading: (@Composable RowScope.() -> Unit)? = null,
    trailing: (@Composable RowScope.() -> Unit)? = null,
) {
    val secondary = Ledger.colors.secondary
    val suffixStyle = Ledger.type.label
    Column(modifier = modifier.fillMaxWidth()) {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
                    .padding(vertical = 9.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            leading?.invoke(this)
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(
                        buildAnnotatedString {
                            append(label)
                            if (!suffix.isNullOrEmpty()) {
                                append(" ")
                                withStyle(
                                    SpanStyle(fontSize = suffixStyle.fontSize, fontFamily = suffixStyle.fontFamily, color = secondary),
                                ) { append(suffix) }
                            }
                        },
                        style = labelStyle,
                        color = Ledger.colors.ink,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    Text(value, style = Ledger.type.rowValue, color = valueColor, maxLines = 1)
                }
                LedgerBar(progress = progress, color = color)
                caption?.let {
                    Text(it as? AnnotatedString ?: AnnotatedString(it.toString()), style = captionStyle, color = secondary, maxLines = 2)
                }
            }
            trailing?.invoke(this)
        }
        if (divider) HairlineRule()
    }
}

/**
 * A correlation coefficient on its scale: −1 to +1 with zero in the middle, the 3dp ink marker
 * at [r]. No good zone: which direction is good depends on what is being correlated.
 */
@Composable
fun CorrelationScale(
    r: Double,
    contentDescription: String,
    modifier: Modifier = Modifier,
) {
    ScaleBar(
        marker = ((r.coerceIn(-1.0, 1.0) + 1.0) / 2.0).toFloat(),
        contentDescription = contentDescription,
        modifier = modifier,
        ticks = listOf(ScaleTick(0f, "−1"), ScaleTick(0.5f, "0"), ScaleTick(1f, "+1")),
    )
}

/**
 * A correlation screen as a ledger: the strongest link ([correlations] come strongest first)
 * as the figure, labelled by [figureLabel] with the nutrient's name, on a [CorrelationScale],
 * then every nutrient with its coefficient, the strong ones set in ink.
 */
@Composable
fun CorrelationLedger(
    correlations: List<NutrientCorrelation>,
    figureLabel: @Composable (nutrient: String) -> String,
) {
    val top = correlations.firstOrNull() ?: return
    val topText = signedNumber(top.correlation.r, 2)
    InsightFigure(topText, figureLabel(nutrientDisplayName(top.nutrientKey)))
    InsightGap()
    CorrelationScale(top.correlation.r, stringResource(R.string.insights_correlation_scale_description, topText))
    InsightGap(8.dp)
    correlations.forEachIndexed { index, nc ->
        val strong = abs(nc.correlation.r) >= 0.5
        LedgerRow(
            label = nutrientDisplayName(nc.nutrientKey),
            value = signedNumber(nc.correlation.r, 2),
            valueStyle = if (strong) Ledger.type.rowTotal else Ledger.type.rowValue,
            valueColor = if (strong) Ledger.colors.ink else Ledger.colors.secondary,
            minHeight = 36.dp,
            divider = index != correlations.lastIndex,
        )
    }
}

/** How strong a correlation of [r] is, in words: the status of a correlation section. */
@Composable
fun correlationStrength(r: Double): String =
    stringResource(
        when {
            abs(r) >= 0.5 -> R.string.insights_correlation_strong
            abs(r) >= 0.3 -> R.string.insights_correlation_moderate
            else -> R.string.insights_correlation_weak
        },
    )

/**
 * Shades of ink for series that have no colour of their own (meals in a split bar, heatmap
 * steps): [index] 0 is solid ink, each further one lighter, ending at the tertiary tone.
 */
@Composable
fun inkShade(index: Int): Color {
    val ink = Ledger.colors.ink
    return when (index) {
        0 -> ink
        1 -> ink.copy(alpha = 0.62f)
        2 -> ink.copy(alpha = 0.36f)
        3 -> ink.copy(alpha = 0.18f)
        else -> ink.copy(alpha = (0.18f - 0.03f * (index - 3)).coerceAtLeast(0.08f))
    }
}

/**
 * The small square that ties a ledger row to its segment of a split bar or its point on a
 * chart. [outlined] draws only a hairline frame (a "no data" key).
 */
@Composable
fun ShadeSwatch(
    color: Color,
    modifier: Modifier = Modifier,
    size: Dp = 10.dp,
    outlined: Boolean = false,
) {
    val shape = RoundedCornerShape(Dimens.BarRadius)
    Box(
        modifier =
            modifier
                .size(size)
                .then(
                    if (outlined) {
                        Modifier.border(Dimens.Hairline, Ledger.colors.tertiary, shape)
                    } else {
                        Modifier.background(color, shape)
                    },
                ),
    )
}

/** The space between the figure, the chart or bar and the rows of an insight section. */
@Composable
fun InsightGap(height: Dp = 10.dp) {
    Spacer(Modifier.height(height))
}

/**
 * When in the day something happens: one ink bar per hour of [counts] (24 values, midnight
 * first) on a hairline baseline, empty hours as a hairline stub, mono hour ticks below.
 */
@Composable
fun HourHistogram(
    counts: List<Int>,
    contentDescription: String,
    modifier: Modifier = Modifier,
) {
    val ink = Ledger.colors.ink
    val hairline = Ledger.colors.hairline
    val max = (counts.maxOrNull() ?: 0).coerceAtLeast(1)
    Column(modifier = modifier.fillMaxWidth().semantics(mergeDescendants = true) { this.contentDescription = contentDescription }) {
        Canvas(modifier = Modifier.fillMaxWidth().height(44.dp)) {
            val slots = counts.size.coerceAtLeast(1)
            val slot = size.width / slots
            val gap = (slot * 0.25f).coerceAtMost(3.dp.toPx())
            val radius = CornerRadius(1.dp.toPx())
            val stub = 1.dp.toPx()
            counts.forEachIndexed { hour, count ->
                val x = hour * slot + gap / 2
                val height = if (count > 0) (count.toFloat() / max) * size.height else stub
                drawRoundRect(
                    color = if (count > 0) ink else hairline,
                    topLeft = Offset(x, size.height - height),
                    size = Size(slot - gap, height),
                    cornerRadius = radius,
                )
            }
        }
        Spacer(Modifier.height(6.dp))
        val last = counts.size.coerceAtLeast(1)
        ScaleTicksRow(listOf(0, 6, 12, 18, 24).map { ScaleTick(it / last.toFloat(), (it % 24).toString().padStart(2, '0')) })
    }
}

/** Mono tick labels spread under a chart: first left, last right, the rest centred on their position. */
@Composable
private fun ScaleTicksRow(ticks: List<ScaleTick>) {
    Layout(
        content = { ticks.forEach { Text(it.label, style = Ledger.type.meta, color = Ledger.colors.secondary, maxLines = 1) } },
        modifier = Modifier.fillMaxWidth(),
    ) { measurables, constraints ->
        val placeables = measurables.map { it.measure(constraints.copy(minWidth = 0)) }
        val width = constraints.maxWidth
        layout(width, placeables.maxOfOrNull { it.height } ?: 0) {
            placeables.forEachIndexed { index, placeable ->
                val at = (ticks[index].at.coerceIn(0f, 1f) * width).toInt()
                val x =
                    when (index) {
                        0 -> 0
                        placeables.lastIndex -> width - placeable.width
                        else -> at - placeable.width / 2
                    }
                placeable.place(x.coerceIn(0, (width - placeable.width).coerceAtLeast(0)), 0)
            }
        }
    }
}
