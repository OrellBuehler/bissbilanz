package com.bissbilanz.android.screenshots

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.isOff
import androidx.compose.ui.test.isOn
import androidx.compose.ui.test.isToggleable
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.navigation.compose.rememberNavController
import com.bissbilanz.android.navigation.AppNavigation
import com.bissbilanz.android.ui.screens.DashboardLayoutScreen
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.android.util.DashboardSection
import com.bissbilanz.android.util.dashboardSectionOrder
import com.bissbilanz.api.generated.model.Preferences
import com.bissbilanz.api.generated.model.PreferencesUpdate
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.PreferencesRepository
import com.bissbilanz.util.RatingEdit
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.koin.core.context.GlobalContext
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.test.assertEquals

/** The dashboard layout editor in Local mode: "How was it?" switched off, and a section dragged. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [31], application = ScreenshotApp::class, qualifiers = TALL)
class DashboardLayoutFlowTest {
    @get:Rule(order = 0)
    val seeded = SeededApp()

    @get:Rule(order = 1)
    val compose = createComposeRule()

    private val preferences get() = GlobalContext.get().get<PreferencesRepository>()

    private fun stored(): Preferences? = runBlocking { preferences.preferences().first() }

    private fun openEditor() {
        seeded.open("home")
        compose.setContent { BissbilanzTheme { DashboardLayoutScreen(rememberNavController()) } }
        compose.settle("How was it?")
    }

    @Test
    fun theQuestionIsSwitchedOffAndOnAgain() {
        openEditor()
        val switch = compose.onNode(isToggleable() and hasContentDescription("How was it?"))
        switch.assertIsOn()

        switch.performClick()
        compose.waitUntil(5_000) { stored()?.showRatingPromptWidget == false && isOff().matches(switch.fetchSemanticsNode()) }

        switch.performClick()
        compose.waitUntil(5_000) { stored()?.showRatingPromptWidget == true && isOn().matches(switch.fetchSemanticsNode()) }
    }

    @Test
    fun todayDoesNotAskOnceItIsOff() {
        seeded.open("home")
        runBlocking {
            val foods = GlobalContext.get().get<FoodRepository>()
            foods.rateFood(foods.foodsNamedCached("Salmon fillet").single().id, RatingEdit.Stars(5))
        }
        compose.setContent { BissbilanzTheme { AppNavigation() } }
        compose.settle("How was it?")

        runBlocking { preferences.updatePreferences(PreferencesUpdate(showRatingPromptWidget = false)) }
        compose.waitUntil(5_000) { compose.onAllNodesWithText("How was it?").fetchSemanticsNodes().isEmpty() }
        compose.onAllNodesWithText("How was it?").assertCountEquals(0)
    }

    @Test
    fun aSectionDraggedOverTheNextOneTakesItsPlace() {
        openEditor()
        val before = dashboardSectionOrder(stored()?.widgetOrder, training = false)
        val handles = compose.onAllNodesWithContentDescription("Drag to reorder")
        val tops = handles.fetchSemanticsNodes().map { it.positionInRoot.y }

        handles[0].performTouchInput {
            down(center)
            repeat(12) { moveBy(Offset(0f, (tops[1] - tops[0]) / 10)) }
            up()
        }

        val expected = listOf(before[1], before[0]) + before.drop(2)
        compose.waitUntil(5_000) { dashboardSectionOrder(stored()?.widgetOrder, training = false) != before }
        assertEquals<List<DashboardSection>>(expected, dashboardSectionOrder(stored()?.widgetOrder, training = false))
    }
}
