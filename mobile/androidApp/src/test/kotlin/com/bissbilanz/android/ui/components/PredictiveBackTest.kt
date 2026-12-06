package com.bissbilanz.android.ui.components

import android.app.Application
import android.provider.Settings
import androidx.activity.BackEventCompat
import androidx.activity.ComponentActivity
import androidx.activity.ComponentDialog
import androidx.activity.OnBackPressedDispatcher
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheetProperties
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.window.DialogProperties
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * What the app animates itself on a back swipe: a pane over the part of a screen it returns to
 * (the chat's conversation over its list) and every dialog. The swipe is driven through the
 * dispatcher the way the system drives it; a cancel must leave everything as it was.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = PredictiveBackTest.TestApp::class)
class PredictiveBackTest {
    class TestApp : Application()

    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val activityBack: OnBackPressedDispatcher get() = compose.activity.onBackPressedDispatcher

    private var backs = 0
    private var enabled by mutableStateOf(true)

    private fun event(
        progress: Float,
        edge: Int = BackEventCompat.EDGE_LEFT,
    ) = BackEventCompat(touchX = 0f, touchY = 0f, progress = progress, swipeEdge = edge)

    private fun swipe(
        dispatcher: OnBackPressedDispatcher,
        progress: Float,
        edge: Int = BackEventCompat.EDGE_LEFT,
    ) {
        compose.runOnUiThread {
            dispatcher.dispatchOnBackStarted(event(0f, edge))
            dispatcher.dispatchOnBackProgressed(event(progress / 2, edge))
            dispatcher.dispatchOnBackProgressed(event(progress, edge))
        }
        compose.waitForIdle()
    }

    private fun cancel(dispatcher: OnBackPressedDispatcher) {
        compose.runOnUiThread { dispatcher.dispatchOnBackCancelled() }
        compose.waitForIdle()
    }

    private fun release(dispatcher: OnBackPressedDispatcher) {
        compose.runOnUiThread { dispatcher.onBackPressed() }
        compose.waitForIdle()
    }

    private fun left(text: String) =
        compose
            .onNodeWithText(text)
            .fetchSemanticsNode()
            .boundsInRoot.left

    private fun width(text: String) =
        compose
            .onNodeWithText(text)
            .fetchSemanticsNode()
            .boundsInRoot.width

    private fun showPane() {
        compose.setContent {
            BissbilanzTheme {
                val gesture = rememberBackGesture()
                BackGestureHandler(gesture, enabled = enabled, finishBeforeBack = true) { backs++ }
                BackGesturePane(gesture, behind = { Text("List") }, modifier = Modifier.fillMaxSize()) { Text("Conversation") }
            }
        }
    }

    @Test
    fun aSwipeShowsWhatItReturnsToAndACancelPutsEverythingBack() {
        showPane()
        compose.onNodeWithText("List").assertDoesNotExist()

        swipe(activityBack, 0.5f)
        compose.onNodeWithText("List").assertExists()
        assertTrue(left("Conversation") > 0f, "the conversation follows a swipe from the left edge to the right")

        cancel(activityBack)
        compose.onNodeWithText("List").assertDoesNotExist()
        assertEquals(0f, left("Conversation"))
        assertEquals(0, backs)
    }

    @Test
    fun aSwipeFromTheRightEdgeMovesThePaneLeft() {
        showPane()

        swipe(activityBack, 0.5f, BackEventCompat.EDGE_RIGHT)

        assertTrue(left("Conversation") < 0f)
    }

    @Test
    fun aReleasedSwipeGoesBackOnceThePaneHasLeft() {
        showPane()
        swipe(activityBack, 0.4f)
        compose.mainClock.autoAdvance = false

        compose.runOnUiThread { activityBack.onBackPressed() }
        compose.waitForIdle()
        assertEquals(0, backs)

        compose.mainClock.advanceTimeBy(400)
        compose.waitForIdle()
        assertEquals(1, backs)
    }

    private var open by mutableStateOf(true)
    private lateinit var paneGesture: BackGesture

    /** The chat as it is: back closes the conversation, and the list stands in its place. */
    private fun showClosablePane() {
        compose.setContent {
            BissbilanzTheme {
                val gesture = rememberBackGesture().also { paneGesture = it }
                BackGestureHandler(gesture, enabled = open, finishBeforeBack = true) {
                    backs++
                    open = false
                }
                if (open) {
                    BackGesturePane(gesture, behind = { Text("List") }, modifier = Modifier.fillMaxSize()) { Text("Conversation") }
                } else {
                    Text("List")
                }
            }
        }
    }

    private fun assertOpenAtRest() {
        open = true
        compose.waitForIdle()
        compose.onNodeWithText("List").assertDoesNotExist()
        assertEquals(0f, left("Conversation"))
        assertEquals(0f, paneGesture.progress, "the conversation is fully visible")
        assertFalse(paneGesture.inProgress)
    }

    @Test
    fun aSecondSwipeWhileThePaneLeavesLeavesTheNextOneAtRest() {
        showClosablePane()
        swipe(activityBack, 0.4f)
        compose.mainClock.autoAdvance = false
        compose.runOnUiThread { activityBack.onBackPressed() }
        compose.mainClock.advanceTimeBy(100)

        swipe(activityBack, 0.5f)
        release(activityBack)
        compose.mainClock.autoAdvance = true
        compose.waitForIdle()
        assertFalse(open)

        assertOpenAtRest()
    }

    @Test
    fun aPaneClosedWhileItLeavesComesBackAtRest() {
        showClosablePane()
        swipe(activityBack, 0.4f)
        compose.mainClock.autoAdvance = false
        compose.runOnUiThread { activityBack.onBackPressed() }
        compose.mainClock.advanceTimeBy(100)

        open = false
        compose.mainClock.advanceTimeBy(50)
        compose.mainClock.autoAdvance = true
        compose.waitForIdle()

        assertOpenAtRest()
    }

    @Test
    fun aBackPressWithoutASwipeGoesBackAtOnce() {
        showPane()
        compose.mainClock.autoAdvance = false

        compose.runOnUiThread { activityBack.onBackPressed() }
        compose.waitForIdle()

        assertEquals(1, backs, "no frame needed")
    }

    @Test
    fun theHandlerOnlyTakesBackWhileEnabled() {
        enabled = false
        showPane()
        assertFalse(activityBack.hasEnabledCallbacks(), "a disabled handler leaves back (and its preview) to the system")

        enabled = true
        compose.waitForIdle()
        assertTrue(activityBack.hasEnabledCallbacks())
    }

    @Test
    fun withAnimationsRemovedNothingMovesAndAReleaseGoesBack() {
        Settings.Global.putFloat(compose.activity.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 0f)
        try {
            showPane()

            swipe(activityBack, 0.5f)
            compose.onNodeWithText("List").assertDoesNotExist()
            assertEquals(0f, left("Conversation"))

            release(activityBack)
            assertEquals(1, backs)
        } finally {
            Settings.Global.putFloat(compose.activity.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f)
        }
    }

    @Test
    fun screenTransitionsStandStillWithAnimationsRemoved() {
        assertEquals(EnterTransition.None, predictiveBackEnter(BackEventCompat.EDGE_LEFT, reduceMotion = true))
        assertEquals(ExitTransition.None, predictiveBackExit(BackEventCompat.EDGE_LEFT, reduceMotion = true))
        assertTrue(predictiveBackEnter(BackEventCompat.EDGE_LEFT, reduceMotion = false) != EnterTransition.None)
        assertTrue(predictiveBackExit(BackEventCompat.EDGE_RIGHT, reduceMotion = false) != ExitTransition.None)
    }

    private fun showDialog(
        dismissOnBackPress: Boolean = true,
        onDismiss: () -> Unit = { shown = false },
    ) {
        compose.setContent {
            BissbilanzTheme {
                if (shown) {
                    LedgerAlertDialog(
                        onDismissRequest = {
                            backs++
                            onDismiss()
                        },
                        title = "Delete entry?",
                        properties = DialogProperties(dismissOnBackPress = dismissOnBackPress),
                    )
                }
            }
        }
        compose.waitForIdle()
    }

    private var shown by mutableStateOf(true)

    private fun dialogBack(): OnBackPressedDispatcher = (ShadowDialog.getLatestDialog() as ComponentDialog).onBackPressedDispatcher

    @Test
    fun aDialogShrinksWithASwipeAndACancelLeavesItOpen() {
        showDialog()
        val full = width("Delete entry?")

        swipe(dialogBack(), 0.5f)
        assertTrue(width("Delete entry?") < full)

        cancel(dialogBack())
        assertEquals(full, width("Delete entry?"))
        assertEquals(0, backs)
        assertTrue(shown)
    }

    @Test
    fun aReleasedSwipeDismissesTheDialog() {
        showDialog()

        swipe(dialogBack(), 0.5f)
        release(dialogBack())

        assertEquals(1, backs)
        compose.onNodeWithText("Delete entry?").assertDoesNotExist()
    }

    @Test
    fun aDialogThatRefusesToCloseSettlesBack() {
        showDialog(onDismiss = {})
        val full = width("Delete entry?")

        swipe(dialogBack(), 0.6f)
        release(dialogBack())

        assertEquals(1, backs)
        assertEquals(full, width("Delete entry?"))
    }

    @Test
    fun aDialogClosedToBackIgnoresTheSwipe() {
        showDialog(dismissOnBackPress = false)
        val full = width("Delete entry?")

        swipe(dialogBack(), 0.5f)
        assertEquals(full, width("Delete entry?"))
        release(dialogBack())

        assertEquals(0, backs)
        assertTrue(shown)
    }

    @OptIn(ExperimentalMaterial3Api::class)
    private fun showSheet(dismissOnBackPress: Boolean = true) {
        compose.setContent {
            BissbilanzTheme {
                if (shown) {
                    LedgerBottomSheet(
                        onDismissRequest = {
                            backs++
                            shown = false
                        },
                        properties = ModalBottomSheetProperties(shouldDismissOnBackPress = dismissOnBackPress),
                    ) { Text("Sheet content") }
                }
            }
        }
        compose.waitForIdle()
    }

    @Test
    fun aSheetFollowsASwipeAndACancelPutsItBack() {
        showSheet()
        val full = width("Sheet content")

        swipe(dialogBack(), 0.5f)
        assertTrue(width("Sheet content") < full)

        cancel(dialogBack())
        assertEquals(full, width("Sheet content"))
        assertEquals(0, backs)

        swipe(dialogBack(), 0.5f)
        release(dialogBack())
        assertEquals(1, backs)
        compose.onNodeWithText("Sheet content").assertDoesNotExist()
    }

    @Test
    fun aBackPressClosesTheSheet() {
        showSheet()

        release(dialogBack())

        assertEquals(1, backs)
        compose.onNodeWithText("Sheet content").assertDoesNotExist()
    }

    @Test
    fun aSheetClosedToBackIgnoresTheSwipe() {
        showSheet(dismissOnBackPress = false)
        val full = width("Sheet content")

        swipe(dialogBack(), 0.5f)
        assertEquals(full, width("Sheet content"))
        release(dialogBack())

        assertEquals(0, backs)
        compose.onNodeWithText("Sheet content").assertExists()
    }
}
