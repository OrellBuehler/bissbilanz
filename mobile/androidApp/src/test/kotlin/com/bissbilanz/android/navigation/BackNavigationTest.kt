package com.bissbilanz.android.navigation

import androidx.activity.BackEventCompat
import androidx.activity.ComponentActivity
import androidx.activity.ComponentDialog
import androidx.activity.OnBackPressedDispatcher
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import com.bissbilanz.android.screenshots.PHONE
import com.bissbilanz.android.screenshots.ScreenshotApp
import com.bissbilanz.android.screenshots.SeededApp
import com.bissbilanz.android.screenshots.settle
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowDialog
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * Back through the whole app on the demo diary: what takes back where, and that a back swipe the
 * app animates (a pushed screen, the Log food sheet) previews its destination and leaves
 * everything as it was when cancelled. Today, the start destination, takes nothing, so the system
 * shows its back-to-home preview there.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [31], application = ScreenshotApp::class, qualifiers = PHONE)
class BackNavigationTest {
    @get:Rule(order = 0)
    val seeded = SeededApp()

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val activityBack: OnBackPressedDispatcher get() = compose.activity.onBackPressedDispatcher

    private fun open(
        screen: String,
        vararg expect: String,
        query: String? = null,
    ) {
        seeded.open(screen, query)
        compose.setContent { BissbilanzTheme { AppNavigation() } }
        compose.settle(*expect)
    }

    private fun event(progress: Float) =
        BackEventCompat(touchX = 0f, touchY = 0f, progress = progress, swipeEdge = BackEventCompat.EDGE_LEFT)

    private fun swipe(
        dispatcher: OnBackPressedDispatcher,
        progress: Float,
    ) {
        compose.runOnUiThread {
            dispatcher.dispatchOnBackStarted(event(0f))
            dispatcher.dispatchOnBackProgressed(event(progress / 2))
            dispatcher.dispatchOnBackProgressed(event(progress))
        }
        compose.waitForIdle()
    }

    private fun cancel(dispatcher: OnBackPressedDispatcher) {
        compose.runOnUiThread { dispatcher.dispatchOnBackCancelled() }
        compose.waitForIdle()
    }

    private fun back(dispatcher: OnBackPressedDispatcher = activityBack) {
        compose.runOnUiThread { dispatcher.onBackPressed() }
        compose.waitForIdle()
    }

    private fun shows(text: String) =
        compose.onAllNodes(hasText(text, substring = true), useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()

    private fun left(text: String) =
        compose
            .onAllNodes(hasText(text, substring = true), useUnmergedTree = true)
            .fetchSemanticsNodes()
            .first()
            .boundsInRoot.left

    @Test
    fun todayLeavesBackToTheSystem() {
        open("home", "kcal left")

        assertFalse(activityBack.hasEnabledCallbacks(), "nothing may take back on Today, or the back-to-home preview is lost")
    }

    @Test
    fun aSwipeOnAPushedScreenShowsTodayAndACancelStaysPut() {
        open("nutrients", "Omega-3")
        assertFalse(shows("kcal left"))
        assertTrue(activityBack.hasEnabledCallbacks())
        val rest = left("Omega-3")

        swipe(activityBack, 0.5f)
        assertTrue(shows("kcal left"), "Today shows behind the food during the swipe")
        assertTrue(left("Omega-3") > rest, "the food follows the swipe")

        cancel(activityBack)
        compose.settle("Omega-3")
        assertFalse(shows("kcal left"))
        assertEquals(rest, left("Omega-3"))

        swipe(activityBack, 0.5f)
        back()
        compose.settle("kcal left")
        assertFalse(shows("Omega-3"))
        assertFalse(activityBack.hasEnabledCallbacks())
    }

    @Test
    fun backFromATabReturnsToToday() {
        open("foods", "Search foods", "Almonds")
        assertTrue(activityBack.hasEnabledCallbacks())

        back()
        compose.settle("kcal left")

        assertFalse(shows("Search foods"))
        assertFalse(activityBack.hasEnabledCallbacks())
    }

    @Test
    fun backClosesLogFoodAfterACancelledSwipe() {
        open("log-food", "Chicken rice bowl", query = "rice")
        val sheetBack = (ShadowDialog.getLatestDialog() as ComponentDialog).onBackPressedDispatcher

        swipe(sheetBack, 0.5f)
        cancel(sheetBack)
        compose.settle("Chicken rice bowl")

        back(sheetBack)
        compose.settle("kcal left")
        assertFalse(shows("Chicken rice bowl"))
        assertFalse(activityBack.hasEnabledCallbacks())
    }
}
