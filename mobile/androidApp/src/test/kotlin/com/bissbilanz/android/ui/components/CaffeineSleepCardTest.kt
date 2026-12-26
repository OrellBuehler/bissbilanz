package com.bissbilanz.android.ui.components

import android.app.Application
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import com.bissbilanz.analytics.CaffeineSleepResult
import com.bissbilanz.android.ui.components.insights.CaffeineSleepCard
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import kotlin.test.assertEquals

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = CaffeineSleepCardTest.TestApp::class)
class CaffeineSleepCardTest {
    class TestApp : Application()

    @get:Rule
    val composeTestRule = createComposeRule()

    private fun show(result: CaffeineSleepResult?) =
        composeTestRule.setContent {
            BissbilanzTheme { CaffeineSleepCard(result, 30) }
        }

    @Test
    fun withoutAPersonalCutoffTheUsualDoseDecides() {
        show(CaffeineFixtures.usualDose())

        composeTestRule.onNodeWithText("14:45").assertExists()
        composeTestRule.onNodeWithText("for your usual 130 mg").assertExists()
        composeTestRule.onNodeWithText("caffeine cutoff").assertDoesNotExist()

        composeTestRule.onNodeWithText("Up to 100 mg").assertExists()
        composeTestRule.onNodeWithText("until 19:45").assertExists()
        composeTestRule.onNodeWithText("Up to 200 mg estimate").assertExists()
        composeTestRule.onNodeWithText("until 14:45").assertExists()
        composeTestRule.onNodeWithText("More").assertExists()
        composeTestRule.onNodeWithText("until 11:45").assertExists()

        composeTestRule.onNodeWithText("For a bedtime of 23:45, your median of the last 14 nights").assertExists()
        composeTestRule.onNodeWithText("In one trial 100 mg up to 4 hours before bed", substring = true).assertExists()

        composeTestRule.onNodeWithText("Avg. sleep quality").assertExists()
        composeTestRule.onNodeWithText("07:00").assertExists()
        composeTestRule.onNodeWithText("15:00").assertExists()
        composeTestRule.onNodeWithText("after cutoff", substring = true).assertDoesNotExist()
        composeTestRule.onNodeWithText("they are not proof of causation", substring = true).assertExists()
    }

    @Test
    fun aPersonalCutoffIsTheFigureAndMarksTheHoursAfterIt() {
        val result = CaffeineFixtures.personalCutoff()
        assertEquals(16, result.estimatedCutoffHour)
        show(result)

        composeTestRule.onNodeWithText("16:00").assertExists()
        composeTestRule.onNodeWithText("caffeine cutoff").assertExists()
        composeTestRule.onNodeWithText("for your usual", substring = true).assertDoesNotExist()

        composeTestRule.onNodeWithText("until 18:30").assertExists()
        composeTestRule.onNodeWithText("until 13:30").assertExists()
        composeTestRule.onNodeWithText("until 10:30").assertExists()

        composeTestRule.onNodeWithText("09:00").assertExists()
        composeTestRule.onNodeWithText("15:00").assertExists()
        composeTestRule.onNodeWithText("17:00 after cutoff").assertExists()
        composeTestRule.onNodeWithText("19:00 after cutoff").assertExists()
        composeTestRule.onAllNodesWithText("after cutoff", substring = true).assertCountEquals(2)
        composeTestRule.onNodeWithText("cutoffs tested, corrected p = 0.000", substring = true).assertExists()
    }

    @Test
    fun withoutABedtimeTheCardSaysWhatItAssumes() {
        show(CaffeineFixtures.usualDose(bedtime = null))

        composeTestRule.onNodeWithText("14:00").assertExists()
        composeTestRule.onNodeWithText("until 19:00").assertExists()
        composeTestRule.onNodeWithText("until 11:00").assertExists()
        composeTestRule.onNodeWithText("We assume 23:00, because no bedtime is logged").assertExists()
        composeTestRule.onNodeWithText("your median", substring = true).assertDoesNotExist()
    }

    @Test
    @Config(qualifiers = "de")
    fun theCardInGerman() {
        show(CaffeineFixtures.usualDose())

        composeTestRule.onNodeWithText("für deine üblichen 130 mg").assertExists()
        composeTestRule.onNodeWithText("Bis 100 mg").assertExists()
        composeTestRule.onNodeWithText("bis 19:45").assertExists()
        composeTestRule.onNodeWithText("Bis 200 mg Schätzung").assertExists()
        composeTestRule.onNodeWithText("Mehr").assertExists()
        composeTestRule.onNodeWithText("Für eine Schlafenszeit um 23:45, den Median deiner letzten 14 Nächte").assertExists()
        composeTestRule.onNodeWithText("In einer Studie störten 100 mg", substring = true).assertExists()
    }

    @Test
    fun aCutoffPastMidnightWrapsToTheClock() {
        show(CaffeineFixtures.usualDose(bedtime = "03:30"))

        composeTestRule.onNodeWithText("until 23:30").assertExists()
        composeTestRule.onNodeWithText("For a bedtime of 03:30, your median of the last 14 nights").assertExists()
    }

    @Test
    fun tooFewNightsShowNothingButTheNeed() {
        show(CaffeineFixtures.usualDose(nights = 4))

        composeTestRule.onNodeWithText("Needs 7 days with a timed caffeine entry", substring = true).assertExists()
        composeTestRule.onNodeWithText("Up to 100 mg").assertDoesNotExist()
    }

    @Test
    fun withoutAResultTheCardShowsTheNeed() {
        show(null)

        composeTestRule.onNodeWithText("Needs 7 days with a timed caffeine entry", substring = true).assertExists()
    }
}
