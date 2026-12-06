package com.bissbilanz.android.ui.theme

import android.provider.Settings
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.Easing
import androidx.compose.animation.core.TweenSpec
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext

object Motion {
    const val DEFAULT_DAMPING = 0.85f
    const val DEFAULT_STIFFNESS = 400f
    const val GENTLE_DAMPING = 0.9f
    const val GENTLE_STIFFNESS = 200f
    const val SNAP_DAMPING = 1.0f
    const val SNAP_STIFFNESS = 800f

    // A back swipe seeks through this; a released or cancelled one plays the rest of it.
    const val PREDICTIVE_BACK_MILLIS = 300
    const val SCREEN_SHIFT_FRACTION = 0.2f
}

// Material's curve for a back swipe's progress.
val PredictiveBackEasing: Easing = CubicBezierEasing(0.1f, 0.1f, 0f, 1f)

fun <T> predictiveBackSpec(): TweenSpec<T> = tween(Motion.PREDICTIVE_BACK_MILLIS, easing = PredictiveBackEasing)

val GentleSpring = spring<Float>(dampingRatio = Motion.GENTLE_DAMPING, stiffness = Motion.GENTLE_STIFFNESS)

@Composable
fun rememberReduceMotion(): Boolean {
    val resolver = LocalContext.current.contentResolver
    return remember { Settings.Global.getFloat(resolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }
}
