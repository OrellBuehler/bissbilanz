package com.bissbilanz.android.fasting

import android.app.AlarmManager
import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import androidx.test.core.app.ApplicationProvider
import androidx.work.Configuration
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.reminders.BootAndTimeChangeReceiver
import kotlinx.serialization.json.Json
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.koin.core.context.startKoin
import org.koin.core.context.stopKoin
import org.koin.dsl.module
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Clock
import kotlin.time.Duration.Companion.hours

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = FastingLiveUpdateReceiverTest.TestApp::class)
class FastingLiveUpdateReceiverTest {
    class TestApp :
        Application(),
        Configuration.Provider {
        override val workManagerConfiguration: Configuration
            get() =
                Configuration
                    .Builder()
                    .setExecutor {}
                    .setTaskExecutor {}
                    .build()
    }

    private val context: Context get() = ApplicationProvider.getApplicationContext()
    private val reported = mutableListOf<Throwable>()
    private val store get() = FastingSessionStore(context, Json)
    private val session =
        FastingSession(id = "fast-1", startedAtEpochMs = (Clock.System.now() - 13.hours).toEpochMilliseconds(), targetHours = 16)

    @Before
    fun setUp() {
        listOf("fasting", "fasting_notification").forEach {
            context
                .getSharedPreferences(it, Context.MODE_PRIVATE)
                .edit()
                .clear()
                .commit()
        }
        startKoin {
            modules(
                module {
                    single { FastingSessionStore(context, Json) }
                    single<ErrorReporter> {
                        object : ErrorReporter {
                            override fun captureException(e: Throwable) {
                                reported += e
                            }
                        }
                    }
                },
            )
        }
    }

    @After
    fun tearDown() {
        stopKoin()
        assertTrue(reported.isEmpty(), "reported: $reported")
    }

    private fun posted(): Notification? =
        shadowOf(context.getSystemService(NotificationManager::class.java)).getNotification(FastingNotifier.NOTIFICATION_ID)

    private fun refreshes() = shadowOf(context.getSystemService(AlarmManager::class.java)).scheduledAlarms

    private fun receive(
        action: String,
        sessionId: String? = null,
    ) {
        val intent = Intent(action)
        if (sessionId != null) intent.putExtra(FastingLiveUpdateReceiver.EXTRA_SESSION_ID, sessionId)
        FastingLiveUpdateReceiver().onReceive(context, intent)
    }

    @Test
    fun aRefreshRedrawsTheRunningFastAndArmsTheNextOne() {
        store.saveCurrent(session)

        receive(FastingLiveUpdateReceiver.ACTION_REFRESH)

        assertNotNull(posted())
        assertEquals(1, refreshes().size)
    }

    @Test
    fun aRefreshAfterTheFastEndedClearsTheNotification() {
        FastingNotifier.show(context, session)

        receive(FastingLiveUpdateReceiver.ACTION_REFRESH)

        assertNull(posted())
        assertTrue(refreshes().isEmpty())
    }

    @Test
    fun aDismissalIsRememberedForThatFastAndStopsTheRefreshes() {
        store.saveCurrent(session)
        FastingNotifier.show(context, session)

        receive(FastingLiveUpdateReceiver.ACTION_DISMISSED, "fast-1")

        assertEquals("fast-1", FastingNotificationPreferences(context).dismissedSessionId)
        assertTrue(refreshes().isEmpty())
    }

    @Test
    fun aSwipeThatColdStartsTheAppLeavesNothingPosted() {
        store.saveCurrent(session)
        FastingNotifier.show(context, session)

        receive(FastingLiveUpdateReceiver.ACTION_REFRESH)
        receive(FastingLiveUpdateReceiver.ACTION_DISMISSED, "fast-1")

        assertNull(posted())
        assertTrue(refreshes().isEmpty())

        receive(FastingLiveUpdateReceiver.ACTION_REFRESH)
        BootAndTimeChangeReceiver().onReceive(context, Intent(Intent.ACTION_BOOT_COMPLETED))

        assertNull(posted())
        assertTrue(refreshes().isEmpty())
    }

    @Test
    fun endFastWithoutARunningFastTakesAStaleNotificationDown() {
        FastingNotifier.show(context, session)

        EndFastReceiver().onReceive(context, Intent())

        assertNull(posted())
        assertTrue(refreshes().isEmpty())
    }

    @Test
    fun aRebootPostsTheRunningFastAgain() {
        store.saveCurrent(session)

        BootAndTimeChangeReceiver().onReceive(context, Intent(Intent.ACTION_BOOT_COMPLETED))

        assertNotNull(posted())
        assertEquals(1, refreshes().size)
    }

    @Test
    fun aRebootRespectsADismissal() {
        store.saveCurrent(session)
        FastingNotifier.onDismissed(context, "fast-1")

        BootAndTimeChangeReceiver().onReceive(context, Intent(Intent.ACTION_BOOT_COMPLETED))

        assertNull(posted())
    }
}
