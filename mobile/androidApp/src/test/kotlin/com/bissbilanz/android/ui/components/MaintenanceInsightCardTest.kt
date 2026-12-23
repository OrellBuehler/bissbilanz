package com.bissbilanz.android.ui.components

import android.app.Application
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import com.bissbilanz.analytics.ConfidenceLevel
import com.bissbilanz.analytics.TDEEResult
import com.bissbilanz.android.ui.components.insights.AdaptiveTDEECard
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = MaintenanceInsightCardTest.TestApp::class)
class MaintenanceInsightCardTest {
    class TestApp : Application()

    @get:Rule
    val composeTestRule = createComposeRule()

    private val estimate =
        TDEEResult(
            estimatedTDEE = 2616.4,
            trend = "loss",
            avgIntake = 2278.0,
            weeklyRate = -0.31,
            confidence = ConfidenceLevel.HIGH,
            sampleSize = 28,
            calorieDays = 28,
            spanDays = 28,
            rangeLow = 2450.0,
            rangeHigh = 2750.0,
        )

    private fun show(result: TDEEResult) =
        composeTestRule.setContent {
            BissbilanzTheme { AdaptiveTDEECard(result, 30) }
        }

    @Test
    fun theLikelyRangeStandsUnderTheFigure() {
        show(estimate)

        composeTestRule.onNodeWithText("2616").assertExists()
        composeTestRule.onNodeWithText("Likely between 2450 and 2750").assertExists()
        composeTestRule.onNodeWithText("Based on the last 28 days").assertExists()
    }

    @Test
    @Config(qualifiers = "de")
    fun theLikelyRangeInGerman() {
        show(estimate)

        composeTestRule.onNodeWithText("Wahrscheinlich zwischen 2450 und 2750").assertExists()
    }

    @Test
    fun aRoughEstimateHasNoRange() {
        show(
            estimate.copy(
                confidence = ConfidenceLevel.LOW,
                sampleSize = 3,
                calorieDays = 6,
                spanDays = 8,
                roughEstimate = true,
                rangeLow = null,
                rangeHigh = null,
            ),
        )

        composeTestRule.onNodeWithText("2616").assertExists()
        composeTestRule.onNodeWithText("Likely between", substring = true).assertDoesNotExist()
        composeTestRule.onNodeWithText("Rough estimate: 3 weigh-ins and 6 logged days.", substring = true).assertExists()
    }

    @Test
    fun withoutAnEstimateTheCardSaysWhatIsMissing() {
        show(
            TDEEResult(
                estimatedTDEE = null,
                trend = "maintenance",
                avgIntake = 0.0,
                weeklyRate = 0.0,
                confidence = ConfidenceLevel.INSUFFICIENT,
                sampleSize = 1,
                calorieDays = 5,
            ),
        )

        composeTestRule.onNodeWithText("2 more weigh-ins needed to estimate this").assertExists()
        composeTestRule.onNodeWithText("Likely between", substring = true).assertDoesNotExist()
    }
}
