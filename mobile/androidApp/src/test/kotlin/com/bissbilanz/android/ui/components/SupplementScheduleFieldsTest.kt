package com.bissbilanz.android.ui.components

import android.app.Application
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.util.SupplementScheduleDraft
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import kotlin.test.assertEquals
import kotlin.test.assertNull

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], qualifiers = "w400dp-h1400dp", application = SupplementScheduleFieldsTest.TestApp::class)
class SupplementScheduleFieldsTest {
    class TestApp : Application()

    @get:Rule
    val composeTestRule = createComposeRule()

    private lateinit var latest: SupplementScheduleDraft

    private fun show(draft: SupplementScheduleDraft = SupplementScheduleDraft(TODAY)) {
        latest = draft
        composeTestRule.setContent {
            BissbilanzTheme {
                var current by remember { mutableStateOf(draft) }
                Column(Modifier.fillMaxWidth()) {
                    SupplementScheduleFields(
                        draft = current,
                        onChange = {
                            current = it
                            latest = it
                        },
                    )
                }
            }
        }
    }

    @Test
    fun startsDailyAndDueToday() {
        show()

        composeTestRule.onNodeWithText("Daily · Next dose: today").assertIsDisplayed()
        composeTestRule.onNodeWithContentDescription("Less").assertIsNotEnabled()
        assertEquals("FREQ=DAILY", latest.ruleText)
    }

    @Test
    fun everyOtherDayAsksForAStartDay() {
        show()

        composeTestRule.onNodeWithContentDescription("More").performClick()

        composeTestRule.onNodeWithText("Every other day · Next dose: today").assertIsDisplayed()
        composeTestRule.onNodeWithText("Starting").assertIsDisplayed()
        assertEquals("FREQ=DAILY;INTERVAL=2", latest.ruleText)
        assertEquals(TODAY, latest.scheduleStartDate)
    }

    @Test
    fun weeksPickTodaysWeekdayAndCountEveryOtherWeek() {
        show()

        composeTestRule.onNodeWithText("Weeks").performClick()
        composeTestRule.onNodeWithText("Mon · Next dose: today").assertIsDisplayed()
        composeTestRule.onNodeWithContentDescription("More").performClick()

        composeTestRule.onNodeWithText("Every other week: Mon · Next dose: today").assertIsDisplayed()
        assertEquals("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO", latest.ruleText)
    }

    @Test
    fun clearingTheLastWeekdayShowsTheRequirementAndNoSummary() {
        show()
        composeTestRule.onNodeWithText("Weeks").performClick()

        composeTestRule.onNodeWithText("Mon").performClick()

        composeTestRule.onNodeWithText("Pick at least one day.").assertIsDisplayed()
        assertNull(latest.ruleText)
    }

    @Test
    fun monthsPickTodaysDayAndNoteTheShortMonths() {
        show()

        composeTestRule.onNodeWithText("Months").performClick()
        composeTestRule.onNodeWithText("Monthly on day 21 · Next dose: today").assertIsDisplayed()
        composeTestRule.onNodeWithText("31").performClick()

        composeTestRule.onNodeWithText("Months without this day are skipped.").assertIsDisplayed()
        assertEquals("FREQ=MONTHLY;BYMONTHDAY=21,31", latest.ruleText)
    }

    @Test
    fun theLastDayIsASwitchUnderTheDays() {
        show()
        composeTestRule.onNodeWithText("Months").performClick()

        composeTestRule.onNodeWithText("Last day").performClick()

        assertEquals("FREQ=MONTHLY;BYMONTHDAY=21,-1", latest.ruleText)
    }

    private companion object {
        const val TODAY = "2026-12-21"
    }
}
