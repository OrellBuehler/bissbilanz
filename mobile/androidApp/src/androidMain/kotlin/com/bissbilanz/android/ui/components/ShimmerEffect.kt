package com.bissbilanz.android.ui.components

import androidx.compose.animation.core.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import com.bissbilanz.android.ui.theme.Ledger

@Composable
fun Modifier.shimmer(): Modifier {
    val baseColor = Ledger.colors.hairline
    val highlightColor = Ledger.colors.ground

    val transition = rememberInfiniteTransition(label = "shimmer")
    val translateX by transition.animateFloat(
        initialValue = -300f,
        targetValue = 300f,
        animationSpec =
            infiniteRepeatable(
                animation = tween(1200, easing = EaseInOut),
                repeatMode = RepeatMode.Restart,
            ),
        label = "shimmerTranslate",
    )

    return this.drawBehind {
        drawRect(baseColor)
        drawRect(
            brush =
                Brush.linearGradient(
                    colors =
                        listOf(
                            Color.Transparent,
                            highlightColor.copy(alpha = 0.4f),
                            Color.Transparent,
                        ),
                    start = Offset(translateX, 0f),
                    end = Offset(translateX + size.width, size.height),
                ),
        )
    }
}
