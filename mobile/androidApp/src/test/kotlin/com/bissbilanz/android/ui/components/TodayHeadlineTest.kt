package com.bissbilanz.android.ui.components

import android.app.Application
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.bissbilanz.analytics.todayHero
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import kotlin.test.assertEquals

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = TodayHeadlineTest.TestApp::class)
class TodayHeadlineTest {
    class TestApp : Application()

    @get:Rule
    val composeTestRule = createComposeRule()

    private fun show(
        mode: String?,
        eaten: Double,
        goal: Double?,
        onSetGoal: () -> Unit = {},
    ) {
        composeTestRule.setContent {
            BissbilanzTheme {
                TodayHeadline(hero = todayHero(mode, eaten, goal, activityBonus = 0), onSetGoal = onSetGoal)
            }
        }
    }

    private fun assertShown(vararg texts: String) {
        texts.forEach { composeTestRule.onNodeWithText(it, useUnmergedTree = true).assertIsDisplayed() }
    }

    @Test
    fun caloriesLeftRoundsWhatWasEatenBeforeSubtracting() {
        show(mode = null, eaten = 1234.5, goal = 2000.0)

        assertShown("765", "kcal left", "1235 eaten", "2000 goal")
    }

    @Test
    fun caloriesEatenLeadsWithTheBalanceUnderTheBar() {
        show(mode = "eaten", eaten = 2350.0, goal = 2000.0)

        assertShown("2350", "kcal eaten", "350 over", "2000 goal")
    }

    @Test
    fun theBudgetLeadsWithWhatIsLeftOnTheRight() {
        show(mode = "budget", eaten = 1500.0, goal = 2300.0)

        assertShown("2300", "kcal budget", "1500 eaten", "800 left")
    }

    @Test
    fun theFigureAndItsLabelAreReadTogetherAndTheBarSaysWhatItMeasures() {
        show(mode = "remaining", eaten = 500.0, goal = 2000.0)

        composeTestRule.onNode(hasText("1500") and hasText("kcal left")).assertIsDisplayed()
        composeTestRule
            .onNode(
                SemanticsMatcher.expectValue(SemanticsProperties.ContentDescription, listOf("Calories eaten against the goal")) and
                    SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "500 of 2000 kcal"),
            ).assertExists()
    }

    @Test
    fun aGoalThatRoundsToNothingShowsWhatWasEatenAndOffersToSetOne() {
        var opened = 0
        show(mode = "budget", eaten = 812.6, goal = 0.4, onSetGoal = { opened++ })

        assertShown("813", "kcal", "No calorie goal set")
        composeTestRule.onNodeWithText("Set a goal").performClick()

        assertEquals(1, opened)
    }
}
