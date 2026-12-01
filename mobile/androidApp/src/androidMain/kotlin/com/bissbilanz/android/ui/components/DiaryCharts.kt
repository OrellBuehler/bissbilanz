package com.bissbilanz.android.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.formatLocalizedNumber
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.pow
import kotlin.math.roundToInt

// Charts of the diary and body tracking screens, drawn the Ledger way: hairline grid lines,
// marks in ink (or the one colour that means something), axis and tick labels in mono 12.

enum class LedgerChartStyle { Bars, Line }

/**
 * Evenly spaced, rounded axis ticks spanning [lo]..[hi] (about [count] of them), so a scale
 * reads 6 · 7 · 8 rather than 6.13 · 7.08 · 8.02.
 */
internal fun ledgerAxisTicks(
    lo: Float,
    hi: Float,
    count: Int = 3,
): List<Float> {
    val low = if (hi > lo) lo else lo - 1f
    val high = if (hi > lo) hi else hi + 1f
    val raw = (high - low) / (count - 1).coerceAtLeast(1)
    val magnitude = 10.0.pow(floor(log10(raw.toDouble()))).toFloat()
    val step =
        listOf(1f, 2f, 2.5f, 5f, 10f)
            .map { it * magnitude }
            .first { it >= raw }
    val start = floor(low / step) * step
    val end = ceil(high / step) * step
    val ticks = mutableListOf<Float>()
    var t = start
    while (t <= end + step / 2) {
        ticks += t
        t += step
    }
    return ticks
}

/** Decimals the tick labels of [ticks] need to stay distinct. */
internal fun ledgerTickDecimals(ticks: List<Float>): Int {
    val step = if (ticks.size > 1) ticks[1] - ticks[0] else 1f
    return if (step < 1f) 1 else 0
}

/** Indices of at most [max] x-axis labels spread over [count] points, first and last included. */
internal fun ledgerLabelIndices(
    count: Int,
    max: Int = 5,
): List<Int> {
    if (count <= 0) return emptyList()
    if (count <= max) return (0 until count).toList()
    return (0 until max).map { (it * (count - 1) / (max - 1).toFloat()).roundToInt() }.distinct()
}

/**
 * Draws x-axis [labels] centred on their x positions along the bottom edge, clamped inside
 * [left]..[right], skipping one that would touch its left neighbour.
 */
internal fun DrawScope.drawAxisLabels(
    labels: List<Pair<Float, TextLayoutResult>>,
    left: Float,
    right: Float,
) {
    var minX = left
    val gap = 6.dp.toPx()
    labels.forEach { (x, layout) ->
        val w = layout.size.width
        val desired = (x - w / 2f).coerceIn(left, (right - w).coerceAtLeast(left))
        if (desired < minX) return@forEach
        drawText(layout, topLeft = Offset(desired, size.height - layout.size.height))
        minX = desired + w + gap
    }
}

/** Horizontal hairline grid lines with their mono values on the left. */
internal fun DrawScope.drawValueGrid(
    ticks: List<Pair<Float, TextLayoutResult>>,
    left: Float,
    hairline: Color,
) {
    val labelGap = 8.dp.toPx()
    val stroke = 1.dp.toPx()
    ticks.forEach { (y, layout) ->
        drawLine(hairline, Offset(left, y), Offset(size.width, y), strokeWidth = stroke)
        drawText(layout, topLeft = Offset(left - labelGap - layout.size.width, y - layout.size.height / 2f))
    }
}

/**
 * A small series chart: one value per day as ink bars or an ink line with dots, hairline
 * grid lines with mono tick labels on the left, mono date [labels] underneath. Dragging
 * across shows the value under the finger. [contentDescription] says in words what the
 * chart shows.
 */
@Composable
fun LedgerSeriesChart(
    values: List<Float>,
    labels: List<String>,
    contentDescription: String,
    modifier: Modifier = Modifier,
    style: LedgerChartStyle = LedgerChartStyle.Bars,
    color: Color = Ledger.colors.ink,
    yMin: Float? = null,
    yMax: Float? = null,
    unit: String = "",
    decimals: Int = 0,
) {
    if (values.isEmpty()) return
    val density = LocalDensity.current
    val measurer = rememberTextMeasurer()
    val labelStyle = Ledger.type.meta.copy(color = Ledger.colors.secondary)
    val hairline = Ledger.colors.hairline
    val ground = Ledger.colors.ground
    val ticks =
        remember(values, yMin, yMax) {
            ledgerAxisTicks(yMin ?: values.min(), yMax ?: values.max())
        }
    val tickDecimals = ledgerTickDecimals(ticks)
    val axisMin = ticks.first()
    val axisMax = ticks.last()
    val geometry =
        remember(ticks, labelStyle, density) {
            ChartGeometry.of(measurer, ticks.map { formatLocalizedNumber(it.toDouble(), tickDecimals) }, labelStyle, density.density)
        }

    var containerSize by remember { mutableStateOf(IntSize.Zero) }
    var selected by remember { mutableStateOf<Int?>(null) }
    val reveal = rememberRevealFraction(500)

    fun slot(width: Float) = (width - geometry.left) / values.size

    fun xOf(
        index: Int,
        width: Float,
    ) = geometry.left + slot(width) * (index + 0.5f)

    fun yOf(
        value: Float,
        height: Float,
    ) = geometry.top + (1f - (value - axisMin) / (axisMax - axisMin)) * (height - geometry.top - geometry.bottom)

    Box(
        modifier =
            modifier
                .onSizeChanged { containerSize = it }
                .semantics { this.contentDescription = contentDescription },
    ) {
        Canvas(
            modifier =
                Modifier
                    .matchParentSize()
                    .pointerInput(values) {
                        fun pick(x: Float) = ((x - geometry.left) / slot(size.width.toFloat())).toInt().coerceIn(0, values.lastIndex)
                        detectHorizontalDragGestures(
                            onDragStart = { selected = pick(it.x) },
                            onHorizontalDrag = { change, _ ->
                                change.consume()
                                selected = pick(change.position.x)
                            },
                            onDragEnd = { selected = null },
                            onDragCancel = { selected = null },
                        )
                    },
        ) {
            drawValueGrid(
                ticks.mapIndexed { i, t -> yOf(t, size.height) to geometry.tickLayouts[i] },
                geometry.left,
                hairline,
            )
            val sel = selected
            if (sel != null) {
                val x = xOf(sel, size.width)
                drawLine(hairline, Offset(x, geometry.top), Offset(x, size.height - geometry.bottom), strokeWidth = 1.dp.toPx())
            }
            clipRect(right = geometry.left + (size.width - geometry.left) * reveal.value) {
                when (style) {
                    LedgerChartStyle.Bars -> {
                        val barWidth = (slot(size.width) * 0.45f).coerceIn(2.dp.toPx(), 10.dp.toPx())
                        val base = yOf(axisMin, size.height)
                        values.forEachIndexed { i, v ->
                            val top = yOf(v, size.height)
                            drawRoundRect(
                                color = if (sel == null || sel == i) color else color.copy(alpha = 0.3f),
                                topLeft = Offset(xOf(i, size.width) - barWidth / 2f, top),
                                size = Size(barWidth, (base - top).coerceAtLeast(1.dp.toPx())),
                                cornerRadius = CornerRadius(2.dp.toPx()),
                            )
                        }
                    }

                    LedgerChartStyle.Line -> {
                        if (values.size >= 2) {
                            val path = Path()
                            values.forEachIndexed { i, v ->
                                val p = Offset(xOf(i, size.width), yOf(v, size.height))
                                if (i == 0) path.moveTo(p.x, p.y) else path.lineTo(p.x, p.y)
                            }
                            drawPath(path, color, style = Stroke(width = 2.dp.toPx(), cap = StrokeCap.Round))
                        }
                        values.forEachIndexed { i, v ->
                            val p = Offset(xOf(i, size.width), yOf(v, size.height))
                            if (sel == i) {
                                drawCircle(color, radius = 5.dp.toPx(), center = p)
                                drawCircle(ground, radius = 2.5.dp.toPx(), center = p)
                            } else {
                                drawCircle(color, radius = 2.5.dp.toPx(), center = p)
                            }
                        }
                    }
                }
            }
            drawAxisLabels(
                ledgerLabelIndices(values.size).map { i -> xOf(i, size.width) to measurer.measure(labels.getOrElse(i) { "" }, labelStyle) },
                geometry.left,
                size.width,
            )
        }

        val sel = selected
        val anchor =
            sel?.let {
                Offset(xOf(it, containerSize.width.toFloat()), yOf(values[it], containerSize.height.toFloat()))
            }
        ChartTooltip(visible = sel != null, touchOffset = anchor ?: Offset.Zero, containerSize = containerSize) {
            if (sel != null) {
                ChartTooltipText(
                    caption = labels.getOrElse(sel) { "" },
                    value = formatLocalizedNumber(values[sel].toDouble(), decimals) + if (unit.isNotEmpty()) " $unit" else "",
                )
            }
        }
    }
}

/** The two lines inside a [ChartTooltip]: a mono caption (the day) and the mono value. */
@Composable
fun ChartTooltipText(
    caption: String,
    value: String,
    extra: String? = null,
) {
    val onTooltip = Ledger.colors.ground
    Column {
        if (caption.isNotEmpty()) Text(caption, style = Ledger.type.meta, color = onTooltip.copy(alpha = 0.7f))
        Text(value, style = Ledger.type.rowTotal, color = onTooltip)
        if (extra != null) Text(extra, style = Ledger.type.meta, color = onTooltip.copy(alpha = 0.7f))
    }
}

/** Paddings around the plot that the tick and date labels need, in pixels. */
internal class ChartGeometry(
    val left: Float,
    val top: Float,
    val bottom: Float,
    val tickLayouts: List<TextLayoutResult>,
) {
    companion object {
        fun of(
            measurer: TextMeasurer,
            tickTexts: List<String>,
            style: TextStyle,
            density: Float,
        ): ChartGeometry {
            val layouts = tickTexts.map { measurer.measure(it, style) }
            val labelHeight = measurer.measure("0", style).size.height
            return ChartGeometry(
                left = (layouts.maxOfOrNull { it.size.width } ?: 0) + 8f * density,
                top = labelHeight / 2f,
                bottom = labelHeight + 6f * density,
                tickLayouts = layouts,
            )
        }
    }
}
