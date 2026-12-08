package com.bissbilanz.android.ui.components

import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.rememberReduceMotion

/**
 * A big mono number in [color] with its [unit] at 17/500 on the same baseline: "199 kcal left",
 * "146 kcal", "3.1:1". [style] is [com.bissbilanz.android.ui.theme.LedgerTypography.hero] on
 * Today, `display` on a detail screen, `figure` in a section.
 */
@Composable
fun HeroFigure(
    value: String,
    unit: String?,
    modifier: Modifier = Modifier,
    style: TextStyle = Ledger.type.hero,
    color: Color = Ledger.colors.accent,
    unitStyle: TextStyle = Ledger.type.heroUnit,
    unitColor: Color = Ledger.colors.ink,
) {
    Row(
        modifier = modifier,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(
            value,
            style = style,
            color = color,
            maxLines = 1,
            modifier = Modifier.alignByBaseline(),
            autoSize = TextAutoSize.StepBased(minFontSize = 24.sp, maxFontSize = style.fontSize),
        )
        if (unit != null) {
            Text(unit, style = unitStyle, color = unitColor, maxLines = 2, modifier = Modifier.weight(1f, fill = false).alignByBaseline())
        }
    }
}

/**
 * Today's headline: the [HeroFigure], a 6dp progress bar (hairline track, accent fill) and a
 * 13sp caption line with [leftCaption] and [rightCaption] ("2001 eaten" / "2200 goal"),
 * their numbers in mono.
 */
@Composable
fun HeroNumberBlock(
    value: String,
    unit: String,
    progress: Float,
    leftCaption: String,
    rightCaption: String,
    modifier: Modifier = Modifier,
    valueColor: Color = Ledger.colors.accent,
    barColor: Color = Ledger.colors.accent,
    progressLabel: String? = null,
    progressText: String? = null,
) {
    Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        HeroFigure(value = value, unit = unit, color = valueColor, modifier = Modifier.semantics(mergeDescendants = true) {})
        LedgerBar(
            progress = progress,
            color = barColor,
            height = Dimens.HeroBarHeight,
            modifier =
                Modifier.semantics {
                    progressBarRangeInfo = ProgressBarRangeInfo(progress.coerceIn(0f, 1f), 0f..1f)
                    progressLabel?.let { contentDescription = it }
                    progressText?.let { stateDescription = it }
                },
        )
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text(
                buildAnnotatedString { appendWithMonoNumbers(leftCaption) },
                style = Ledger.type.label,
                color = Ledger.colors.secondary,
                maxLines = 1,
            )
            Text(
                buildAnnotatedString { appendWithMonoNumbers(rightCaption) },
                style = Ledger.type.label,
                color = Ledger.colors.secondary,
                maxLines = 1,
            )
        }
    }
}

/**
 * A thin progress bar: hairline track, [color] fill, fully rounded ends. 4dp under macro
 * columns, 6dp under the hero number.
 */
@Composable
fun LedgerBar(
    progress: Float,
    color: Color,
    modifier: Modifier = Modifier,
    height: Dp = Dimens.MacroBarHeight,
    trackColor: Color = Ledger.colors.hairline,
) {
    val reduceMotion = rememberReduceMotion()
    val value by animateFloatAsState(
        targetValue = progress.coerceIn(0f, 1f),
        animationSpec = if (reduceMotion) snap() else spring(Spring.DampingRatioNoBouncy, Spring.StiffnessMediumLow),
        label = "ledgerBar",
    )
    val shape = RoundedCornerShape(height / 2)
    Box(
        modifier =
            modifier
                .fillMaxWidth()
                .height(height)
                .clip(shape)
                .background(trackColor),
    ) {
        Box(
            Modifier
                .fillMaxWidth(value)
                .fillMaxHeight()
                .clip(shape)
                .background(color),
        )
    }
}

@Immutable
data class MacroColumn(
    val label: String,
    val value: String,
    /** The secondary part after the value: "/150", " g". */
    val suffix: String,
    val color: Color,
    /** Fill of the bar under the value; null draws no bar (Food detail). */
    val progress: Float? = null,
)

/**
 * Four equal columns: a 12sp secondary label, a mono 20 value with a 12sp secondary suffix,
 * and (when the column has a progress) a 4dp bar in the macro colour on a hairline track.
 */
@Composable
fun MacroColumns(
    columns: List<MacroColumn>,
    modifier: Modifier = Modifier,
) {
    val secondary = Ledger.colors.secondary
    val suffixStyle = Ledger.type.valueSuffix
    Row(modifier = modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        columns.forEach { column ->
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(if (column.progress != null) 6.dp else 2.dp),
            ) {
                Text(
                    column.label,
                    style = Ledger.type.caption,
                    color = secondary,
                    maxLines = 1,
                    autoSize = TextAutoSize.StepBased(minFontSize = 9.sp, maxFontSize = Ledger.type.caption.fontSize),
                )
                Text(
                    buildAnnotatedString {
                        append(column.value)
                        withStyle(
                            SpanStyle(
                                fontSize = suffixStyle.fontSize,
                                color = secondary,
                                letterSpacing = suffixStyle.letterSpacing,
                            ),
                        ) { append(column.suffix) }
                    },
                    style = Ledger.type.value,
                    color = Ledger.colors.ink,
                    maxLines = 1,
                    autoSize = TextAutoSize.StepBased(minFontSize = 12.sp, maxFontSize = Ledger.type.value.fontSize),
                )
                column.progress?.let { LedgerBar(progress = it, color = column.color) }
            }
        }
    }
}

@Immutable
data class SplitSegment(
    val share: Float,
    val color: Color,
)

/**
 * A 10dp bar split into segments by share (of calories, of entries), 3dp apart, radius 2.
 * [contentDescription] says in words what the bar shows.
 */
@Composable
fun MacroSplitBar(
    segments: List<SplitSegment>,
    contentDescription: String,
    modifier: Modifier = Modifier,
) {
    val visible = segments.filter { it.share > 0f }
    val shape = RoundedCornerShape(Dimens.BarRadius)
    Row(
        modifier =
            modifier
                .fillMaxWidth()
                .height(Dimens.SplitBarHeight)
                .semantics { this.contentDescription = contentDescription },
        horizontalArrangement = Arrangement.spacedBy(Dimens.SplitBarGap),
    ) {
        if (visible.isEmpty()) {
            Box(
                Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .clip(shape)
                    .background(Ledger.colors.hairline),
            )
        } else {
            visible.forEach { segment ->
                Box(
                    Modifier
                        .weight(segment.share)
                        .fillMaxHeight()
                        .clip(shape)
                        .background(segment.color),
                )
            }
        }
    }
}

@Immutable
data class ScaleTick(
    /** Position on the scale, 0 to 1. */
    val at: Float,
    val label: String,
)

/**
 * A score drawn on a scale: a 10dp hairline track, an optional tinted "good" band from
 * [bandStart] to [bandEnd], a 3dp ink marker at [marker] that overshoots the track by 4dp,
 * and mono tick labels below. Positions are fractions of the width.
 */
@Composable
fun ScaleBar(
    marker: Float,
    contentDescription: String,
    modifier: Modifier = Modifier,
    bandStart: Float? = null,
    bandEnd: Float? = null,
    ticks: List<ScaleTick> = emptyList(),
    bandColor: Color = Ledger.colors.positiveBand,
) {
    val track = Ledger.colors.hairline
    val ink = Ledger.colors.ink
    Column(modifier = modifier.fillMaxWidth().semantics(mergeDescendants = true) { this.contentDescription = contentDescription }) {
        Canvas(modifier = Modifier.fillMaxWidth().height(18.dp)) {
            val trackHeight = 10.dp.toPx()
            val top = (size.height - trackHeight) / 2
            val radius = CornerRadius(Dimens.BarRadius.toPx())
            drawRoundRect(track, topLeft = Offset(0f, top), size = Size(size.width, trackHeight), cornerRadius = radius)
            if (bandStart != null && bandEnd != null && bandEnd > bandStart) {
                val start = bandStart.coerceIn(0f, 1f) * size.width
                val end = bandEnd.coerceIn(0f, 1f) * size.width
                drawRoundRect(bandColor, topLeft = Offset(start, top), size = Size(end - start, trackHeight), cornerRadius = radius)
            }
            val markerWidth = 3.dp.toPx()
            val x = (marker.coerceIn(0f, 1f) * size.width - markerWidth / 2).coerceIn(0f, size.width - markerWidth)
            drawRect(ink, topLeft = Offset(x, 0f), size = Size(markerWidth, size.height))
        }
        if (ticks.isNotEmpty()) {
            Spacer(Modifier.height(6.dp))
            ScaleTicks(ticks)
        }
    }
}

/**
 * Tick labels under a [ScaleBar]: the first is left-aligned, the last right-aligned, the ones
 * in between centred on their position, each pushed right of its predecessor if they would touch.
 */
@Composable
private fun ScaleTicks(ticks: List<ScaleTick>) {
    Layout(
        content = {
            ticks.forEach { Text(it.label, style = Ledger.type.meta, color = Ledger.colors.secondary, maxLines = 1) }
        },
        modifier = Modifier.fillMaxWidth(),
    ) { measurables, constraints ->
        val placeables = measurables.map { it.measure(constraints.copy(minWidth = 0)) }
        val width = constraints.maxWidth
        val gap = 8.dp.roundToPx()
        val height = placeables.maxOfOrNull { it.height } ?: 0
        layout(width, height) {
            var minX = 0
            placeables.forEachIndexed { index, placeable ->
                val at = (ticks[index].at.coerceIn(0f, 1f) * width).toInt()
                val desired =
                    when (index) {
                        0 -> 0
                        placeables.lastIndex -> width - placeable.width
                        else -> at - placeable.width / 2
                    }
                val x = desired.coerceAtLeast(minX).coerceAtMost((width - placeable.width).coerceAtLeast(0))
                placeable.place(x, 0)
                minX = x + placeable.width + gap
            }
        }
    }
}

/** A share legend under a split bar: label in secondary, mono percentage in ink. */
@Composable
fun ShareCaption(
    label: String,
    share: String,
    modifier: Modifier = Modifier,
) {
    val ink = Ledger.colors.ink
    val mono = Ledger.type.meta
    Text(
        buildAnnotatedString {
            append(label)
            append(" ")
            withStyle(SpanStyle(fontFamily = mono.fontFamily, color = ink)) { append(share) }
        },
        modifier = modifier,
        style = Ledger.type.label,
        color = Ledger.colors.secondary,
        maxLines = 1,
    )
}
