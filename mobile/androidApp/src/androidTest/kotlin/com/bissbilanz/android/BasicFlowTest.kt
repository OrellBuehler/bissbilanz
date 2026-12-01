package com.bissbilanz.android

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class BasicFlowTest {
    @get:Rule
    val composeTestRule = createAndroidComposeRule<MainActivity>()

    private val today get() = composeTestRule.string(R.string.weight_widget_today)
    private val yesterday get() = composeTestRule.string(R.string.dashboard_yesterday)

    @Test
    fun navigateToPreviousDay() {
        composeTestRule.waitForNode(dayTitle(today))

        composeTestRule.onNodeWithContentDescription(composeTestRule.string(R.string.dashboard_previous_day)).performClick()
        composeTestRule.waitForNode(dayTitle(yesterday)).assertIsDisplayed()
    }

    @Test
    fun navigateToNextDayAndBack() {
        composeTestRule.waitForNode(dayTitle(today))

        composeTestRule.onNodeWithContentDescription(composeTestRule.string(R.string.dashboard_previous_day)).performClick()
        composeTestRule.waitForNode(dayTitle(yesterday)).assertIsDisplayed()

        composeTestRule.onNodeWithContentDescription(composeTestRule.string(R.string.dashboard_next_day)).performClick()
        composeTestRule.waitForNode(dayTitle(today)).assertIsDisplayed()
    }
}
