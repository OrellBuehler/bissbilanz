package com.bissbilanz.android.ui.screens

import android.app.Application
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.api.generated.model.Preferences
import com.bissbilanz.api.generated.model.PreferencesUpdate
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import kotlin.test.assertEquals

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = TodayFigureRowTest.TestApp::class)
class TodayFigureRowTest {
    class TestApp : Application()

    @get:Rule
    val composeTestRule = createComposeRule()

    private fun preferences(todayHeroFigure: String?) =
        Preferences(
            showChartWidget = true,
            showFavoritesWidget = true,
            showRecipeSuggestionsWidget = true,
            showSupplementsWidget = true,
            showWeightWidget = true,
            showMealBreakdownWidget = true,
            showTopFoodsWidget = true,
            showSleepWidget = true,
            showFastingWidget = true,
            showDayPropertiesWidget = true,
            showWaterWidget = true,
            showActivityWidget = true,
            showNotesWidget = true,
            widgetOrder = emptyList(),
            mealOrder = emptyList(),
            startPage = "dashboard",
            favoriteTapAction = "instant",
            favoriteMealAssignmentMode = "time_based",
            visibleNutrients = emptyList(),
            waterGoalMl = 2000,
            locale = null,
            timeZone = "UTC",
            favoriteMealTimeframes = emptyList(),
            activityGoalAdjustment = false,
            activityCreditPercent = 100,
            aiTaskProcessor = Preferences.AiTaskProcessor.assistant,
            aiTaskAutoLog = false,
            todayHeroFigure = todayHeroFigure,
        )

    private fun show(
        prefs: Preferences?,
        picked: MutableList<PreferencesUpdate.TodayHeroFigure> = mutableListOf(),
    ) {
        composeTestRule.setContent {
            BissbilanzTheme {
                TodayFigureRow(prefs = prefs, onSelect = { picked += it })
            }
        }
    }

    @Test
    fun showsTheStoredChoiceAndReportsANewPick() {
        val picked = mutableListOf<PreferencesUpdate.TodayHeroFigure>()
        show(preferences("eaten"), picked)

        composeTestRule.onNodeWithText("Big number on Today").assertIsDisplayed()
        composeTestRule.onNodeWithText("Calories eaten").performClick()
        composeTestRule.onNodeWithText("Day's budget").performClick()

        assertEquals(listOf(PreferencesUpdate.TodayHeroFigure.budget), picked)
    }

    @Test
    fun withoutPreferencesItShowsCaloriesLeft() {
        show(prefs = null)

        composeTestRule.onNodeWithText("Calories left").assertIsDisplayed()
    }

    @Test
    fun aValueThisBuildDoesNotKnowReadsAsCaloriesLeft() {
        show(preferences("Budget"))

        composeTestRule.onNodeWithText("Calories left").assertIsDisplayed()
    }
}
