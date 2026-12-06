package com.bissbilanz.android.ui.components

import androidx.activity.BackEventCompat
import androidx.activity.compose.PredictiveBackHandler
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.Motion
import com.bissbilanz.android.ui.theme.PredictiveBackEasing
import com.bissbilanz.android.ui.theme.predictiveBackSpec
import com.bissbilanz.android.ui.theme.rememberReduceMotion
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.roundToInt

/** A back swipe the app animates itself: its eased [progress] and the edge it started from. */
@Stable
class BackGesture {
    private var raw by mutableFloatStateOf(0f)
    private var animation: Job? = null

    val progress: Float get() = PredictiveBackEasing.transform(raw)

    var swipeEdge by mutableIntStateOf(BackEventCompat.EDGE_LEFT)
        private set

    /** From the first movement until the surface is back at rest. */
    var inProgress by mutableStateOf(false)
        private set

    internal val shiftSign: Float get() = if (swipeEdge == BackEventCompat.EDGE_RIGHT) -1f else 1f

    internal fun follow(event: BackEventCompat) {
        animation?.cancel()
        swipeEdge = event.swipeEdge
        raw = event.progress
        inProgress = true
    }

    /** Plays the rest of a released swipe; [reset] or a new swipe stops it. */
    internal suspend fun finish(scope: CoroutineScope) {
        animation?.cancel()
        scope.launch { animateTo(1f) }.also { animation = it }.join()
    }

    internal fun settleIn(scope: CoroutineScope) {
        animation?.cancel()
        animation =
            scope.launch {
                animateTo(0f)
                inProgress = false
            }
    }

    internal fun reset() {
        animation?.cancel()
        raw = 0f
        inProgress = false
    }

    private suspend fun animateTo(target: Float) {
        val millis = (abs(target - raw) * Motion.PREDICTIVE_BACK_MILLIS).roundToInt()
        animate(raw, target, animationSpec = tween(millis, easing = LinearEasing)) { value, _ -> raw = value }
    }
}

@Composable
fun rememberBackGesture(): BackGesture = remember { BackGesture() }

/**
 * Takes back while [enabled] and lets [gesture] follow the swipe. A cancelled swipe settles back;
 * a released one calls [onBack] at once, or with [finishBeforeBack] once the surface is gone (or
 * a new swipe or [BackGesturePane] stopped it), and then settles back for a surface that stays.
 * With animations removed nothing moves and a release only calls [onBack].
 *
 * [enabled] must only be true while there is something to go back to: an enabled handler takes the
 * system's back-to-home and cross-activity previews away.
 */
@Composable
fun BackGestureHandler(
    gesture: BackGesture,
    enabled: Boolean,
    finishBeforeBack: Boolean = false,
    onBack: () -> Unit,
) {
    val reduceMotion = rememberReduceMotion()
    val scope = rememberCoroutineScope()
    val currentOnBack by rememberUpdatedState(onBack)
    PredictiveBackHandler(enabled = enabled) { events ->
        var moved = false
        try {
            events.collect { event ->
                if (!reduceMotion) {
                    moved = true
                    gesture.follow(event)
                }
            }
        } catch (e: CancellationException) {
            gesture.settleIn(scope)
            throw e
        }
        if (moved && finishBeforeBack) {
            try {
                gesture.finish(scope)
            } finally {
                currentOnBack()
                gesture.settleIn(scope)
            }
        } else {
            currentOnBack()
            gesture.settleIn(scope)
        }
    }
}

/**
 * A dialog, or with [fullScreen] an overlay, following a back swipe: it shrinks toward 90 %, and
 * full screen it also moves to 8 dp from the edge the swipe heads for and rounds its corners.
 */
fun Modifier.backGestureSurface(
    gesture: BackGesture,
    fullScreen: Boolean = false,
): Modifier =
    graphicsLayer {
        val progress = gesture.progress
        val scale = 1f - SURFACE_SHRINK * progress
        scaleX = scale
        scaleY = scale
        if (fullScreen) {
            translationX = gesture.shiftSign * (size.width * SURFACE_SHRINK / 2f - SurfaceEdgeMargin.toPx()).coerceAtLeast(0f) * progress
            clip = progress > 0f
            shape = if (progress > 0f) RoundedCornerShape(Dimens.LargeRadius.toPx() * progress) else RectangleShape
        }
    }

/**
 * Part of a screen a back swipe leaves for [behind], which only exists during the swipe. They move
 * as screens do in the nav host ([predictiveBackExit], [predictiveBackEnter]). The pane always
 * comes in and goes at rest, whatever a swipe still running on [gesture] left behind.
 */
@Composable
fun BackGesturePane(
    gesture: BackGesture,
    behind: @Composable () -> Unit,
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit,
) {
    DisposableEffect(gesture) {
        gesture.reset()
        onDispose { gesture.reset() }
    }
    Box(modifier) {
        if (gesture.inProgress) {
            Box(
                Modifier.fillMaxSize().graphicsLayer {
                    translationX = -gesture.shiftSign * size.width * Motion.SCREEN_SHIFT_FRACTION * (1f - gesture.progress)
                },
            ) { behind() }
        }
        Box(
            Modifier
                .fillMaxSize()
                .graphicsLayer {
                    translationX = gesture.shiftSign * size.width * Motion.SCREEN_SHIFT_FRACTION * gesture.progress
                    alpha = 1f - gesture.progress
                }.background(Ledger.colors.ground),
        ) { content() }
    }
}

/** The screen a back swipe returns to: it comes in from a fifth of its width on the side the swipe leaves. */
fun predictiveBackEnter(
    swipeEdge: Int,
    reduceMotion: Boolean,
): EnterTransition =
    if (reduceMotion) {
        EnterTransition.None
    } else {
        slideInHorizontally(predictiveBackSpec()) { width -> -shift(swipeEdge, width) }
    }

/** The screen a back swipe leaves: it follows the swipe a fifth of its width and fades out. */
fun predictiveBackExit(
    swipeEdge: Int,
    reduceMotion: Boolean,
): ExitTransition =
    if (reduceMotion) {
        ExitTransition.None
    } else {
        slideOutHorizontally(predictiveBackSpec()) { width -> shift(swipeEdge, width) } + fadeOut(predictiveBackSpec())
    }

private fun shift(
    swipeEdge: Int,
    width: Int,
): Int {
    val sign = if (swipeEdge == BackEventCompat.EDGE_RIGHT) -1 else 1
    return sign * (width * Motion.SCREEN_SHIFT_FRACTION).roundToInt()
}

private const val SURFACE_SHRINK = 0.1f
private val SurfaceEdgeMargin = 8.dp
