package com.bissbilanz.android.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.formatDayMonth
import com.bissbilanz.android.util.formatIsoDate
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.model.WeightTrendEntry
import kotlinx.datetime.DateTimeUnit
import kotlinx.datetime.LocalDate
import kotlinx.datetime.plus
import org.koin.compose.koinInject
import kotlin.math.abs

internal data class ProjectionPoint(
    val dayIndex: Float,
    val weight: Float,
)

internal fun linearRegression(points: List<Pair<Float, Float>>): Pair<Float, Float>? {
    if (points.size < 3) return null
    val n = points.size
    val sumX = points.sumOf { it.first.toDouble() }.toFloat()
    val sumY = points.sumOf { it.second.toDouble() }.toFloat()
    val sumXY = points.sumOf { (it.first * it.second).toDouble() }.toFloat()
    val sumX2 = points.sumOf { (it.first * it.first).toDouble() }.toFloat()
    val denom = n * sumX2 - sumX * sumX
    return if (denom != 0f) {
        val slope = (n * sumXY - sumX * sumY) / denom
        val intercept = (sumY - slope * sumX) / n
        slope to intercept
    } else {
        0f to (sumY / n)
    }
}

/**
 * The weight trend in the Ledger chart language: the daily weights as small secondary dots
 * on a thin line, the moving average as the one strong ink line, the projection dashed,
 * hairline grid lines with mono kilograms on the left and mono days underneath. Dragging
 * across shows the day, the weight and its average.
 */
@Composable
fun WeightTrendChart(
    trendData: List<WeightTrendEntry>,
    projectionDays: Int,
    modifier: Modifier = Modifier,
) {
    if (trendData.isEmpty()) return

    val errorReporter: ErrorReporter = koinInject()
    val chartState =
        remember(trendData, projectionDays) {
            try {
                computeChartState(trendData, projectionDays)
            } catch (e: Exception) {
                errorReporter.captureException(e)
                null
            }
        }
    if (chartState == null) return

    val density = LocalDensity.current
    val measurer = rememberTextMeasurer()
    val labelStyle = Ledger.type.meta.copy(color = Ledger.colors.secondary)
    val ink = Ledger.colors.ink
    val secondary = Ledger.colors.secondary
    val hairline = Ledger.colors.hairline
    val ground = Ledger.colors.ground
    val ticks = remember(chartState) { ledgerAxisTicks(chartState.yMin, chartState.yMax, 4) }
    val tickDecimals = ledgerTickDecimals(ticks)
    val axisMin = ticks.first()
    val axisMax = ticks.last()
    val geometry =
        remember(ticks, labelStyle, density) {
            ChartGeometry.of(measurer, ticks.map { formatLocalizedNumber(it.toDouble(), tickDecimals) }, labelStyle, density.density)
        }
    val revealFraction = rememberRevealFraction(600)
    val weightFormat = stringResource(R.string.chart_weight_format)
    val weightAvgFormat = stringResource(R.string.chart_weight_avg_format)
    val description = stringResource(R.string.ledger_weight_chart_description)

    var containerSize by remember { mutableStateOf(IntSize.Zero) }
    var selected by remember { mutableStateOf<Int?>(null) }
    val rightPad = with(density) { 4.dp.toPx() }

    // A single day has no span to spread over; it sits in the middle.
    fun xOf(
        dayIndex: Float,
        width: Float,
    ): Float {
        val plot = width - geometry.left - rightPad
        return if (chartState.maxDayIndex <= 0f) {
            geometry.left + plot / 2
        } else {
            geometry.left + (dayIndex / chartState.maxDayIndex) * plot
        }
    }

    fun yOf(
        value: Float,
        height: Float,
    ) = geometry.top + (1f - (value - axisMin) / (axisMax - axisMin)) * (height - geometry.top - geometry.bottom)

    Box(
        modifier =
            modifier
                .onSizeChanged { containerSize = it }
                .semantics { contentDescription = description },
    ) {
        Canvas(
            modifier =
                Modifier
                    .matchParentSize()
                    .pointerInput(chartState) {
                        fun pick(x: Float): Int? {
                            val width = size.width.toFloat()
                            return chartState.actualPoints.indices.minByOrNull { abs(xOf(chartState.actualPoints[it].dayIndex, width) - x) }
                        }
                        // Horizontal only, so a vertical swipe over the chart still scrolls the page.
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

            val sel = selected?.let { chartState.actualPoints.getOrNull(it) }
            if (sel != null) {
                val x = xOf(sel.dayIndex, size.width)
                drawLine(hairline, Offset(x, geometry.top), Offset(x, size.height - geometry.bottom), strokeWidth = 1.dp.toPx())
            }

            clipRect(left = geometry.left, right = geometry.left + (size.width - geometry.left) * revealFraction.value) {
                fun path(points: List<ProjectionPoint>): Path =
                    Path().apply {
                        points.forEachIndexed { i, pt ->
                            val x = xOf(pt.dayIndex, size.width)
                            val y = yOf(pt.weight, size.height)
                            if (i == 0) moveTo(x, y) else lineTo(x, y)
                        }
                    }

                if (chartState.actualPoints.size >= 2) {
                    drawPath(path(chartState.actualPoints), secondary.copy(alpha = 0.45f), style = Stroke(width = 1.dp.toPx()))
                }
                val dot = if (chartState.actualPoints.size == 1) 3.5.dp.toPx() else 2.dp.toPx()
                chartState.actualPoints.forEach { pt ->
                    drawCircle(secondary, radius = dot, center = Offset(xOf(pt.dayIndex, size.width), yOf(pt.weight, size.height)))
                }
                if (chartState.movingAvgPoints.size >= 2) {
                    drawPath(path(chartState.movingAvgPoints), ink, style = Stroke(width = 2.dp.toPx(), cap = StrokeCap.Round))
                }
                if (chartState.projectionPoints.size >= 2) {
                    drawPath(
                        path(chartState.projectionPoints),
                        ink,
                        style =
                            Stroke(
                                width = 1.5.dp.toPx(),
                                cap = StrokeCap.Round,
                                pathEffect = PathEffect.dashPathEffect(floatArrayOf(5.dp.toPx(), 4.dp.toPx())),
                            ),
                    )
                }
                if (sel != null) {
                    val center = Offset(xOf(sel.dayIndex, size.width), yOf(sel.weight, size.height))
                    drawCircle(ink, radius = 5.dp.toPx(), center = center)
                    drawCircle(ground, radius = 2.5.dp.toPx(), center = center)
                }
            }

            drawAxisLabels(
                ledgerLabelIndices(chartState.dateLabels.size).map { i ->
                    val (dayIndex, label) = chartState.dateLabels[i]
                    xOf(dayIndex, size.width) to measurer.measure(label, labelStyle)
                },
                geometry.left,
                size.width,
            )
        }

        val index = selected
        val point = index?.let { chartState.actualPoints.getOrNull(it) }
        val anchor =
            point?.let {
                Offset(xOf(it.dayIndex, containerSize.width.toFloat()), yOf(it.weight, containerSize.height.toFloat()))
            }
        ChartTooltip(visible = point != null, touchOffset = anchor ?: Offset.Zero, containerSize = containerSize) {
            if (point != null && index != null) {
                val entry = trendData.getOrNull(index)
                val average = chartState.movingAvgPoints.find { it.dayIndex == point.dayIndex }?.weight
                ChartTooltipText(
                    caption = entry?.entryDate?.let { formatIsoDate(it) }.orEmpty(),
                    value = weightFormat.format(point.weight),
                    extra = average?.let { weightAvgFormat.format(it) },
                )
            }
        }
    }
}

private data class ChartState(
    val actualPoints: List<ProjectionPoint>,
    val movingAvgPoints: List<ProjectionPoint>,
    val projectionPoints: List<ProjectionPoint>,
    val dateLabels: List<Pair<Float, String>>,
    val yMin: Float,
    val yMax: Float,
    val maxDayIndex: Float,
)

private fun computeChartState(
    trendData: List<WeightTrendEntry>,
    projectionDays: Int,
): ChartState {
    val firstDate = LocalDate.parse(trendData.first().entryDate.take(10))

    val actualPoints =
        trendData.map { entry ->
            val date = LocalDate.parse(entry.entryDate.take(10))
            val dayIndex = (date.toEpochDays() - firstDate.toEpochDays()).toFloat()
            ProjectionPoint(dayIndex, entry.weightKg.toFloat())
        }

    val movingAvgPoints =
        trendData.map { entry ->
            val date = LocalDate.parse(entry.entryDate.take(10))
            val dayIndex = (date.toEpochDays() - firstDate.toEpochDays()).toFloat()
            ProjectionPoint(dayIndex, entry.movingAvg.toFloat())
        }

    val projectionPoints = mutableListOf<ProjectionPoint>()
    if (projectionDays > 0 && trendData.size >= 3) {
        val regressionPoints = actualPoints.map { it.dayIndex to it.weight }
        val (slope, intercept) = linearRegression(regressionPoints) ?: (0f to actualPoints.last().weight)

        val lastDayIndex = actualPoints.last().dayIndex
        projectionPoints.add(ProjectionPoint(lastDayIndex, slope * lastDayIndex + intercept))
        for (d in 1..projectionDays) {
            val idx = lastDayIndex + d
            projectionPoints.add(ProjectionPoint(idx, slope * idx + intercept))
        }
    }

    val lastDayIndex = actualPoints.lastOrNull()?.dayIndex ?: 0f
    val maxDayIndex = lastDayIndex + projectionDays.coerceAtLeast(0)

    val dateLabels = mutableListOf<Pair<Float, String>>()
    for (entry in trendData) {
        val date = LocalDate.parse(entry.entryDate.take(10))
        val dayIndex = (date.toEpochDays() - firstDate.toEpochDays()).toFloat()
        dateLabels.add(dayIndex to formatDayMonth(date))
    }
    if (projectionDays > 0 && trendData.isNotEmpty()) {
        val lastDate = LocalDate.parse(trendData.last().entryDate.take(10))
        for (d in 1..projectionDays) {
            val futureDate = lastDate.plus(d, DateTimeUnit.DAY)
            dateLabels.add((lastDayIndex + d) to formatDayMonth(futureDate))
        }
    }

    val allValues = mutableListOf<Float>()
    actualPoints.forEach { allValues.add(it.weight) }
    movingAvgPoints.forEach { allValues.add(it.weight) }
    projectionPoints.forEach { allValues.add(it.weight) }
    val rawMin = allValues.minOrNull() ?: 0f
    val rawMax = allValues.maxOrNull() ?: 100f
    val padding = ((rawMax - rawMin) * 0.15f).coerceAtLeast(0.5f)
    val yMin = rawMin - padding
    val yMax = rawMax + padding

    return ChartState(
        actualPoints = actualPoints,
        movingAvgPoints = movingAvgPoints,
        projectionPoints = projectionPoints,
        dateLabels = dateLabels,
        yMin = yMin,
        yMax = yMax,
        maxDayIndex = maxDayIndex,
    )
}
