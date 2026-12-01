package com.bissbilanz.android

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollTo
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.bissbilanz.android.navigation.NavTabs
import com.bissbilanz.android.navigation.ledgerTabTestTag
import com.bissbilanz.android.ui.screens.DashboardTestTags
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ApiConnectivityTest {
    @get:Rule
    val composeTestRule = createAndroidComposeRule<MainActivity>()

    @Test
    fun appLaunchesAndShowsDashboard() {
        composeTestRule.waitForNode(dayTitle(composeTestRule.string(R.string.weight_widget_today))).assertIsDisplayed()
        composeTestRule.onNodeWithTag(ledgerTabTestTag(NavTabs.HOME)).assertIsDisplayed().assertIsSelected()
        composeTestRule.onNodeWithContentDescription(composeTestRule.string(R.string.ledger_log_food)).assertIsDisplayed()
    }

    @Test
    fun dashboardDisplaysSeededEntries() {
        composeTestRule.waitForNode(hasText(composeTestRule.string(R.string.dashboard_kcal_eaten, SEEDED_KCAL_EATEN))).assertIsDisplayed()
        composeTestRule.onNodeWithText(composeTestRule.string(R.string.dashboard_kcal_left)).assertIsDisplayed()
        listOf(R.string.macro_protein, R.string.macro_carbs, R.string.macro_fat, R.string.macro_fiber).forEach {
            composeTestRule.onNodeWithText(composeTestRule.string(it)).assertIsDisplayed()
        }
        SEEDED_ENTRIES.forEach { (meal, food) ->
            composeTestRule
                .waitForNode(hasText(food, substring = true) and hasAnyAncestor(hasTestTag(DashboardTestTags.meal(meal))))
                .performScrollTo()
                .assertIsDisplayed()
        }
    }

    private companion object {
        const val SEEDED_KCAL_EATEN = "408"
        val SEEDED_ENTRIES = mapOf("Breakfast" to "Apple", "Lunch" to "Chicken Breast")
    }
}
