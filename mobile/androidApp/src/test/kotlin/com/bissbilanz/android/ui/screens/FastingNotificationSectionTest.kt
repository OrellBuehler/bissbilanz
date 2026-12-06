package com.bissbilanz.android.ui.screens

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ApplicationProvider
import com.bissbilanz.android.fasting.FastingNotificationPreferences
import com.bissbilanz.android.fasting.FastingNotifier
import com.bissbilanz.android.fasting.FastingSession
import com.bissbilanz.android.ui.openNotificationSettings
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = FastingNotificationSectionTest.TestApp::class)
class FastingNotificationSectionTest {
    class TestApp : Application()

    @get:Rule
    val composeTestRule = createAndroidComposeRule<ComponentActivity>()

    private val context: Context get() = ApplicationProvider.getApplicationContext()
    private val session = FastingSession(id = "fast-1", startedAtEpochMs = 0, targetHours = 16)
    private val allowed = FastingNotificationAccess(notificationsAllowed = true, promotionAllowed = true)
    private val toggle = "Show the running fast"
    private val blocked = "Notifications are off"
    private val showAgain = "Show again"
    private val minimized = "Notification is minimized"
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
        access: () -> FastingNotificationAccess = { allowed },
        onEnabledChange: (Boolean) -> Unit = {},
        onAccessChange: () -> Unit = {},
        onAllowNotifications: (Context) -> Unit = ::openNotificationSettings,
    ) {
        composeTestRule.setContent {
            BissbilanzTheme {
                FastingNotificationSection(session, onEnabledChange, onAccessChange, onAllowNotifications, readAccess = { access() })
            }
        }
    }

    private fun startedActivity() = shadowOf(context as Application).nextStartedActivity

    @Test
    fun theSwitchShowsTheSettingAndReportsChanges() {
        val changes = mutableListOf<Boolean>()
        show(onEnabledChange = { changes += it })

        composeTestRule.onNodeWithText(toggle).assertIsOn().performClick()

        assertEquals(listOf(false), changes)
        listOf(blocked, showAgain, minimized, liveUpdatesOff).forEach { composeTestRule.onNodeWithText(it).assertDoesNotExist() }
    }

    @Test
    fun switchedOffNoHintIsShown() {
        FastingNotificationPreferences(context).enabled = false
        show(access = { FastingNotificationAccess(notificationsAllowed = false, promotionAllowed = false, minimized = true) })

        composeTestRule.onNodeWithText(toggle).assertIsOff()
        listOf(blocked, minimized, liveUpdatesOff).forEach { composeTestRule.onNodeWithText(it).assertDoesNotExist() }
    }

    @Test
    fun blockedNotificationsAskToAllowThem() {
        var asked = 0
        show(
            access = { FastingNotificationAccess(notificationsAllowed = false, promotionAllowed = false) },
            onAllowNotifications = { asked++ },
        )

        composeTestRule.onNodeWithText(blocked).assertIsDisplayed().performClick()

        assertEquals(1, asked)
        composeTestRule.onNodeWithText(liveUpdatesOff).assertDoesNotExist()
    }

    @Test
    fun blockedNotificationsCanLeadToTheAppsNotificationSettings() {
        show(access = { FastingNotificationAccess(notificationsAllowed = false, promotionAllowed = true) })

        composeTestRule.onNodeWithText(blocked).performClick()

        assertEquals(Settings.ACTION_APP_NOTIFICATION_SETTINGS, startedActivity().action)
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
    fun aMinimizedChannelSaysWhyAndOpensTheChannelSettings() {
        show(access = { allowed.copy(minimized = true) })

        composeTestRule.onNodeWithText(minimized).assertIsDisplayed().performClick()

        val opened = startedActivity()
        assertEquals(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS, opened.action)
        assertEquals(FastingNotifier.CHANNEL_ID, opened.getStringExtra(Settings.EXTRA_CHANNEL_ID))
        assertEquals(context.packageName, opened.getStringExtra(Settings.EXTRA_APP_PACKAGE))
    }

    @Test
    fun liveUpdatesSwitchedOffLeadToTheSettings() {
        show(access = { allowed.copy(promotionAllowed = false) })

        composeTestRule.onNodeWithText(liveUpdatesOff).assertIsDisplayed().performClick()

        assertEquals(context.packageName, startedActivity().getStringExtra(Settings.EXTRA_APP_PACKAGE))
    }

    @Test
    fun comingBackWithChangedAccessReconcilesTheNotification() {
        var access = FastingNotificationAccess(notificationsAllowed = false, promotionAllowed = true)
        var changes = 0
        show(access = { access }, onAccessChange = { changes++ })
        composeTestRule.onNodeWithText(blocked).assertIsDisplayed()

        access = allowed
        returnToTheScreen()

        assertEquals(1, changes)
        composeTestRule.onNodeWithText(blocked).assertDoesNotExist()

        returnToTheScreen()

        assertEquals(1, changes)
    }

    private fun returnToTheScreen() {
        composeTestRule.activityRule.scenario.moveToState(Lifecycle.State.STARTED)
        composeTestRule.activityRule.scenario.moveToState(Lifecycle.State.RESUMED)
        composeTestRule.waitForIdle()
    }

    @Test
    fun theFastingChannelSwitchedOffCountsAsBlocked() {
        channel(NotificationManager.IMPORTANCE_NONE)

        assertFalse(readFastingNotificationAccess(context).notificationsAllowed)
        assertTrue(readFastingNotificationAccess(context).promotionAllowed)
    }

    @Test
    fun withPromotionTheSystemSwitchDecides() {
        assertFalse(readFastingNotificationAccess(context, promotes = true, canPostPromoted = { false }).promotionAllowed)
        assertTrue(readFastingNotificationAccess(context, promotes = true, canPostPromoted = { true }).promotionAllowed)
        assertTrue(readFastingNotificationAccess(context, promotes = false, canPostPromoted = { false }).promotionAllowed)
    }

    @Test
    fun aFailingPromotionCheckIsReportedAndCountsAsAllowed() {
        val reported = mutableListOf<Throwable>()

        val access =
            readFastingNotificationAccess(
                context,
                promotes = true,
                canPostPromoted = { throw IllegalStateException("no promotion service") },
                reportError = { reported += it },
            )

        assertTrue(access.promotionAllowed)
        assertEquals("no promotion service", reported.single().message)
    }

    @Test
    fun aMinimizedChannelOnlyMattersWherePromotionIsRequested() {
        channel(NotificationManager.IMPORTANCE_MIN)

        assertTrue(readFastingNotificationAccess(context, promotes = true, canPostPromoted = { true }).minimized)
        assertFalse(readFastingNotificationAccess(context, promotes = false).minimized)
        assertTrue(readFastingNotificationAccess(context).notificationsAllowed)
    }

    private fun channel(importance: Int) {
        context
            .getSystemService(NotificationManager::class.java)
            .createNotificationChannel(NotificationChannel(FastingNotifier.CHANNEL_ID, "Fasting", importance))
    }
}
