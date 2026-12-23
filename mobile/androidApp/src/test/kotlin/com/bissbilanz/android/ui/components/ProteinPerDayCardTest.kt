package com.bissbilanz.android.ui.components

import android.app.Application
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import com.bissbilanz.analytics.computeProteinPerDay
import com.bissbilanz.android.ui.components.insights.ProteinPerDayCard
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = ProteinPerDayCardTest.TestApp::class)
class ProteinPerDayCardTest {
    class TestApp : Application()

    @get:Rule
    val composeTestRule = createComposeRule()

    private fun show(
        days: Int,
        weightKg: Double?,
        meals: Map<String, Double> = mapOf("Breakfast" to 9.4, "Lunch" to 42.0, "Dinner" to 56.2),
    ) {
        val entries = (1..days).flatMap { day -> meals.map { (meal, protein) -> Triple("2026-11-%02d".format(day), meal, protein) } }
        composeTestRule.setContent {
            BissbilanzTheme { ProteinPerDayCard(computeProteinPerDay(entries, weightKg)) }
        }
    }

    private fun assertNoVerdict() {
        listOf("Protein Distribution", "distribution score", "Even", "Mixed", "Uneven", "Meals below threshold").forEach {
            composeTestRule.onNodeWithText(it, ignoreCase = true).assertDoesNotExist()
        }
    }

    @Test
    fun theFigureIsGramsPerKgOnTheScale() {
        show(days = 10, weightKg = 76.8)

        composeTestRule.onNodeWithText("Protein per day", ignoreCase = true).assertExists()
        composeTestRule.onNodeWithText("1.4").assertExists()
        composeTestRule.onNodeWithText("g per kg").assertExists()
        composeTestRule
            .onNodeWithContentDescription("1.4 g per kg on a scale from 0 to 2.4, marked from 1.2 to 2.2")
            .assertExists()
        composeTestRule.onNodeWithText("Average per day").assertExists()
        composeTestRule.onNodeWithText("108 g").assertExists()
        composeTestRule.onNodeWithText("Lowest meal: Breakfast").assertExists()
        composeTestRule.onNodeWithText("9.4 g").assertExists()
        composeTestRule.onNodeWithText("If you lift weights, about 1.6 g per kg a day", substring = true).assertExists()
        composeTestRule.onNodeWithText("Log your weight", substring = true).assertDoesNotExist()
        composeTestRule.onNodeWithText("Rough estimate", substring = true).assertDoesNotExist()
        assertNoVerdict()
    }

    @Test
    @Config(qualifiers = "de")
    fun theCardInGerman() {
        show(days = 10, weightKg = 76.8)

        composeTestRule.onNodeWithText("Protein pro Tag", ignoreCase = true).assertExists()
        composeTestRule.onNodeWithText("g pro kg").assertExists()
        composeTestRule.onNodeWithText("Durchschnitt pro Tag").assertExists()
        composeTestRule.onNodeWithText("Am wenigsten: Frühstück").assertExists()
        composeTestRule.onNodeWithText("Wenn du Krafttraining machst", substring = true).assertExists()
    }

    @Test
    fun withoutAWeightTheGramsAreTheFigure() {
        show(days = 10, weightKg = null)

        composeTestRule.onNodeWithText("108").assertExists()
        composeTestRule.onNodeWithText("g per day").assertExists()
        composeTestRule.onNodeWithText("Log your weight to see your protein per kg of body weight.").assertExists()
        composeTestRule.onNodeWithText("Lowest meal: Breakfast").assertExists()
        composeTestRule.onNodeWithText("Average per day").assertDoesNotExist()
        composeTestRule.onNodeWithText("g per kg").assertDoesNotExist()
        composeTestRule.onNodeWithContentDescription("on a scale", substring = true).assertDoesNotExist()
        assertNoVerdict()
    }

    @Test
    fun withASingleMealThereIsNoLowestOne() {
        show(days = 10, weightKg = 76.8, meals = mapOf("Dinner" to 90.0, "Snacks" to 4.0))

        composeTestRule.onNodeWithText("94 g").assertExists()
        composeTestRule.onNodeWithText("Lowest meal", substring = true).assertDoesNotExist()
    }

    @Test
    fun aFewDaysAreARoughEstimate() {
        show(days = 4, weightKg = 76.8)

        composeTestRule.onNodeWithText("1.4").assertExists()
        composeTestRule.onNodeWithText("Rough estimate: 4 days of data.", substring = true).assertExists()
    }

    @Test
    fun tooFewDaysShowNothingButTheNeed() {
        show(days = 2, weightKg = 76.8)

        composeTestRule.onNodeWithText("Needs 3 days with food logged.").assertExists()
        composeTestRule.onNodeWithText("g per kg").assertDoesNotExist()
    }
}
