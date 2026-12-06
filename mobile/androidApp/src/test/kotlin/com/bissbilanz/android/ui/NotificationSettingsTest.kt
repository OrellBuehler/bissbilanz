package com.bissbilanz.android.ui

import android.app.Application
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.ResolveInfo
import android.os.Build
import android.provider.Settings
import androidx.test.core.app.ApplicationProvider
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import kotlin.test.assertEquals

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = NotificationSettingsTest.TestApp::class)
class NotificationSettingsTest {
    class TestApp : Application()

    private val context: Context get() = ApplicationProvider.getApplicationContext()
    private val app get() = shadowOf(context as Application)

    @Before
    fun setUp() {
        app.checkActivities(true)
        settingsPage(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
    }

    private fun settingsPage(action: String) {
        val info = ResolveInfo()
        info.activityInfo =
            ActivityInfo().apply {
                packageName = "com.android.settings"
                name = action
            }
        shadowOf(context.packageManager).addResolveInfoForIntent(Intent(action), info)
    }

    @Test
    fun onAndroid16TheLiveUpdatesSwitchOpens() {
        settingsPage(Settings.ACTION_APP_NOTIFICATION_PROMOTION_SETTINGS)

        openPromotedNotificationSettings(context, Build.VERSION_CODES.BAKLAVA)

        val opened = app.nextStartedActivity
        assertEquals(Settings.ACTION_APP_NOTIFICATION_PROMOTION_SETTINGS, opened.action)
        assertEquals(context.packageName, opened.getStringExtra(Settings.EXTRA_APP_PACKAGE))
    }

    @Test
    fun withoutTheLiveUpdatesPageTheNotificationSettingsOpen() {
        openPromotedNotificationSettings(context, Build.VERSION_CODES.BAKLAVA)

        val opened = app.nextStartedActivity
        assertEquals(Settings.ACTION_APP_NOTIFICATION_SETTINGS, opened.action)
        assertEquals(context.packageName, opened.getStringExtra(Settings.EXTRA_APP_PACKAGE))
    }

    @Test
    fun belowAndroid16TheNotificationSettingsOpen() {
        settingsPage(Settings.ACTION_APP_NOTIFICATION_PROMOTION_SETTINGS)

        openPromotedNotificationSettings(context, Build.VERSION_CODES.VANILLA_ICE_CREAM)

        assertEquals(Settings.ACTION_APP_NOTIFICATION_SETTINGS, app.nextStartedActivity.action)
    }
}
