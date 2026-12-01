package com.bissbilanz.android.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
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
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.ledgerTone
import kotlin.math.PI
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

data class RadarAxis(
    val label: String,
    val value: Float,
    val color: Color,
)

/**
 * The macro balance radar in ink: hairline rings at 25/50/75%, the goal ring at 100% in the
 * secondary tone, the average as a 1.5dp ink outline with a dot in each macro's colour, and
 * each axis labelled with its name and its mono share of the goal. Tapping an axis shows its
 * value in a tooltip.
 */
@Composable
fun MacroRadarChart(
    axes: List<RadarAxis>,
    modifier: Modifier = Modifier,
) {
    if (axes.isEmpty()) return

    val revealFraction = rememberRevealFraction(600)

    val hairline = Ledger.colors.hairline
    val secondary = Ledger.colors.secondary
    val ink = Ledger.colors.ink
    val ground = Ledger.colors.ground
    val labelStyle = Ledger.type.labelMedium.copy(color = ink)
    val valueStyle = Ledger.type.meta.copy(color = secondary)
    val measurer = rememberTextMeasurer()
    val description =
        axes
            .map { stringResource(R.string.insights_radar_axis_description, it.label, (it.value * 100).roundToInt()) }
            .joinToString(", ")
    var containerSize by remember { mutableStateOf(IntSize.Zero) }
    var selectedIndex by remember { mutableStateOf<Int?>(null) }
    var selectedOffset by remember { mutableStateOf(Offset.Zero) }
    val dotColors = axes.map { it.color.ledgerTone() }

    Box(
        modifier =
            modifier
                .fillMaxWidth()
                .height(240.dp)
                .onSizeChanged { containerSize = it }
                .semantics { contentDescription = description },
    ) {
        Canvas(
            modifier =
                Modifier
                    .matchParentSize()
                    .pointerInput(axes) {
                        detectTapGestures { tapOffset ->
                            val cx = size.width / 2f
                            val cy = size.height / 2f
                            val radius = min(size.width, size.height) / 2f * 0.66f
                            val n = axes.size
                            val angleStep = 2 * PI / n
                            val startAngle = -PI / 2

                            val dx = tapOffset.x - cx
                            val dy = tapOffset.y - cy
                            val dist = sqrt(dx * dx + dy * dy)

                            if (dist > radius * 1.8f) {
                                selectedIndex = null
                                return@detectTapGestures
                            }

                            var tapAngle = atan2(dy.toDouble(), dx.toDouble())
                            if (tapAngle < startAngle) tapAngle += 2 * PI

                            var closest = 0
                            var minAngleDist = Double.MAX_VALUE
                            for (i in 0 until n) {
                                var axisAngle = startAngle + i * angleStep
                                if (axisAngle < startAngle) axisAngle += 2 * PI
                                val angleDiff = kotlin.math.abs(tapAngle - axisAngle)
                                val d = angleDiff.coerceAtMost(2 * PI - angleDiff)
                                if (d < minAngleDist) {
                                    minAngleDist = d
                                    closest = i
                                }
                            }

                            if (selectedIndex == closest) {
                                selectedIndex = null
                            } else {
                                selectedIndex = closest
                                val angle = startAngle + closest * angleStep
                                val r = radius * axes[closest].value.coerceAtMost(1.5f)
                                selectedOffset = Offset(cx + (r * cos(angle)).toFloat(), cy + (r * sin(angle)).toFloat())
                            }
                        }
                    },
        ) {
            val cx = size.width / 2
            val cy = size.height / 2
            val radius = min(size.width, size.height) / 2 * 0.66f
            val n = axes.size
            val angleStep = 2 * PI / n
            val startAngle = -PI / 2
            val hairStroke = 1.dp.toPx()

            fun point(
                i: Int,
                r: Float,
            ): Offset {
                val angle = startAngle + i * angleStep
                return Offset(cx + r * cos(angle).toFloat(), cy + r * sin(angle).toFloat())
            }

            fun polygon(r: (Int) -> Float): Path =
                Path().apply {
                    for (i in 0 until n) {
                        val p = point(i, r(i))
                        if (i == 0) moveTo(p.x, p.y) else lineTo(p.x, p.y)
                    }
                    close()
                }

            for (ring in 1..3) {
                drawPath(polygon { radius * ring / 4f }, color = hairline, style = Stroke(width = hairStroke))
            }
            for (i in 0 until n) {
                drawLine(hairline, Offset(cx, cy), point(i, radius), hairStroke)
            }
            drawPath(polygon { radius }, color = secondary, style = Stroke(width = hairStroke))

            val reveal = revealFraction.value
            val valueRadius = { i: Int -> radius * axes[i].value.coerceIn(0f, 1.5f) * reveal }
            drawPath(polygon(valueRadius), color = ink, style = Stroke(width = 1.5.dp.toPx(), join = StrokeJoin.Round))
            for (i in 0 until n) {
                val p = point(i, valueRadius(i))
                if (selectedIndex == i) {
                    drawCircle(dotColors[i], radius = 6.dp.toPx(), center = p)
                    drawCircle(ground, radius = 2.5.dp.toPx(), center = p)
                } else {
                    drawCircle(dotColors[i], radius = 3.5.dp.toPx(), center = p)
                }
            }

            val gap = 2.dp.toPx()
            for (i in 0 until n) {
                val anchor = point(i, radius + 14.dp.toPx())
                val name = measurer.measure(axes[i].label, labelStyle)
                val share = measurer.measure("${(axes[i].value * 100).roundToInt()}%", valueStyle)
                val blockHeight = name.size.height + gap + share.size.height
                val angle = startAngle + i * angleStep
                val horizontal = cos(angle)
                val vertical = sin(angle)
                // Labels sit outside the ring: above the top axis, below the bottom one, beside the others.
                val top =
                    when {
                        vertical < -0.5 -> anchor.y - blockHeight
                        vertical > 0.5 -> anchor.y
                        else -> anchor.y - blockHeight / 2
                    }

                fun left(width: Int): Float =
                    when {
                        horizontal > 0.5 -> anchor.x
                        horizontal < -0.5 -> anchor.x - width
                        else -> anchor.x - width / 2f
                    }.coerceIn(0f, (size.width - width).coerceAtLeast(0f))
                drawText(name, topLeft = Offset(left(name.size.width), top))
                drawText(share, topLeft = Offset(left(share.size.width), top + name.size.height + gap))
            }
        }

        val selIdx = selectedIndex
        ChartTooltip(
            visible = selIdx != null,
            touchOffset = selectedOffset,
            containerSize = containerSize,
        ) {
            if (selIdx != null && selIdx in axes.indices) {
                val axis = axes[selIdx]
                Column {
                    Text(axis.label, style = Ledger.type.labelStrong)
                    Text(stringResource(R.string.chart_percent_of_goal, (axis.value * 100).roundToInt()))
                }
            }
        }
    }
}
