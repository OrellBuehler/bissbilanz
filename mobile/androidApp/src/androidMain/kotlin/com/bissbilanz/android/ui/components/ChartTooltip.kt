package com.bissbilanz.android.ui.components

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.ProvideTextStyle
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger

/**
 * The value under the finger on a chart: a solid ink label (radius 10, no shadow) beside the
 * touch point, flipped to stay inside the chart. Its text defaults to mono 12 in the on-ink
 * colour.
 */
@Composable
fun BoxScope.ChartTooltip(
    visible: Boolean,
    touchOffset: Offset,
    containerSize: IntSize,
    content: @Composable () -> Unit,
) {
    val density = LocalDensity.current
    val margin = with(density) { 12.dp.toPx() }
    var tooltipSize by remember { mutableStateOf(IntSize.Zero) }

    val x =
        if (touchOffset.x + margin + tooltipSize.width > containerSize.width) {
            (touchOffset.x - margin - tooltipSize.width).toInt()
        } else {
            (touchOffset.x + margin).toInt()
        }
    val y =
        if (touchOffset.y - tooltipSize.height - margin < 0) {
            (touchOffset.y + margin).toInt()
        } else {
            (touchOffset.y - tooltipSize.height - margin).toInt()
        }

    AnimatedVisibility(
        visible = visible,
        enter = fadeIn(animationSpec = tween(100)),
        exit = fadeOut(animationSpec = tween(100)),
        modifier = Modifier.offset { IntOffset(x, y) },
    ) {
        Surface(
            shape = RoundedCornerShape(Dimens.ControlRadius),
            color = Ledger.colors.ink,
            contentColor = Ledger.colors.onInk,
            tonalElevation = 0.dp,
            shadowElevation = 0.dp,
            modifier = Modifier.onSizeChanged { tooltipSize = it },
        ) {
            Box(modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)) {
                CompositionLocalProvider(LocalContentColor provides Ledger.colors.onInk) {
                    ProvideTextStyle(Ledger.type.meta) { content() }
                }
            }
        }
    }
}
