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
import com.bissbilanz.android.workflow.TestServer
import kotlinx.datetime.TimeZone
import kotlinx.datetime.todayIn
import org.junit.Rule
import org.junit.Test
import org.junit.rules.ExternalResource
import org.junit.runner.RunWith
import kotlin.time.Clock

@RunWith(AndroidJUnit4::class)
class ApiConnectivityTest {
    /**
     * The seed script logs its entries on the day CI ran it, which is yesterday once a run crosses
     * midnight. Outermost, so today has them before the app starts.
     */
    @get:Rule(order = 0)
    val seededToday =
        object : ExternalResource() {
            override fun before() {
                val today = Clock.System.todayIn(TimeZone.currentSystemDefault()).toString()
                val logged = TestServer.entries(today).map { it.optString("foodName") }
                SEEDED_ENTRIES.filter { it.food !in logged }.forEach { entry ->
                    val foodId = TestServer.foodsNamed(entry.food).first().getString("id")
                    TestServer.createEntry(foodId, entry.meal, entry.servings, today)
                }
            }
        }

    @get:Rule(order = 1)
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
        SEEDED_ENTRIES.forEach { (food, meal) ->
            composeTestRule
                .waitForNode(hasText(food, substring = true) and hasAnyAncestor(hasTestTag(DashboardTestTags.meal(meal))))
                .performScrollTo()
                .assertIsDisplayed()
        }
    }

    private companion object {
        const val SEEDED_KCAL_EATEN = "408"
        val SEEDED_ENTRIES = listOf(SeededEntry("Apple", "Breakfast", 1.5), SeededEntry("Chicken Breast", "Lunch", 2.0))
    }

    private data class SeededEntry(
        val food: String,
        val meal: String,
        val servings: Double,
    )
}
