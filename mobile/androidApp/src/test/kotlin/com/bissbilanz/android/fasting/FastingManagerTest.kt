package com.bissbilanz.android.fasting

import android.app.AlarmManager
import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import android.content.Context
import androidx.core.app.NotificationCompat
import androidx.test.core.app.ApplicationProvider
import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.sync.QueuedRequest
import com.bissbilanz.sync.SyncOperation
import com.bissbilanz.sync.SyncQueue
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Clock
import kotlin.time.Duration.Companion.days
import kotlin.time.Duration.Companion.hours
import com.bissbilanz.api.generated.model.FastingSession as ServerFastingSession

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = FastingManagerTest.TestApp::class)
class FastingManagerTest {
    class TestApp : Application()

    private val json = Json { ignoreUnknownKeys = true }
    private val context: Context get() = ApplicationProvider.getApplicationContext()

    private fun manager(
        api: BissbilanzApi,
        appModeManager: AppModeManager,
        syncQueue: SyncQueue = mockk<SyncQueue>(relaxed = true).also { coEvery { it.all() } returns emptyList() },
    ): FastingManager {
        // A fresh prefs slate per test: FastingSessionStore is SharedPreferences-backed
        // and Robolectric's app context persists across tests in the same class.
        listOf("fasting", "fasting_notification").forEach {
            context
                .getSharedPreferences(it, Context.MODE_PRIVATE)
                .edit()
                .clear()
                .commit()
        }
        return FastingManager(
            context,
            FastingSessionStore(context, json),
            mockk<EntryRepository>(relaxed = true),
            mockk<ErrorReporter>(relaxed = true),
            syncQueue,
            json,
            api,
            appModeManager,
        )
    }

    private fun serverSession(
        id: String,
        targetHours: Int = 8,
    ) = ServerFastingSession(
        id = id,
        userId = "user-1",
        startedAt = "2024-01-15T08:00:00Z",
        endedAt = "2024-01-15T16:00:00Z",
        targetHours = targetHours,
    )

    @Test
    fun refreshMergesServerFastsIntoHistory() =
        runTest {
            val api = mockk<BissbilanzApi>()
            coEvery { api.getFastingSessions(limit = any(), from = any(), to = any()) } returns
                listOf(serverSession("server-1"))
            val appModeManager = mockk<AppModeManager> { every { isLocal } returns false }
            val fastingManager = manager(api, appModeManager)

            fastingManager.refresh()

            val history = fastingManager.history.value
            assertEquals(1, history.size)
            assertEquals("server-1", history.first().id)
            assertEquals(8, history.first().targetHours)
        }

    @Test
    fun refreshInLocalModeSkipsServerPull() =
        runTest {
            val api = mockk<BissbilanzApi>()
            val appModeManager = mockk<AppModeManager> { every { isLocal } returns true }
            val fastingManager = manager(api, appModeManager)

            fastingManager.refresh()

            assertTrue(fastingManager.history.value.isEmpty())
            coVerify(exactly = 0) { api.getFastingSessions(any(), any(), any()) }
        }

    @Test
    fun refreshSkipsFastWithAnUnuploadedSyncOperation() =
        runTest {
            val api = mockk<BissbilanzApi>()
            coEvery { api.getFastingSessions(limit = any(), from = any(), to = any()) } returns
                listOf(serverSession("pending-1"))
            val appModeManager = mockk<AppModeManager> { every { isLocal } returns false }
            val queued =
                QueuedRequest(
                    id = 1,
                    operation = SyncOperation.UpsertFast("pending-1", "{}"),
                    createdAt = 0,
                    retryCount = 0,
                    idempotencyKey = "key",
                    clientEditedAt = "2024-01-15T00:00:00Z",
                    nextAttemptAt = 0,
                )
            val syncQueue = mockk<SyncQueue>(relaxed = true)
            coEvery { syncQueue.all() } returns listOf(queued)
            val fastingManager = manager(api, appModeManager, syncQueue)

            fastingManager.refresh()

            // The pending local fast is not clobbered by the (potentially stale) server copy.
            assertTrue(fastingManager.history.value.isEmpty())
        }

    @Test
    fun refreshNeverOverwritesTheRunningFast() =
        runTest {
            val api = mockk<BissbilanzApi>()
            val appModeManager = mockk<AppModeManager> { every { isLocal } returns false }
            val syncQueue = mockk<SyncQueue>(relaxed = true)
            coEvery { syncQueue.all() } returns emptyList()
            val fastingManager = manager(api, appModeManager, syncQueue)
            fastingManager.start(targetHours = 16)
            val runningId = checkNotNull(fastingManager.session.value).id
            coEvery { api.getFastingSessions(limit = any(), from = any(), to = any()) } returns
                listOf(serverSession(runningId))

            fastingManager.refresh()

            assertEquals(runningId, fastingManager.session.value?.id)
            assertTrue(fastingManager.history.value.none { it.id == runningId })
        }

    private fun localFast(
        id: String,
        daysAgo: Int,
    ): FastingSession {
        val start = Clock.System.now() - daysAgo.days
        return FastingSession(
            id = id,
            startedAtEpochMs = start.toEpochMilliseconds(),
            targetHours = 16,
            endedAtEpochMs = (start + 16.hours).toEpochMilliseconds(),
        )
    }

    @Test
    fun aHistoryRefreshDropsOnlyNamedFastsTheServerNoLongerHas() =
        runTest {
            val api = mockk<BissbilanzApi>()
            coEvery { api.getFastingSessions(limit = any(), from = any(), to = any()) } returns emptyList()
            val appModeManager = mockk<AppModeManager> { every { isLocal } returns false }
            val fastingManager = manager(api, appModeManager)
            val store = FastingSessionStore(context, json)
            listOf(localFast("deleted", 2), localFast("untouched", 3), localFast("old", 120)).forEach(store::appendToHistory)

            fastingManager.refreshHistory(setOf("deleted", "old"))

            assertEquals(listOf("untouched", "old"), fastingManager.history.value.map { it.id })
        }

    @Test
    fun aHistoryRefreshLeavesTheRunningFastAndItsQueuedEditsAlone() =
        runTest {
            val api = mockk<BissbilanzApi>()
            coEvery { api.getFastingSessions(limit = any(), from = any(), to = any()) } returns emptyList()
            val appModeManager = mockk<AppModeManager> { every { isLocal } returns false }
            val queued =
                QueuedRequest(
                    id = 1,
                    operation = SyncOperation.UpsertFast("queued", "{}"),
                    createdAt = 0,
                    retryCount = 0,
                    idempotencyKey = "key",
                    clientEditedAt = "2024-01-15T00:00:00Z",
                    nextAttemptAt = 0,
                )
            val syncQueue = mockk<SyncQueue>(relaxed = true)
            coEvery { syncQueue.all() } returns listOf(queued)
            val fastingManager = manager(api, appModeManager, syncQueue)
            FastingSessionStore(context, json).appendToHistory(localFast("queued", 1))
            fastingManager.start(targetHours = 16)
            val running = fastingManager.session.value

            fastingManager.refreshHistory(setOf("queued", running!!.id))

            assertEquals(running, fastingManager.session.value)
            assertEquals(listOf("queued"), fastingManager.history.value.map { it.id })
        }

    private fun posted(): Notification? =
        shadowOf(context.getSystemService(NotificationManager::class.java)).getNotification(FastingNotifier.NOTIFICATION_ID)

    private fun refreshes() = shadowOf(context.getSystemService(AlarmManager::class.java)).scheduledAlarms

    private fun localManager() = manager(mockk<BissbilanzApi>(), mockk<AppModeManager> { every { isLocal } returns true })

    @Test
    fun startingAFastPostsItsNotificationAndArmsTheNextRefresh() {
        val fastingManager = localManager()

        fastingManager.start(targetHours = 16)

        assertEquals("Fasting in progress", assertNotNull(posted()).extras.getCharSequence(NotificationCompat.EXTRA_TITLE).toString())
        assertEquals(1, refreshes().size)
    }

    @Test
    fun loweringTheTargetBelowTheElapsedTimeShowsItReachedAndStopsRefreshing() {
        val fastingManager = localManager()
        fastingManager.start(targetHours = 36, startedAt = Clock.System.now() - 30.hours)

        fastingManager.changeTarget(4)

        val notification = assertNotNull(posted())
        assertEquals("Fasting target reached", notification.extras.getCharSequence(NotificationCompat.EXTRA_TITLE).toString())
        assertEquals(100, notification.extras.getInt(Notification.EXTRA_PROGRESS))
        assertTrue(refreshes().isEmpty())
    }

    @Test
    fun endingTheFastRemovesTheNotificationAndItsRefresh() =
        runTest {
            val fastingManager = localManager()
            fastingManager.start(targetHours = 16)

            fastingManager.stop()

            assertNull(posted())
            assertTrue(refreshes().isEmpty())
        }

    @Test
    fun discardingTheFastRemovesTheNotification() {
        val fastingManager = localManager()
        fastingManager.start(targetHours = 16)

        fastingManager.discard()

        assertNull(posted())
        assertTrue(refreshes().isEmpty())
    }

    @Test
    fun aFastEndedOutsideTheManagerIsClearedOnReconcile() {
        val fastingManager = localManager()
        fastingManager.start(targetHours = 16)

        FastingSessionStore(context, json).clearCurrent()
        fastingManager.reconcileLocal()

        assertNull(fastingManager.session.value)
        assertNull(posted())
        assertTrue(refreshes().isEmpty())
    }

    @Test
    fun aServerRefreshListingTheRunningFastLeavesItsNotification() =
        runTest {
            val api = mockk<BissbilanzApi>()
            val fastingManager = manager(api, mockk<AppModeManager> { every { isLocal } returns false })
            fastingManager.start(targetHours = 16)
            val runningId = checkNotNull(fastingManager.session.value).id
            coEvery { api.getFastingSessions(limit = any(), from = any(), to = any()) } returns listOf(serverSession(runningId))

            fastingManager.refresh()
            fastingManager.refreshHistory(setOf(runningId))

            assertNotNull(posted())
            assertEquals(1, refreshes().size)
        }

    @Test
    fun switchingTheNotificationOffClearsItAndOnBringsItBackAfterADismissal() {
        val fastingManager = localManager()
        fastingManager.start(targetHours = 16)
        val runningId = checkNotNull(fastingManager.session.value).id

        fastingManager.setNotificationEnabled(false)

        assertNull(posted())

        FastingNotifier.onDismissed(context, runningId)
        fastingManager.setNotificationEnabled(true)

        assertNotNull(posted())
        assertNull(FastingNotificationPreferences(context).dismissedSessionId)
    }

    @Test
    fun aDismissedNotificationStaysAwayWhenTheScreenReconciles() {
        val fastingManager = localManager()
        fastingManager.start(targetHours = 16)
        FastingNotifier.onDismissed(context, checkNotNull(fastingManager.session.value).id)

        fastingManager.reconcileLocal()
        fastingManager.changeTarget(18)

        assertNull(posted())
        assertTrue(refreshes().isEmpty())
    }

    @Test
    fun wipingTakesTheFastsAndTheirNotificationWithTheAccountsData() =
        runTest {
            val fastingManager = localManager()
            fastingManager.start(targetHours = 16)
            fastingManager.stop()
            fastingManager.start(targetHours = 16)
            FastingNotificationPreferences(context).dismissedSessionId = "fast-0"
            val store = FastingSessionStore(context, json)

            fastingManager.wipe()

            assertNull(fastingManager.session.value)
            assertTrue(fastingManager.history.value.isEmpty())
            assertNull(store.loadCurrent())
            assertTrue(store.loadHistory().isEmpty())
            assertNull(FastingNotificationPreferences(context).dismissedSessionId)
            assertNull(posted())
            assertTrue(refreshes().isEmpty())

            FastingNotifier.restore(context, store)

            assertNull(posted())
        }
}
