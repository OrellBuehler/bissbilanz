package com.bissbilanz.android.training

import android.Manifest
import android.app.AlarmManager
import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import androidx.core.app.NotificationCompat
import androidx.test.core.app.ApplicationProvider
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.MainActivity
import com.bissbilanz.api.generated.model.TrainingItem
import com.bissbilanz.repository.TrainingRepository
import com.bissbilanz.training.ExerciseInfo
import com.bissbilanz.training.ItemMode
import com.bissbilanz.training.TrainingCatalog
import com.bissbilanz.training.WorkoutEvent
import com.bissbilanz.training.newTrainingItem
import com.bissbilanz.training.nextSetId
import io.mockk.coEvery
import io.mockk.every
import io.mockk.mockk
import io.mockk.mockkObject
import io.mockk.unmockkObject
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowAlarmManager
import java.io.File
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Clock
import kotlin.time.Duration
import kotlin.time.Duration.Companion.seconds
import kotlin.time.Instant

/** The end of a rest reaches the user while the workout is not on the screen, and only then. */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class WorkoutAlertsTest {
    @get:Rule
    val folder = TemporaryFolder()

    private val app: Application get() = ApplicationProvider.getApplicationContext()
    private val start = Instant.parse("2026-11-30T17:00:00Z")
    private var now = start
    private val reporter =
        object : ErrorReporter {
            override fun captureException(e: Throwable): Unit = throw e
        }
    private val catalog =
        TrainingCatalog.parse(
            File("../../training-data/dist/catalog.json").readText(),
            File("../../training-data/dist/activities.json").readText(),
            File("../../training-data/dist/rules.json").readText(),
        )
    private val alerts by lazy { WorkoutAlerts(app) }

    @Before
    fun setUp() {
        mockkObject(Clock.System)
        every { Clock.System.now() } answers { now }
        shadowOf(app).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
        ShadowAlarmManager.setCanScheduleExactAlarms(true)
    }

    @After
    fun tearDown() = unmockkObject(Clock.System)

    private val notifications get() = shadowOf(app.getSystemService(NotificationManager::class.java))

    private fun posted(): Notification? = notifications.getNotification(WorkoutAlerts.NOTIFICATION_ID)

    private fun Notification.title() = extras.getCharSequence(NotificationCompat.EXTRA_TITLE).toString()

    private fun Notification.text() = extras.getCharSequence(NotificationCompat.EXTRA_TEXT).toString()

    /** Seconds from now until the alarm, null when none is set. */
    private fun alarmIn(): Duration? =
        shadowOf(app.getSystemService(AlarmManager::class.java))
            .scheduledAlarms
            .singleOrNull()
            ?.let { Instant.fromEpochMilliseconds(it.triggerAtMs) - now }

    private fun item(
        id: String,
        name: String,
        mode: String = ItemMode.REPS,
    ) = newTrainingItem(ExerciseInfo(id, name, "bodyweight", mode, restSec = 90), null, catalog.rules)

    private suspend fun TestScope.running(vararg items: TrainingItem): WorkoutStore {
        val store =
            WorkoutStore(
                file = WorkoutDraftFile(File(folder.root, "training"), Json { ignoreUnknownKeys = true }, reporter),
                repository = mockk<TrainingRepository>(relaxed = true) { coEvery { bodyWeightOn(any()) } returns 80.0 },
                assets = mockk { coEvery { catalog() } returns this@WorkoutAlertsTest.catalog },
                errorReporter = reporter,
                scope = backgroundScope,
                writer = StandardTestDispatcher(testScheduler),
                onChange = alerts::follow,
            )
        store.start(items = items.toList())
        return store
    }

    private fun WorkoutStore.closeNext() = assertTrue(dispatch(WorkoutEvent.Done(assertNotNull(workout.value?.nextSetId()))))

    @Test
    fun theAlarmFollowsTheRest() =
        runTest {
            val store = running(item("push-up", "Push-up"))
            assertNull(alarmIn())

            store.closeNext()
            assertEquals(90.seconds, alarmIn())
            store.dispatch(WorkoutEvent.ExtendRest(30))
            assertEquals(120.seconds, alarmIn())
            store.dispatch(WorkoutEvent.SkipRest)
            assertNull(alarmIn())

            store.closeNext()
            assertEquals(90.seconds, alarmIn())
            store.discard()
            assertNull(alarmIn())
        }

    @Test
    fun theEndOfARestNamesTheSetThatComesNext() =
        runTest {
            val store = running(item("push-up", "Push-up"))
            store.closeNext()

            now += 91.seconds
            alerts.announce(store)

            val notification = assertNotNull(posted())
            assertEquals("Rest is over", notification.title())
            assertEquals("Push-up · Set 2 of 3", notification.text())
            val intent = shadowOf(notification.contentIntent).savedIntent
            assertEquals("training/workout", intent.getStringExtra(MainActivity.EXTRA_NAVIGATE_TO))
            assertNull(store.workout.value?.rest)

            alerts.watched = true
            assertNull(posted())
        }

    @Test
    fun aTimedSetEndsAndItsRestIsAnnouncedToo() =
        runTest {
            val store = running(item("plank", "Plank", ItemMode.SECONDS))
            store.dispatch(WorkoutEvent.StartHold(assertNotNull(store.workout.value?.nextSetId())))
            val hold = assertNotNull(alarmIn())

            now += hold
            alerts.announce(store)

            assertEquals("Time is up", assertNotNull(posted()).title())
            assertEquals("Plank · Set 1 of 3", posted()?.text())
            assertEquals(90.seconds, alarmIn())

            now += 90.seconds
            alerts.announce(store)
            assertEquals("Rest is over", posted()?.title())
        }

    @Test
    fun nothingIsSaidOnTheScreenBeforeTheEndOrAfterTheWorkout() =
        runTest {
            val store = running(item("push-up", "Push-up"))
            store.closeNext()

            alerts.announce(store)
            assertNull(posted())

            now += 91.seconds
            alerts.watched = true
            alerts.announce(store)
            assertNull(posted())

            alerts.watched = false
            store.discard()
            alerts.announce(store)
            assertNull(posted())
        }

    @Test
    fun whatIsMissingIsNamedInItsOrder() {
        assertNull(alerts.gap())
        ShadowAlarmManager.setCanScheduleExactAlarms(false)
        assertEquals(WorkoutAlerts.Gap.EXACT_ALARMS, alerts.gap())
        notifications.setNotificationsEnabled(false)
        assertEquals(WorkoutAlerts.Gap.NOTIFICATIONS, alerts.gap())
    }
}
