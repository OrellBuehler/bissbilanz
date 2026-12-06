package com.bissbilanz.android.ui.screens

import android.app.Application
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.provider.Settings
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import com.bissbilanz.android.fasting.FastingNotificationPreferences
import com.bissbilanz.android.fasting.FastingSession
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import kotlin.test.assertEquals

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = FastingNotificationSectionTest.TestApp::class)
class FastingNotificationSectionTest {
    class TestApp : Application()

    @get:Rule
    val composeTestRule = createComposeRule()

    private val context: Context get() = ApplicationProvider.getApplicationContext()
    private val session = FastingSession(id = "fast-1", startedAtEpochMs = 0, targetHours = 16)
    private val allowed = FastingNotificationAccess(notificationsAllowed = true, promotionAllowed = true)
    private val toggle = "Show the running fast"
    private val blocked = "Notifications are off"
    private val showAgain = "Show again"
    private val liveUpdatesOff = "Live Updates are off"

    @Before
    fun setUp() {
        context
            .getSharedPreferences("fasting_notification", Context.MODE_PRIVATE)
            .edit()
            .clear()
            .commit()
    }

    private fun show(
        access: FastingNotificationAccess = allowed,
        onEnabledChange: (Boolean) -> Unit = {},
    ) {
        composeTestRule.setContent {
            BissbilanzTheme {
                FastingNotificationSection(session = session, onEnabledChange = onEnabledChange, readAccess = { access })
            }
        }
    }

    @Test
    fun theSwitchShowsTheSettingAndReportsChanges() {
        val changes = mutableListOf<Boolean>()
        show(onEnabledChange = { changes += it })

        composeTestRule.onNodeWithText(toggle).assertIsOn().performClick()

        assertEquals(listOf(false), changes)
        composeTestRule.onNodeWithText(blocked).assertDoesNotExist()
        composeTestRule.onNodeWithText(showAgain).assertDoesNotExist()
        composeTestRule.onNodeWithText(liveUpdatesOff).assertDoesNotExist()
    }

    @Test
    fun switchedOffNoHintIsShown() {
        FastingNotificationPreferences(context).enabled = false
        show(access = FastingNotificationAccess(notificationsAllowed = false, promotionAllowed = false))

        composeTestRule.onNodeWithText(toggle).assertIsOff()
        composeTestRule.onNodeWithText(blocked).assertDoesNotExist()
        composeTestRule.onNodeWithText(liveUpdatesOff).assertDoesNotExist()
    }

    @Test
    fun blockedNotificationsLeadToTheAppsNotificationSettings() {
        show(access = FastingNotificationAccess(notificationsAllowed = false, promotionAllowed = false))

        composeTestRule.onNodeWithText(blocked).assertIsDisplayed().performClick()

        val opened = shadowOf(context as Application).nextStartedActivity
        assertEquals(Settings.ACTION_APP_NOTIFICATION_SETTINGS, opened.action)
        composeTestRule.onNodeWithText(liveUpdatesOff).assertDoesNotExist()
    }

    @Test
    fun aDismissedFastOffersToShowItAgain() {
        FastingNotificationPreferences(context).dismissedSessionId = "fast-1"
        val changes = mutableListOf<Boolean>()
        show(onEnabledChange = { changes += it })

        composeTestRule.onNodeWithText(showAgain).assertIsDisplayed().performClick()

        assertEquals(listOf(true), changes)
    }

    @Test
    fun liveUpdatesSwitchedOffLeadToTheSystemSetting() {
        show(access = allowed.copy(promotionAllowed = false))

        composeTestRule.onNodeWithText(liveUpdatesOff).assertIsDisplayed().performClick()

        val opened: Intent = shadowOf(context as Application).nextStartedActivity
        assertEquals(context.packageName, opened.getStringExtra(Settings.EXTRA_APP_PACKAGE))
    }

    @Test
    fun theFastingChannelSwitchedOffCountsAsBlocked() {
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(
            android.app.NotificationChannel("fasting", "Fasting", NotificationManager.IMPORTANCE_NONE),
        )

        assertEquals(false, readFastingNotificationAccess(context).notificationsAllowed)
        assertEquals(true, readFastingNotificationAccess(context).promotionAllowed)
    }
}
