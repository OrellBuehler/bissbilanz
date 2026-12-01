package com.bissbilanz.android.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.ledgerTone
import com.bissbilanz.android.util.formatLocalizedNumber

/**
 * A small line chart drawn the Ledger way: a 1.5dp line in [color] (a macro or the accent;
 * ink when a series has no colour of its own), a hairline baseline, a dot on the newest
 * value, no fill. Dragging sideways shows the value under the finger in an ink tooltip.
 *
 * [showRange] adds hairlines at the highest and lowest value with their mono labels on the
 * right. [contentDescription] says in words what the chart shows.
 */
@Composable
fun SimpleLineChart(
    data: List<Float>,
    color: Color,
    modifier: Modifier = Modifier,
    unit: String = "",
    // Tooltip decimals: whole for kcal and grams, one for hours ("7.4 h").
    decimals: Int = 0,
    showRange: Boolean = false,
    contentDescription: String? = null,
) {
    if (data.isEmpty()) return
    val maxVal = data.max()
    val minVal = data.min()
    val line = color.ledgerTone()
    val hairline = Ledger.colors.hairline
    val secondary = Ledger.colors.secondary
    val ground = Ledger.colors.ground
    val labelStyle = Ledger.type.meta.copy(color = secondary)
    val measurer = rememberTextMeasurer()
    val suffix = if (unit.isNotEmpty()) " $unit" else ""

    val revealFraction = rememberRevealFraction(500)

    var containerSize by remember { mutableStateOf(IntSize.Zero) }
    var selectedIndex by remember { mutableStateOf<Int?>(null) }
    var touchOffset by remember { mutableStateOf<Offset?>(null) }

    Box(
        modifier =
            modifier
                .onSizeChanged { containerSize = it }
                .then(if (contentDescription != null) Modifier.semantics { this.contentDescription = contentDescription } else Modifier),
    ) {
        Canvas(
            modifier =
                Modifier
                    .matchParentSize()
                    .pointerInput(data) {
                        fun indexAt(x: Float): Int {
                            val stepX = size.width.toFloat() / (data.size - 1).coerceAtLeast(1)
                            return (x / stepX).toInt().coerceIn(0, data.lastIndex)
                        }
                        // Horizontal only, so a vertical swipe over the chart still scrolls the page.
                        detectHorizontalDragGestures(
                            onDragStart = { offset ->
                                selectedIndex = indexAt(offset.x)
                                touchOffset = offset
                            },
                            onHorizontalDrag = { change, _ ->
                                change.consume()
                                selectedIndex = indexAt(change.position.x)
                                touchOffset = change.position
                            },
                            onDragEnd = {
                                selectedIndex = null
                                touchOffset = null
                            },
                            onDragCancel = {
                                selectedIndex = null
                                touchOffset = null
                            },
                        )
                    },
        ) {
            val stroke = 1.5.dp.toPx()
            val inset = 6.dp.toPx()
            val range = (maxVal - minVal).takeIf { it > 0f }
            val maxLabel = if (showRange) measurer.measure(formatLocalizedNumber(maxVal.toDouble(), decimals), labelStyle) else null
            val minLabel = if (showRange) measurer.measure(formatLocalizedNumber(minVal.toDouble(), decimals), labelStyle) else null
            val gutter =
                if (maxLabel != null && minLabel != null) {
                    maxOf(maxLabel.size.width, minLabel.size.width) + 8.dp.toPx()
                } else {
                    0f
                }
            val plotWidth = (size.width - gutter).coerceAtLeast(1f)
            val top = inset
            val bottom = size.height - inset
            val stepX = plotWidth / (data.size - 1).coerceAtLeast(1)

            fun yOf(value: Float): Float = if (range == null) (top + bottom) / 2 else bottom - ((value - minVal) / range) * (bottom - top)

            val hairStroke = 1.dp.toPx()
            if (maxLabel != null && minLabel != null) {
                val yMax = yOf(maxVal)
                val yMin = yOf(minVal)
                drawLine(hairline, Offset(0f, yMax), Offset(plotWidth, yMax), hairStroke)
                drawLine(hairline, Offset(0f, yMin), Offset(plotWidth, yMin), hairStroke)
                drawText(
                    maxLabel,
                    topLeft = Offset(size.width - maxLabel.size.width, (yMax - maxLabel.size.height / 2).coerceAtLeast(0f)),
                )
                if (range != null) {
                    drawText(
                        minLabel,
                        topLeft =
                            Offset(
                                size.width - minLabel.size.width,
                                (yMin - minLabel.size.height / 2).coerceAtMost(size.height - minLabel.size.height),
                            ),
                    )
                }
            } else {
                drawLine(hairline, Offset(0f, size.height - hairStroke / 2), Offset(size.width, size.height - hairStroke / 2), hairStroke)
            }

            clipRect(right = plotWidth * revealFraction.value + stroke) {
                val path = Path()
                data.forEachIndexed { i, value ->
                    val x = i * stepX
                    val y = yOf(value)
                    if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
                }
                drawPath(path, color = line, style = Stroke(width = stroke, cap = StrokeCap.Round, join = StrokeJoin.Round))
                drawCircle(line, radius = 2.5.dp.toPx(), center = Offset(data.lastIndex * stepX, yOf(data.last())))
            }

            selectedIndex?.takeIf { it in data.indices }?.let { i ->
                val x = i * stepX
                val y = yOf(data[i])
                drawLine(secondary, Offset(x, 0f), Offset(x, size.height), hairStroke)
                drawCircle(ground, radius = 4.dp.toPx(), center = Offset(x, y))
                drawCircle(line, radius = 4.dp.toPx(), center = Offset(x, y), style = Stroke(stroke))
            }
        }

        val selIdx = selectedIndex
        val tOff = touchOffset
        ChartTooltip(
            visible = selIdx != null && tOff != null,
            touchOffset = tOff ?: Offset.Zero,
            containerSize = containerSize,
        ) {
            if (selIdx != null && selIdx in data.indices) {
                Text(
                    formatLocalizedNumber(data[selIdx].toDouble(), decimals) + suffix,
                    style = Ledger.type.meta,
                    color = Ledger.colors.onInk,
                )
            }
        }
    }
}
