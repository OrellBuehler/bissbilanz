package com.bissbilanz.android.fasting

import android.Manifest
import android.app.AlarmManager
import android.app.Application
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.pm.PackageManager
import androidx.core.app.NotificationCompat
import androidx.test.core.app.ApplicationProvider
import com.bissbilanz.android.MainActivity
import kotlinx.serialization.json.Json
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Instant
import java.util.TimeZone as JavaTimeZone

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = FastingNotifierTest.TestApp::class)
class FastingNotifierTest {
    class TestApp : Application()

    private val context: Context get() = ApplicationProvider.getApplicationContext()
    private val start = Instant.parse("2026-11-30T05:48:00Z")
    private val session = FastingSession(id = "fast-1", startedAtEpochMs = start.toEpochMilliseconds(), targetHours = 16)
    private val running = start + 13.hours + 42.minutes
    private val reached = start + 16.hours + 5.minutes
    private val zone = JavaTimeZone.getDefault()

    @Before
    fun setUp() {
        JavaTimeZone.setDefault(JavaTimeZone.getTimeZone("Europe/Zurich"))
        listOf("fasting", "fasting_notification").forEach {
            context
                .getSharedPreferences(it, Context.MODE_PRIVATE)
                .edit()
                .clear()
                .commit()
        }
        shadowOf(context as Application).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
    }

    @After
    fun tearDown() {
        FastingNotifier.suppressed = false
        JavaTimeZone.setDefault(zone)
    }

    private val notificationManager get() = shadowOf(context.getSystemService(NotificationManager::class.java))

    private val alarms get() = shadowOf(context.getSystemService(AlarmManager::class.java)).scheduledAlarms

    private fun posted(): Notification? = notificationManager.getNotification(FastingNotifier.NOTIFICATION_ID)

    private fun Notification.title() = extras.getCharSequence(NotificationCompat.EXTRA_TITLE).toString()

    private fun Notification.text() = extras.getCharSequence(NotificationCompat.EXTRA_TEXT).toString()

    @Test
    fun aRunningFastShowsItsTargetEndAndProgress() {
        FastingNotifier.show(context, session, running)

        val notification = assertNotNull(posted())
        assertEquals("Fasting in progress", notification.title())
        assertEquals("16h target · ends at 22:48", notification.text())
        assertTrue(NotificationCompat.Style.extractStyleFromNotification(notification) is NotificationCompat.ProgressStyle)
        assertEquals(85, notification.extras.getInt(Notification.EXTRA_PROGRESS))
        assertEquals(FastingNotifier.CHANNEL_ID, notification.channelId)
    }

    @Test
    fun theElapsedChronometerDrivesTheChip() {
        val notification = FastingNotifier.build(context, session, running)

        assertEquals(start.toEpochMilliseconds(), notification.`when`)
        assertTrue(notification.extras.getBoolean(Notification.EXTRA_SHOW_CHRONOMETER))
        assertFalse(notification.extras.getBoolean(Notification.EXTRA_CHRONOMETER_COUNT_DOWN))
        assertNull(NotificationCompat.getShortCriticalText(notification))
    }

    @Test
    fun aFastPastItsTargetSaysSoAndFillsTheBar() {
        val notification = FastingNotifier.build(context, session, reached)

        assertEquals("Fasting target reached", notification.title())
        assertEquals("16h target · reached at 22:48", notification.text())
        assertEquals(100, notification.extras.getInt(Notification.EXTRA_PROGRESS))
    }

    @Test
    fun anEndOnAnotherDayCarriesItsDate() {
        val overnight = session.copy(targetHours = 36)

        assertEquals("36h target · ends on 12/1 at 18:48", FastingNotifier.build(context, overnight, running).text())
    }

    @Test
    @Config(qualifiers = "de")
    fun inGermanTheTextSaysWhenTheFastEnds() {
        assertEquals("16 h Ziel · endet um 22:48", FastingNotifier.build(context, session, running).text())
        assertEquals("16 h Ziel · erreicht um 22:48", FastingNotifier.build(context, session, reached).text())
        assertEquals("36 h Ziel · endet am 1.12. um 18:48", FastingNotifier.build(context, session.copy(targetHours = 36), running).text())
    }

    @Test
    fun whereSupportedPromotionIsRequestedAndTheNotificationMeetsItsRules() {
        val notification = FastingNotifier.build(context, session, running, promote = true)

        assertTrue(NotificationCompat.isRequestPromotedOngoing(notification))
        assertTrue(notification.flags and Notification.FLAG_ONGOING_EVENT != 0)
        assertFalse(notification.extras.getBoolean(Notification.EXTRA_COLORIZED))
        assertNull(notification.contentView)
        assertNull(notification.bigContentView)
        assertTrue(notification.flags and Notification.FLAG_GROUP_SUMMARY == 0)
        assertTrue(notification.title().isNotBlank())
        assertTrue(NotificationCompat.Style.extractStyleFromNotification(notification) is NotificationCompat.ProgressStyle)
    }

    @Test
    fun belowAndroid16Qpr2PromotionIsNotRequested() {
        assertFalse(FastingLiveUpdate.requestsPromotion())
        assertFalse(NotificationCompat.isRequestPromotedOngoing(FastingNotifier.build(context, session, running)))
    }

    @Test
    @Config(sdk = [31])
    fun belowAndroid16TheSameContentIsAPlainOngoingProgressNotification() {
        FastingNotifier.show(context, session, running)

        val notification = assertNotNull(posted())
        assertFalse(NotificationCompat.isRequestPromotedOngoing(notification))
        assertTrue(notification.flags and Notification.FLAG_ONGOING_EVENT != 0)
        assertEquals("16h target · ends at 22:48", notification.text())
        assertEquals(100, notification.extras.getInt(Notification.EXTRA_PROGRESS_MAX))
        assertEquals(85, notification.extras.getInt(Notification.EXTRA_PROGRESS))
        assertTrue(notification.extras.getBoolean(Notification.EXTRA_SHOW_CHRONOMETER))
    }

    @Test
    fun tappingOpensTheFastingScreenAndTheActionEndsTheFast() {
        val notification = FastingNotifier.build(context, session, running)

        val open = shadowOf(notification.contentIntent).savedIntent
        assertEquals("fasting", open.getStringExtra(MainActivity.EXTRA_NAVIGATE_TO))
        assertEquals(
            "End fast",
            notification.actions
                .single()
                .title
                .toString(),
        )
        assertEquals(
            EndFastReceiver::class.java.name,
            shadowOf(notification.actions.single().actionIntent).savedIntent.component?.className,
        )
        val dismissed = shadowOf(notification.deleteIntent).savedIntent
        assertEquals(FastingLiveUpdateReceiver.ACTION_DISMISSED, dismissed.action)
        assertEquals("fast-1", dismissed.getStringExtra(FastingLiveUpdateReceiver.EXTRA_SESSION_ID))
    }

    @Test
    fun showingArmsAQuietRefreshForTheNextStep() {
        FastingNotifier.show(context, session, running)

        val alarm = alarms.single()
        assertEquals(AlarmManager.RTC, alarm.type)
        assertEquals((start + 14.hours).toEpochMilliseconds(), alarm.triggerAtTime)
        assertEquals(10.minutes.inWholeMilliseconds, alarm.windowLengthMs)
        assertEquals(FastingLiveUpdateReceiver.ACTION_REFRESH, shadowOf(alarm.operation).savedIntent.action)
    }

    @Test
    fun onceTheTargetIsReachedOnlyTheMidnightRedrawIsArmed() {
        FastingNotifier.show(context, session, running)
        FastingNotifier.show(context, session, reached)

        assertNotNull(posted())
        assertEquals(Instant.parse("2026-11-30T23:00:00Z").toEpochMilliseconds(), alarms.single().triggerAtTime)

        FastingNotifier.show(context, session, Instant.parse("2026-11-30T23:00:00Z"))

        assertEquals("16h target · reached on 11/30 at 22:48", posted()?.text())
        assertTrue(alarms.isEmpty())
    }

    @Test
    fun clearingRemovesTheNotificationAndItsRefresh() {
        FastingNotifier.show(context, session, running)

        FastingNotifier.clear(context)

        assertNull(posted())
        assertTrue(alarms.isEmpty())
    }

    @Test
    fun clearingWithNothingArmedLeavesNoAlarm() {
        FastingNotifier.clear(context)

        assertTrue(alarms.isEmpty())
    }

    @Test
    fun switchedOffNothingIsPosted() {
        FastingNotificationPreferences(context).enabled = false

        FastingNotifier.show(context, session, running)

        assertNull(posted())
        assertTrue(alarms.isEmpty())
    }

    @Test
    fun aDismissalTakesTheNotificationDownAndKeepsItDownForThatFastOnly() {
        FastingNotifier.show(context, session, running)

        FastingNotifier.onDismissed(context, "fast-1")

        assertNull(posted())
        assertTrue(alarms.isEmpty())

        FastingNotifier.show(context, session, running + 30.minutes)

        assertNull(posted())
        assertTrue(alarms.isEmpty())

        FastingNotifier.show(context, session.copy(id = "fast-2"), running)

        assertNotNull(posted())
    }

    @Test
    fun withoutTheNotificationPermissionNothingIsPosted() {
        shadowOf(context as Application).denyPermissions(Manifest.permission.POST_NOTIFICATIONS)

        FastingNotifier.show(context, session, running)

        assertNull(posted())
        assertTrue(alarms.isEmpty())
    }

    @Test
    fun withNotificationsBlockedNothingIsPostedOrArmed() {
        notificationManager.setNotificationsEnabled(false)

        FastingNotifier.show(context, session, running)

        assertNull(posted())
        assertTrue(alarms.isEmpty())
    }

    @Test
    fun withTheFastingChannelSwitchedOffNothingIsPostedOrArmed() {
        context
            .getSystemService(NotificationManager::class.java)
            .createNotificationChannel(NotificationChannel(FastingNotifier.CHANNEL_ID, "Fasting", NotificationManager.IMPORTANCE_NONE))

        FastingNotifier.show(context, session, running)

        assertNull(posted())
        assertTrue(alarms.isEmpty())
    }

    @Test
    fun theChannelStaysAboveMinimizedSoTheNotificationCanBePromoted() {
        FastingNotifier.show(context, session, running)

        val channel =
            assertNotNull(context.getSystemService(NotificationManager::class.java).getNotificationChannel(FastingNotifier.CHANNEL_ID))
        assertTrue(channel.importance > NotificationManager.IMPORTANCE_MIN)
    }

    @Test
    fun theManifestDeclaresThePromotedNotificationsPermission() {
        @Suppress("DEPRECATION")
        val info = context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_PERMISSIONS)

        assertTrue(Manifest.permission.POST_PROMOTED_NOTIFICATIONS in info.requestedPermissions.orEmpty())
    }

    @Test
    fun theStoreScreenshotModePostsNothing() {
        FastingNotifier.suppressed = true

        FastingNotifier.show(context, session, running)

        assertNull(posted())
        assertTrue(alarms.isEmpty())
    }

    @Test
    fun restoringPostsTheStoredFastOrClearsWhenThereIsNone() {
        val store = FastingSessionStore(context, Json)
        FastingNotifier.show(context, session, running)

        FastingNotifier.restore(context, store)

        assertNull(posted())

        store.saveCurrent(session)
        FastingNotifier.restore(context, store)

        assertNotNull(posted())
    }
}
