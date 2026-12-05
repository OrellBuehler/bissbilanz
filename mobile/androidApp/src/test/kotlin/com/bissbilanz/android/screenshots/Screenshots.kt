package com.bissbilanz.android.screenshots

import android.os.Looper
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.ComposeContentTestRule
import com.github.takahirom.roborazzi.ExperimentalRoborazziApi
import com.github.takahirom.roborazzi.captureScreenRoboImage
import org.robolectric.Shadows.shadowOf
import java.time.Duration

/** One phone for every golden: about 411dp wide, the width the German layouts are checked at. */
const val PHONE = "w412dp-h892dp-hdpi"

private const val SETTLE_TIMEOUT_MS = 30_000L
private const val POLL_MS = 100L
private const val STABLE_POLLS = 3
private val objectId = Regex("@[0-9a-f]+")

/**
 * Waits until [text] is on screen and the semantics tree has stopped changing. The app loads
 * its data on background threads that Compose's idling does not see, and debounces on the main
 * looper, whose clock Robolectric only moves when asked: each poll moves it on with real time.
 */
fun ComposeContentTestRule.settle(text: String) {
    val expected = hasText(text, substring = true) or hasContentDescription(text, substring = true)
    var last = ""
    var changed = emptyList<String>()
    var stable = 0
    var found = false
    val deadline = System.currentTimeMillis() + SETTLE_TIMEOUT_MS
    while (!found || stable < STABLE_POLLS) {
        check(System.currentTimeMillis() < deadline) {
            if (found) "The screen kept changing for ${SETTLE_TIMEOUT_MS}ms, last: $changed" else "\"$text\" never showed up"
        }
        Thread.sleep(POLL_MS)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(POLL_MS))
        waitForIdle()
        found = onAllNodes(expected, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
        val tree = onAllNodes(isRoot(), useUnmergedTree = true).fetchSemanticsNodes().joinToString("\n") { it.dump() }
        if (tree == last) {
            stable++
        } else {
            val before = last.lines().toSet()
            changed = tree.lines().filter { it !in before }.take(3)
            stable = 0
        }
        last = tree
    }
}

private fun SemanticsNode.dump(): String =
    "$boundsInRoot " + config.joinToString { (key, value) -> "${key.name}=$value" }.replace(objectId, "") + "\n" +
        children.joinToString("") { it.dump() }

/** Every window (sheets and dialogs included) as `screens/<name>.png`. */
@OptIn(ExperimentalRoborazziApi::class)
fun captureScreen(name: String) {
    captureScreenRoboImage("screens/$name.png")
}
