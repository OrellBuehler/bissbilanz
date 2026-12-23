package com.bissbilanz.android.screenshots

import android.graphics.Bitmap
import android.os.Looper
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.ComposeContentTestRule
import com.bissbilanz.android.R
import com.github.takahirom.roborazzi.ExperimentalRoborazziApi
import com.github.takahirom.roborazzi.captureScreenRoboImage
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import java.time.Duration

/** One phone for every golden: about 411dp wide, the width the German layouts are checked at. */
const val PHONE = "w412dp-h892dp-hdpi"

/**
 * The same phone stretched so a scrolling screen shows everything below the fold too; [assertWhole]
 * fails once a screen outgrows it.
 */
const val TALL = "w412dp-h3600dp-hdpi"

/** For Settings, which lists every nutrient. */
const val TALLEST = "w412dp-h7000dp-hdpi"

private const val SETTLE_TIMEOUT_MS = 30_000L
private const val POLL_MS = 100L
private const val STABLE_POLLS = 3
private val objectId = Regex("@[0-9a-f]+")

/**
 * Waits until every one of [texts] is on screen, no search is still waiting for Open Food Facts,
 * the semantics tree has stopped changing and two captures in a row are the same pixels (charts
 * and bars draw on a canvas without semantics).
 * The app loads its data on background threads that Compose's idling does not see, and debounces
 * on the main looper, whose clock Robolectric only moves when asked: each poll moves it on with
 * real time.
 */
fun ComposeContentTestRule.settle(vararg texts: String) {
    val searchingOff = RuntimeEnvironment.getApplication().getString(R.string.food_search_off_searching)
    var last = ""
    var changed = emptyList<String>()
    var missing = texts.toList()
    var stable = 0
    var previousFrame = emptyList<Bitmap>()
    val deadline = System.currentTimeMillis() + SETTLE_TIMEOUT_MS
    while (true) {
        check(System.currentTimeMillis() < deadline) {
            if (missing.isEmpty()) "The screen kept changing for ${SETTLE_TIMEOUT_MS}ms, last: $changed" else "$missing never showed up"
        }
        Thread.sleep(POLL_MS)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(POLL_MS))
        waitForIdle()
        missing = texts.filterNot { shows(it) }
        val tree = onAllNodes(isRoot(), useUnmergedTree = true).fetchSemanticsNodes().joinToString("\n") { it.dump() }
        if (tree == last) {
            stable++
        } else {
            val before = last.lines().toSet()
            changed = tree.lines().filter { it !in before }.take(3)
            stable = 0
            previousFrame = emptyList()
        }
        last = tree
        if (missing.isNotEmpty() || stable < STABLE_POLLS || shows(searchingOff)) continue
        val frame = frame()
        if (frame.size == previousFrame.size && frame.zip(previousFrame).all { (a, b) -> a.sameAs(b) }) return
        changed = listOf("pixels only")
        previousFrame = frame
    }
}

/** Fails when a list or page on screen can still scroll down: the window cut the screen off. */
fun ComposeContentTestRule.assertWhole() {
    val scrollsFurther =
        SemanticsMatcher("scrolls further down") { node ->
            node.config.getOrNull(SemanticsProperties.VerticalScrollAxisRange)?.let { it.value() < it.maxValue() } == true
        }
    check(onAllNodes(scrollsFurther, useUnmergedTree = true).fetchSemanticsNodes().isEmpty()) {
        "The screen is taller than the window: shoot it in a taller one"
    }
}

private fun ComposeContentTestRule.shows(text: String) =
    onAllNodes(hasText(text, true, ignoreCase = true) or hasContentDescription(text, true, ignoreCase = true), useUnmergedTree = true)
        .fetchSemanticsNodes()
        .isNotEmpty()

/** Every window's root (the screen, and a sheet or dialog over it) as pixels. */
private fun ComposeContentTestRule.frame(): List<Bitmap> {
    val roots = onAllNodes(isRoot())
    return List(roots.fetchSemanticsNodes().size) { roots[it].captureToImage().asAndroidBitmap() }
}

private fun SemanticsNode.dump(): String =
    "$boundsInRoot " + config.joinToString { (key, value) -> "${key.name}=$value" }.replace(objectId, "") + "\n" +
        children.joinToString("") { it.dump() }

/** Every window (sheets and dialogs included) as `screens/<name>.png`. */
@OptIn(ExperimentalRoborazziApi::class)
fun captureScreen(name: String) {
    captureScreenRoboImage("screens/$name.png")
}
