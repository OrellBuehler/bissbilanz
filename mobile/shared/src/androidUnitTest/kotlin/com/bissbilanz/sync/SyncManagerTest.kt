package com.bissbilanz.sync

import app.cash.sqldelight.driver.jdbc.sqlite.JdbcSqliteDriver
import com.bissbilanz.api.ApiException
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.UnauthorizedException
import com.bissbilanz.api.generated.model.DayProperties
import com.bissbilanz.api.generated.model.DayPropertiesSet
import com.bissbilanz.api.generated.model.EntryCreate
import com.bissbilanz.api.generated.model.EntryUpdate
import com.bissbilanz.api.generated.model.FoodCreate
import com.bissbilanz.api.generated.model.RecipeCreate
import com.bissbilanz.api.generated.model.RecipeDetail
import com.bissbilanz.api.generated.model.RecipeIngredient
import com.bissbilanz.api.generated.model.RecipeIngredientInput
import com.bissbilanz.api.generated.model.RecipeLabelsSetResponse
import com.bissbilanz.api.generated.model.ServingUnit
import com.bissbilanz.api.generated.model.Supplement
import com.bissbilanz.api.generated.model.SupplementCreate
import com.bissbilanz.api.generated.model.WeightCreate
import com.bissbilanz.api.generated.model.WeightEntry
import com.bissbilanz.api.generated.model.WeightUpdate
import com.bissbilanz.cache.BissbilanzDatabase
import com.bissbilanz.mode.AppMode
import com.bissbilanz.model.Entry
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.TrainingRepository
import com.bissbilanz.test.NoopErrorReporter
import com.bissbilanz.test.TestFixtures
import com.bissbilanz.test.appModeManager
import com.bissbilanz.test.inMemoryUserDataDatabase
import com.bissbilanz.training.TrainingKind
import com.bissbilanz.userdata.UserDataDatabase
import com.bissbilanz.util.EntryField
import io.ktor.client.statement.HttpResponse
import io.ktor.http.headersOf
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import io.mockk.slot
import io.mockk.spyk
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.SerializationException
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.IOException
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Clock

class SyncManagerTest {
    private lateinit var api: BissbilanzApi
    private lateinit var db: BissbilanzDatabase
    private lateinit var userDb: UserDataDatabase
    private lateinit var syncQueue: SyncQueue
    private lateinit var connectivityProvider: ConnectivityProvider
    private lateinit var manager: SyncManager
    private val json = Json { ignoreUnknownKeys = true }
    private val isOnline = MutableStateFlow(true)

    @BeforeTest
    fun setup() {
        api = mockk()
        val driver = JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY)
        BissbilanzDatabase.Schema.create(driver)
        db = BissbilanzDatabase(driver)
        userDb = inMemoryUserDataDatabase()
        syncQueue = SyncQueue(db, json, appModeManager())
        connectivityProvider = mockk()
        every { connectivityProvider.isOnline } returns isOnline
        manager = SyncManager(syncQueue, connectivityProvider, api, userDb, json, NoopErrorReporter(), appModeManager())
    }

    @Test
    fun syncDrainsQueueAndExecutesEachOperation() =
        runTest {
            syncQueue.enqueue(SyncOperation.CreateFood(json.encodeToString(foodCreate()), localId = "temp_1"))
            syncQueue.enqueue(SyncOperation.DeleteEntry("e1"))
            coEvery { api.createFood(any(), any(), any()) } returns TestFixtures.food()
            coEvery { api.deleteEntry("e1", any(), any()) } returns Unit

            val synced = manager.syncPendingQueue()

            assertEquals(2, synced)
            assertEquals(0, syncQueue.pendingCount())
            coVerify { api.createFood(match { it.name == "Rice" }, any(), any()) }
            coVerify { api.deleteEntry("e1", any(), any()) }
            assertTrue(
                manager.state.value.errors
                    .isEmpty(),
            )
        }

    @Test
    fun syncDrainsBeyondOnePageWithinASingleCall() =
        runTest {
            // The queue page size is 50: a backlog of 60 due items must drain fully in
            // one syncPendingQueue() call instead of stranding the last 10 until the
            // next write or connectivity flip.
            repeat(60) { i -> syncQueue.enqueue(SyncOperation.DeleteEntry("e$i")) }
            coEvery { api.deleteEntry(any(), any(), any()) } returns Unit

            val synced = manager.syncPendingQueue()

            assertEquals(60, synced)
            assertEquals(0, syncQueue.pendingCount())
            coVerify(exactly = 60) { api.deleteEntry(any(), any(), any()) }
        }

    @Test
    fun aWorkoutReplacedWhileItsOldVersionWasOnTheWayIsSentAgain() =
        runTest {
            syncQueue.enqueueDocument(SyncOperation.UpsertTraining(TrainingKind.SESSION, "w1", "old"))
            coEvery { api.putTraining(any(), any(), any(), any(), any()) } coAnswers {
                if (thirdArg<String>() == "old") {
                    syncQueue.enqueueDocument(SyncOperation.UpsertTraining(TrainingKind.SESSION, "w1", "new"))
                }
            }

            manager.syncPendingQueue()
            manager.syncPendingQueue()

            coVerify(exactly = 1) { api.putTraining(TrainingKind.SESSION, "w1", "old", any(), any()) }
            coVerify(exactly = 1) { api.putTraining(TrainingKind.SESSION, "w1", "new", any(), any()) }
            assertEquals(0, syncQueue.pendingCount())
        }

    @Test
    fun aWorkoutTheServerHasNoRouteForIsKept() =
        runTest {
            userDb.userDataDatabaseQueries.insertTraining("session", "w1", "2026-03-02", "2026-03-02T17:00:00.000Z", "{}")
            syncQueue.enqueueDocument(SyncOperation.UpsertTraining(TrainingKind.SESSION, "w1", "{}"))
            coEvery { api.putTraining(any(), any(), any(), any(), any()) } throws ApiException("no route", 404)

            manager.syncPendingQueue()

            assertEquals(ParkReason.NOT_SUPPORTED, syncQueue.all().single().failureReason)
            assertEquals(1L, userDb.userDataDatabaseQueries.countTraining().executeAsOne())
        }

    @Test
    fun aGivenUpChangeOfAWorkoutLetsTheWholeHistoryBeReadAgain() =
        runTest {
            fun loaded() = db.bissbilanzDatabaseQueries.selectSyncMeta(TrainingRepository.SYNC_META).executeAsOneOrNull() != null
            db.bissbilanzDatabaseQueries.upsertSyncMeta(TrainingRepository.SYNC_META, "2026-03-02T17:00:00.000Z")
            syncQueue.enqueueDocument(SyncOperation.DeleteTraining(TrainingKind.SESSION, "w1"))
            coEvery { api.deleteTraining(any(), any(), any(), any()) } throws ApiException("refused", 400)
            manager.syncPendingQueue()
            assertTrue(loaded())

            manager.discardParked()
            assertFalse(loaded())

            db.bissbilanzDatabaseQueries.upsertSyncMeta(TrainingRepository.SYNC_META, "2026-03-02T17:00:00.000Z")
            syncQueue.enqueueDocument(SyncOperation.UpsertTraining(TrainingKind.SESSION, "w1", "{}"))
            coEvery { api.putTraining(any(), any(), any(), any(), any()) } throws serverNewerConflict()
            manager.syncPendingQueue()
            assertFalse(loaded())
        }

    @Test
    fun lostConflictSurfacesANoticeAndTriggersOneRefresh() =
        runTest {
            syncQueue.enqueue(SyncOperation.DeleteEntry("e1"))
            syncQueue.enqueue(SyncOperation.DeleteEntry("e2"))
            coEvery { api.deleteEntry(any(), any(), any()) } throws serverNewerConflict()
            var refreshes = 0
            manager.onConflictResolved = { refreshes++ }

            manager.syncPendingQueue()

            assertEquals(2, manager.state.value.conflictNotices.size)
            // One refresh for the drain, not one per conflict.
            assertEquals(1, refreshes)
        }

    @Test
    fun clearConflictNoticesEmptiesThem() =
        runTest {
            syncQueue.enqueue(SyncOperation.DeleteEntry("e1"))
            coEvery { api.deleteEntry(any(), any(), any()) } throws serverNewerConflict()
            manager.syncPendingQueue()
            assertTrue(
                manager.state.value.conflictNotices
                    .isNotEmpty(),
            )

            manager.clearConflictNotices()

            assertTrue(
                manager.state.value.conflictNotices
                    .isEmpty(),
            )
        }

    @Test
    fun clientErrorParksOperationInsteadOfDeletingIt() =
        runTest {
            syncQueue.enqueue(SyncOperation.DeleteEntry("e1"))
            coEvery { api.deleteEntry("e1", any(), any()) } throws ApiException("bad request", 400)

            val synced = manager.syncPendingQueue()

            assertEquals(0, synced)
            // Out of the drain, but still stored so the user can retry or discard it.
            assertEquals(0, syncQueue.pendingCount())
            assertEquals(1, syncQueue.failedCount())
            assertEquals(1, manager.state.value.failedCount)
            val parked = manager.parkedChanges().single()
            assertEquals("HTTP 400", parked.failureReason)
            assertNotNull(parked.failedAt)
            assertTrue(
                manager.state.value.errors
                    .single()
                    .contains("HTTP 400"),
            )
        }

    @Test
    fun parkedOperationIsNotSentAgainUntilRetried() =
        runTest {
            syncQueue.enqueue(SyncOperation.DeleteEntry("e1"))
            coEvery { api.deleteEntry("e1", any(), any()) } throws ApiException("unprocessable", 422)
            manager.syncPendingQueue()

            manager.syncPendingQueue()
            coVerify(exactly = 1) { api.deleteEntry(any(), any(), any()) }

            coEvery { api.deleteEntry("e1", any(), any()) } returns Unit
            manager.retryParked(manager.parkedChanges().single().id)

            coVerify(exactly = 2) { api.deleteEntry(any(), any(), any()) }
            assertEquals(0, syncQueue.all().size)
            assertEquals(0, manager.state.value.failedCount)
        }

    @Test
    fun retryingAParkedUnlogSendsItAgainUnderAFreshKeyWithTheOriginalEditTime() =
        runTest {
            syncQueue.enqueue(SyncOperation.UnlogSupplement("s1", "2026-10-04"))
            val firstKey = slot<String>()
            val firstEditedAt = slot<String>()
            coEvery {
                api.unlogSupplement("s1", "2026-10-04", capture(firstKey), capture(firstEditedAt))
            } throws ApiException("method not allowed", 405)
            manager.syncPendingQueue()
            assertEquals("HTTP 405", manager.parkedChanges().single().failureReason)

            val retryKey = slot<String>()
            val retryEditedAt = slot<String>()
            coEvery {
                api.unlogSupplement("s1", "2026-10-04", capture(retryKey), capture(retryEditedAt))
            } returns Unit
            manager.retryParked(manager.parkedChanges().single().id)

            assertNotEquals(firstKey.captured, retryKey.captured)
            assertEquals(firstEditedAt.captured, retryEditedAt.captured)
            assertEquals(0, syncQueue.all().size)
            assertEquals(0, manager.state.value.failedCount)
        }

    @Test
    fun discardParkedDeletesOnlyParkedChanges() =
        runTest {
            syncQueue.enqueue(SyncOperation.DeleteEntry("e1"))
            coEvery { api.deleteEntry("e1", any(), any()) } throws ApiException("bad request", 400)
            manager.syncPendingQueue()
            syncQueue.enqueue(SyncOperation.DeleteEntry("e2"))
            var refreshes = 0
            manager.onConflictResolved = { refreshes++ }
            val pendingId = syncQueue.all().single { it.failedAt == null }.id

            // A pending (not parked) row is untouched even when addressed by id.
            manager.discardParked(pendingId)
            assertEquals(2, syncQueue.all().size)

            manager.discardParked(manager.parkedChanges().single().id)

            assertEquals(listOf(pendingId), syncQueue.all().map { it.id })
            assertEquals(0, manager.state.value.failedCount)
            assertEquals(2, refreshes)
        }

    @Test
    fun transientClientStatusesBackOffInsteadOfParking() =
        runTest {
            listOf(408, 425, 429).forEach { status ->
                syncQueue.clear()
                syncQueue.enqueue(SyncOperation.DeleteEntry("e1"))
                coEvery { api.deleteEntry("e1", any(), any()) } throws ApiException("transient", status)

                manager.syncPendingQueue()

                assertEquals(1, syncQueue.pendingCount(), "status $status")
                assertEquals(0, syncQueue.failedCount(), "status $status")
                assertEquals(1, syncQueue.all().single().retryCount, "status $status")
            }
        }

    @Test
    fun create404WithRealFoodIdReportsReferenceMissingNotDeletedElsewhere() =
        runTest {
            // A real (already-synced) server foodId, not a `temp_` one — this can only
            // be the server's ownership check failing because the food was deleted
            // before this offline create drained.
            syncQueue.enqueue(
                SyncOperation.CreateEntry(
                    json.encodeToString(
                        EntryCreate(mealType = "lunch", servings = 1.0, date = "2024-01-15", foodId = "real-food-id"),
                    ),
                    localId = "temp_e1",
                ),
            )
            coEvery { api.createEntry(any(), any(), any()) } throws ApiException("not found", 404)

            val synced = manager.syncPendingQueue()

            // Parked, not deleted: the user's logged meal stays visible with the reason.
            assertEquals(0, synced)
            assertEquals(0, syncQueue.pendingCount())
            assertEquals("the referenced food or recipe no longer exists", manager.parkedChanges().single().failureReason)
            assertTrue(
                manager.state.value.conflictNotices
                    .isEmpty(),
            )
        }

    @Test
    fun nonCreate404StillReportsDeletedElsewhere() =
        runTest {
            syncQueue.enqueue(SyncOperation.UpdateFood("f1", json.encodeToString(foodCreate())))
            coEvery { api.updateFood(any(), any(), any(), any()) } throws ApiException("not found", 404)

            val synced = manager.syncPendingQueue()

            assertEquals(1, synced)
            assertEquals(0, syncQueue.pendingCount())
            assertTrue(
                manager.state.value.conflictNotices
                    .single()
                    .contains("deleted on another device"),
            )
        }

    @Test
    fun serverErrorBacksOffIndefinitelyWithoutDropping() =
        runTest {
            syncQueue.enqueue(SyncOperation.DeleteEntry("e1"))
            coEvery { api.deleteEntry(any(), any(), any()) } throws ApiException("server error", 500)

            // Attempts 1-4: each syncPendingQueue picks the item (nextAttemptAt reset to 0),
            // hits 5xx, schedules backoff, releases. Returns 0 synced each time.
            var itemId: Long = -1
            repeat(4) { attempt ->
                if (attempt > 0) {
                    // Reset backoff so the drain sees the item again.
                    syncQueue.setNextAttemptAt(itemId, 0)
                }
                assertEquals(0, manager.syncPendingQueue())
                assertEquals(1, syncQueue.pendingCount())
                if (attempt == 0) {
                    itemId = syncQueue.all().single().id
                }
            }

            // Attempts 5..20: the old five-retry cap must be gone — the change survives an
            // outage far longer than a deploy restart and is never parked or dropped.
            repeat(16) {
                syncQueue.setNextAttemptAt(itemId, 0)
                assertEquals(0, manager.syncPendingQueue())
            }

            assertEquals(1, syncQueue.pendingCount())
            assertEquals(0, syncQueue.failedCount())
            assertTrue(
                manager.state.value.errors
                    .isEmpty(),
            )
            coVerify(exactly = 20) { api.deleteEntry(any(), any(), any()) }
            assertEquals(20L, syncQueue.all().single().retryCount)

            // Backoff is capped (5 minutes plus jitter), not exponential without bound.
            val gate = syncQueue.all().single().nextAttemptAt - Clock.System.now().toEpochMilliseconds()
            assertTrue(gate <= 5 * 60 * 1_000L, "backoff gate $gate exceeds the cap")

            // Recovery: the same change uploads once the server is back.
            coEvery { api.deleteEntry(any(), any(), any()) } returns Unit
            syncQueue.setNextAttemptAt(itemId, 0)
            assertEquals(1, manager.syncPendingQueue())
            assertEquals(0, syncQueue.pendingCount())
        }

    @Test
    fun payloadFailureSkipsTheRowInsteadOfStallingTheQueueBehindIt() =
        runTest {
            syncQueue.enqueue(SyncOperation.DeleteEntry("e1"))
            syncQueue.enqueue(SyncOperation.DeleteEntry("e2"))
            coEvery { api.deleteEntry(any(), any(), any()) } throws SerializationException("unreadable payload")

            val synced = manager.syncPendingQueue()

            // Both attempted: a payload only this operation can trip is no reason to park
            // the ops queued behind it.
            assertEquals(0, synced)
            coVerify(exactly = 2) { api.deleteEntry(any(), any(), any()) }
            assertEquals(2, syncQueue.pendingCount())
            assertEquals(listOf(1L, 1L), syncQueue.all().map { it.retryCount })
        }

    @Test
    fun transportFailureStopsTheDrainSoQueuedOpsKeepTheirRetryBudget() =
        runTest {
            syncQueue.enqueue(SyncOperation.DeleteEntry("e1"))
            syncQueue.enqueue(SyncOperation.DeleteEntry("e2"))
            coEvery { api.deleteEntry(any(), any(), any()) } throws IOException("connection reset")

            val synced = manager.syncPendingQueue()

            // Only the head is charged a retry. Continuing would spend all five retries of
            // every queued item on one outage and dead-letter the lot.
            assertEquals(0, synced)
            coVerify(exactly = 1) { api.deleteEntry(any(), any(), any()) }
            assertEquals(2, syncQueue.pendingCount())
            assertEquals(listOf(0L, 1L), syncQueue.all().map { it.retryCount }.sorted())
        }

    @Test
    fun unauthorizedReleasesOperationsAndStopsSyncing() =
        runTest {
            syncQueue.enqueue(SyncOperation.DeleteEntry("e1"))
            syncQueue.enqueue(SyncOperation.DeleteEntry("e2"))
            coEvery { api.deleteEntry(any(), any(), any()) } throws UnauthorizedException()

            val synced = manager.syncPendingQueue()

            assertEquals(0, synced)
            assertEquals(2, syncQueue.pendingCount())
            coVerify(exactly = 1) { api.deleteEntry(any(), any(), any()) }
            assertTrue(
                manager.state.value.errors
                    .single()
                    .contains("Session expired"),
            )
        }

    @Test
    fun updateRequiredReleasesOperationsAndStopsSyncingWithoutDroppingThem() =
        runTest {
            syncQueue.enqueue(SyncOperation.DeleteEntry("e1"))
            syncQueue.enqueue(SyncOperation.DeleteEntry("e2"))
            coEvery { api.deleteEntry(any(), any(), any()) } throws ApiException("update required", 426)

            val synced = manager.syncPendingQueue()

            // Every request would hit the same 426, so the whole drain pauses on the
            // first one rather than burning through both items — and unlike a real
            // failure, this must never dead-letter the item or surface as an error.
            assertEquals(0, synced)
            assertEquals(2, syncQueue.pendingCount())
            coVerify(exactly = 1) { api.deleteEntry(any(), any(), any()) }
            assertTrue(
                manager.state.value.errors
                    .isEmpty(),
            )
        }

    @Test
    fun enqueueingOfflineUpdatesThePendingCount() =
        runBlocking {
            isOnline.value = false
            val listenerScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
            val listening =
                SyncManager(syncQueue, connectivityProvider, api, userDb, json, NoopErrorReporter(), appModeManager(), listenerScope)
            try {
                syncQueue.enqueue(SyncOperation.DeleteEntry("e0"))
                listening.startNetworkListener()
                withTimeout(5_000) {
                    while (listening.state.value.pendingCount < 1) delay(10)
                    var next = 1
                    while (listening.state.value.pendingCount < 3) {
                        syncQueue.enqueue(SyncOperation.DeleteEntry("e${next++}"))
                        delay(20)
                    }
                }
            } finally {
                listenerScope.cancel()
            }
        }

    @Test
    fun offlineSkipsSyncAndKeepsQueue() =
        runTest {
            isOnline.value = false
            syncQueue.enqueue(SyncOperation.DeleteEntry("e1"))

            val synced = manager.syncPendingQueue()

            assertEquals(0, synced)
            assertEquals(1, syncQueue.pendingCount())
        }

    @Test
    fun localModeReturnsZeroWithoutTouchingApiOrQueue() =
        runTest {
            // Pre-existing queued op (e.g. enqueued before switching to Local mode).
            syncQueue.enqueue(SyncOperation.DeleteEntry("e1"))
            val localManager =
                SyncManager(
                    syncQueue,
                    connectivityProvider,
                    api,
                    userDb,
                    json,
                    NoopErrorReporter(),
                    appModeManager(AppMode.LOCAL),
                )

            val synced = localManager.syncPendingQueue()

            assertEquals(0, synced)
            assertEquals(1, syncQueue.pendingCount())
            coVerify(exactly = 0) { api.deleteEntry(any(), any(), any()) }
        }

    @Test
    fun executesSetDayPropertiesViaApi() =
        runTest {
            val body = json.encodeToString(DayPropertiesSet(date = "2024-01-15", isFastingDay = true))
            syncQueue.enqueue(SyncOperation.SetDayProperties("2024-01-15", body))
            coEvery {
                api.setDayProperties(
                    date = "2024-01-15",
                    isFastingDay = true,
                    notes = null,
                    waterMl = null,
                    activityCalories = null,
                    activityNote = null,
                    idempotencyKey = any(),
                    clientEditedAt = any(),
                    clearedKeys = emptyList(),
                )
            } returns
                DayProperties(
                    date = "2024-01-15",
                    isFastingDay = true,
                    notes = null,
                    waterMl = null,
                    activityCalories = null,
                    activityNote = null,
                    activityCaloriesSource = null,
                )

            val synced = manager.syncPendingQueue()

            assertEquals(1, synced)
            assertEquals(0, syncQueue.pendingCount())
            coVerify {
                api.setDayProperties(
                    date = "2024-01-15",
                    isFastingDay = true,
                    notes = null,
                    waterMl = null,
                    activityCalories = null,
                    activityNote = null,
                    idempotencyKey = any(),
                    clientEditedAt = any(),
                    clearedKeys = emptyList(),
                )
            }
        }

    @Test
    fun executesDeleteDayPropertiesViaApi() =
        runTest {
            syncQueue.enqueue(SyncOperation.DeleteDayProperties("2024-01-15"))
            coEvery { api.deleteDayProperties("2024-01-15", any(), any()) } returns Unit

            val synced = manager.syncPendingQueue()

            assertEquals(1, synced)
            assertEquals(0, syncQueue.pendingCount())
            coVerify { api.deleteDayProperties("2024-01-15", any(), any()) }
        }

    // ------------------------------------------------------------------------------
    // Temp-id remapping when creates drain (offline create → reference chains)
    // ------------------------------------------------------------------------------

    /** Inserts directly with an explicit timestamp so drain order is deterministic. */
    private fun enqueueAt(
        operation: SyncOperation,
        createdAt: Long,
    ) {
        db.bissbilanzDatabaseQueries.insertSyncQueueItem(
            operation = json.encodeToString(SyncOperation.serializer(), operation),
            createdAt = createdAt,
            affectedTable = operation.affectedTable,
            affectedId = operation.affectedId,
            idempotencyKey = null,
            clientEditedAt = null,
        )
    }

    @Test
    fun offlineCreateFoodThenEntryChainDrainsWithServerFoodId() =
        runTest {
            enqueueAt(SyncOperation.CreateFood(json.encodeToString(foodCreate()), localId = "temp_f1"), createdAt = 1)
            enqueueAt(
                SyncOperation.CreateEntry(
                    json.encodeToString(
                        EntryCreate(mealType = "lunch", servings = 1.0, date = "2024-01-15", foodId = "temp_f1"),
                    ),
                    localId = "temp_e1",
                ),
                createdAt = 2,
            )
            coEvery { api.createFood(any(), any(), any()) } returns TestFixtures.food(id = "srv-food-1")
            val entryCreates = mutableListOf<EntryCreate>()
            coEvery { api.createEntry(capture(entryCreates), any(), any()) } returns serverEntry("srv-entry-1", foodId = "srv-food-1")

            val synced = manager.syncPendingQueue()

            assertEquals(2, synced)
            assertEquals(0, syncQueue.pendingCount())
            // The entry was posted with the SERVER food id, not the temp id.
            assertEquals("srv-food-1", entryCreates.single().foodId)
            assertTrue(
                manager.state.value.errors
                    .isEmpty(),
            )
        }

    @Test
    fun createFoodDrainReplacesLocalTempRowWithServerRecord() =
        runTest {
            userDb.userDataDatabaseQueries.insertFood(
                id = "temp_f1",
                name = "Rice",
                brand = null,
                calories = 130.0,
                protein = 2.7,
                carbs = 28.0,
                fat = 0.3,
                fiber = 0.4,
                isFavorite = 0L,
                barcode = null,
                jsonData = json.encodeToString(TestFixtures.food(id = "temp_f1", name = "Rice")),
                rating = null,
            )
            syncQueue.enqueue(SyncOperation.CreateFood(json.encodeToString(foodCreate()), localId = "temp_f1"))
            coEvery { api.createFood(any(), any(), any()) } returns TestFixtures.food(id = "srv-food-1", name = "Rice")

            manager.syncPendingQueue()

            assertNull(userDb.userDataDatabaseQueries.selectFoodById("temp_f1").executeAsOneOrNull())
            val server = userDb.userDataDatabaseQueries.selectFoodById("srv-food-1").executeAsOneOrNull()
            assertNotNull(server)
            assertEquals("srv-food-1", json.decodeFromString<com.bissbilanz.api.generated.model.Food>(server.jsonData).id)
        }

    @Test
    fun createEntryDrainReplacesLocalTempRowWithServerRecord() =
        runTest {
            val temp = serverEntry("temp_e1")
            userDb.userDataDatabaseQueries.insertEntry(
                id = temp.id,
                date = temp.date,
                mealType = temp.mealType,
                servings = temp.servings,
                foodId = temp.foodId,
                recipeId = temp.recipeId,
                foodName = "Rice",
                calories = 130.0,
                protein = 2.7,
                carbs = 28.0,
                fat = 0.3,
                fiber = 0.4,
                jsonData = json.encodeToString(temp),
                loggedAt = null,
                plannedMealId = null,
            )
            syncQueue.enqueue(
                SyncOperation.CreateEntry(
                    json.encodeToString(EntryCreate(mealType = "Lunch", servings = 1.0, date = "2024-01-15")),
                    localId = "temp_e1",
                ),
            )
            coEvery { api.createEntry(any(), any(), any()) } returns serverEntry("srv-entry-1")

            manager.syncPendingQueue()

            // The optimistic row must go, or the next refresh adds the server copy
            // alongside it and the day log shows the entry twice.
            assertNull(userDb.userDataDatabaseQueries.selectEntryById("temp_e1").executeAsOneOrNull())
            val server = userDb.userDataDatabaseQueries.selectEntryById("srv-entry-1").executeAsOneOrNull()
            assertNotNull(server)
            assertEquals("srv-entry-1", json.decodeFromString<Entry>(server.jsonData).id)
        }

    @Test
    fun anEditMadeWhileTheCreateUploadsIsSentToTheServerEntry() =
        runTest {
            val repo = EntryRepository(api, userDb, db, syncQueue, json, NoopErrorReporter(), appModeManager())
            val temp =
                repo.createEntry(
                    EntryCreate(
                        mealType = "lunch",
                        servings = 1.0,
                        date = "2024-01-15",
                        quickName = "Soup",
                        quickCalories = 200.0,
                        notes = "hot",
                    ),
                )
            coEvery { api.createEntry(any(), any(), any()) } coAnswers {
                // The user edits the entry while its create is on the wire: the edit is
                // merged into the queued create, which the server never sees.
                repo.updateEntry(temp.id, EntryUpdate(servings = 2.0), cleared = setOf(EntryField.NOTES))
                serverEntry("srv-entry-1").copy(quickName = "Soup", quickCalories = 200.0, notes = "hot")
            }
            coEvery { api.updateEntry(any(), any(), any(), any(), any()) } answers { serverEntry("srv-entry-1") }

            manager.syncPendingQueue()

            val update = slot<EntryUpdate>()
            coVerify { api.updateEntry("srv-entry-1", capture(update), any(), any(), match { "notes" in it }) }
            assertEquals(2.0, update.captured.servings)
            val row = userDb.userDataDatabaseQueries.selectEntryById("srv-entry-1").executeAsOne()
            val local = json.decodeFromString<Entry>(row.jsonData)
            assertEquals(2.0, local.servings)
            assertNull(local.notes)
        }

    @Test
    fun aDeleteMadeWhileTheCreateUploadsDeletesTheServerEntry() =
        runTest {
            val repo = EntryRepository(api, userDb, db, syncQueue, json, NoopErrorReporter(), appModeManager())
            val temp = repo.createEntry(EntryCreate(mealType = "lunch", servings = 1.0, date = "2024-01-15", foodId = "f1"))
            coEvery { api.createEntry(any(), any(), any()) } coAnswers {
                repo.deleteEntry(temp.id)
                serverEntry("srv-entry-1", foodId = "f1")
            }
            coEvery { api.deleteEntry("srv-entry-1", any(), any()) } returns Unit

            manager.syncPendingQueue()

            coVerify { api.deleteEntry("srv-entry-1", any(), any()) }
            assertNull(userDb.userDataDatabaseQueries.selectEntryById("srv-entry-1").executeAsOneOrNull())
            assertEquals(0, syncQueue.pendingCount())
        }

    @Test
    fun anEntryQueuedWithAnAlreadyUploadedTempFoodIdIsSentWithTheServerId() =
        runTest {
            syncQueue.enqueue(SyncOperation.CreateFood(json.encodeToString(foodCreate()), localId = "temp_f1"))
            coEvery { api.createFood(any(), any(), any()) } returns TestFixtures.food(id = "srv-food-1")
            manager.syncPendingQueue()

            // Queued after the food's create drained, by a screen still holding its temp id.
            syncQueue.enqueue(
                SyncOperation.CreateEntry(
                    json.encodeToString(EntryCreate(mealType = "lunch", servings = 1.0, date = "2024-01-15", foodId = "temp_f1")),
                    localId = "temp_e1",
                ),
            )
            val sent = slot<EntryCreate>()
            coEvery { api.createEntry(capture(sent), any(), any()) } returns serverEntry("srv-entry-1", foodId = "srv-food-1")

            manager.syncPendingQueue()

            assertEquals("srv-food-1", sent.captured.foodId)
            assertEquals(0, syncQueue.pendingCount())
            assertEquals(0, syncQueue.failedCount())
        }

    @Test
    fun theTempIdMapSurvivesARestart() =
        runTest {
            syncQueue.enqueue(SyncOperation.CreateFood(json.encodeToString(foodCreate()), localId = "temp_f1"))
            coEvery { api.createFood(any(), any(), any()) } returns TestFixtures.food(id = "srv-food-1")
            manager.syncPendingQueue()

            val afterRestart = SyncQueue(db, json, appModeManager())

            assertEquals("srv-food-1", afterRestart.resolveId("temp_f1"))
            afterRestart.clear()
            assertEquals("temp_f1", afterRestart.resolveId("temp_f1"))
        }

    @Test
    fun loggingAFoodByItsUploadedTempIdQueuesTheServerId() =
        runTest {
            syncQueue.recordTempIdRemap("temp_f1", "srv-food-1")
            val repo = EntryRepository(api, userDb, db, syncQueue, json, NoopErrorReporter(), appModeManager())

            repo.createEntry(EntryCreate(mealType = "lunch", servings = 1.0, date = "2024-01-15", foodId = "temp_f1"))

            val create = syncQueue.drain().single().operation as SyncOperation.CreateEntry
            assertEquals("srv-food-1", json.decodeFromString<EntryCreate>(create.body).foodId)
        }

    @Test
    fun anEditRacingTheEndOfTheUploadReachesTheServerEntry() =
        runTest {
            val repo = EntryRepository(api, userDb, db, syncQueue, json, NoopErrorReporter(), appModeManager())
            val temp = repo.createEntry(EntryCreate(mealType = "lunch", servings = 1.0, date = "2024-01-15", foodId = "f1"))
            coEvery { api.createEntry(any(), any(), any()) } returns serverEntry("srv-entry-1", foodId = "f1")
            manager.syncPendingQueue()
            // The edit resolved the id while the create was still queued, then found the
            // queued create gone: it must follow the entry to its server id.
            val racing = spyk(syncQueue)
            coEvery { racing.resolveId(temp.id) } returnsMany listOf(temp.id, "srv-entry-1")
            EntryRepository(api, userDb, db, racing, json, NoopErrorReporter(), appModeManager())
                .updateEntry(temp.id, EntryUpdate(servings = 4.0))

            val op = syncQueue.drain().single().operation as SyncOperation.UpdateEntry
            assertEquals("srv-entry-1", op.id)
        }

    @Test
    fun aFavouriteSetWhileAFoodUploadsIsSentAsItsOwnToggle() =
        runTest {
            syncQueue.enqueue(SyncOperation.CreateFood(json.encodeToString(foodCreate()), localId = "temp_f1"))
            coEvery { api.createFood(any(), any(), any()) } coAnswers {
                syncQueue.rewriteQueuedCreate("foods", "temp_f1") { op ->
                    val create = op as SyncOperation.CreateFood
                    create.copy(body = json.encodeToString(foodCreate().copy(isFavorite = true)))
                }
                TestFixtures.food(id = "srv-food-1")
            }
            coEvery { api.toggleFavorite(any(), any(), any(), any()) } returns TestFixtures.food(id = "srv-food-1", isFavorite = true)

            manager.syncPendingQueue()

            coVerify { api.toggleFavorite("srv-food-1", true, any(), any()) }
            coVerify(exactly = 0) { api.updateFood(any(), any(), any(), any(), any()) }
            assertEquals(0, syncQueue.pendingCount())
        }

    @Test
    fun aBrandRemovedWhileAFoodUploadsIsClearedOnTheServer() =
        runTest {
            val sent = foodCreate().copy(brand = "Uncle Ben's", sodium = 0.01)
            syncQueue.enqueue(SyncOperation.CreateFood(json.encodeToString(sent), localId = "temp_f1"))
            coEvery { api.createFood(any(), any(), any()) } coAnswers {
                syncQueue.rewriteQueuedCreate("foods", "temp_f1") { op ->
                    (op as SyncOperation.CreateFood).copy(body = json.encodeToString(foodCreate()))
                }
                TestFixtures.food(id = "srv-food-1")
            }
            coEvery { api.updateFood(any(), any(), any(), any(), any()) } returns TestFixtures.food(id = "srv-food-1")

            manager.syncPendingQueue()

            coVerify { api.updateFood("srv-food-1", any(), any(), any(), listOf("brand", "sodium")) }
            assertEquals(0, syncQueue.pendingCount())
        }

    @Test
    fun executesUpdateFoodWithClearedKeys() =
        runTest {
            syncQueue.enqueue(SyncOperation.UpdateFood("srv-food-1", json.encodeToString(foodCreate()), listOf("barcode", "brand")))
            coEvery { api.updateFood("srv-food-1", any(), any(), any(), listOf("barcode", "brand")) } returns
                TestFixtures.food(id = "srv-food-1")

            manager.syncPendingQueue()

            coVerify { api.updateFood("srv-food-1", any(), any(), any(), listOf("barcode", "brand")) }
            assertEquals(0, syncQueue.pendingCount())
        }

    @Test
    fun aWeightDeletedWhileItUploadsIsDeletedOnTheServer() =
        runTest {
            val temp = weightEntry("temp_w1")
            userDb.userDataDatabaseQueries.insertWeightEntry(
                id = temp.id,
                entryDate = temp.entryDate,
                weightKg = temp.weightKg,
                loggedAt = temp.loggedAt,
                jsonData = json.encodeToString(temp),
            )
            syncQueue.enqueue(
                SyncOperation.CreateWeight(
                    json.encodeToString(WeightCreate(weightKg = 80.5, entryDate = "2024-01-15")),
                    localId = "temp_w1",
                ),
            )
            coEvery { api.createWeightEntry(any(), any(), any()) } coAnswers {
                syncQueue.removeByAffected("weight", "temp_w1")
                weightEntry("srv-weight-1")
            }
            coEvery { api.deleteWeightEntry("srv-weight-1", any(), any()) } returns Unit

            manager.syncPendingQueue()

            coVerify { api.deleteWeightEntry("srv-weight-1", any(), any()) }
            assertTrue(
                userDb.userDataDatabaseQueries
                    .selectAllWeightEntries()
                    .executeAsList()
                    .none { it.id == "srv-weight-1" },
            )
            assertEquals(0, syncQueue.pendingCount())
        }

    @Test
    fun aLogoutDuringAnUploadQueuesNothingForTheNextAccount() =
        runTest {
            val repo = EntryRepository(api, userDb, db, syncQueue, json, NoopErrorReporter(), appModeManager())
            val temp = repo.createEntry(EntryCreate(mealType = "lunch", servings = 1.0, date = "2024-01-15", foodId = "f1"))
            coEvery { api.createEntry(any(), any(), any()) } coAnswers {
                syncQueue.clear()
                serverEntry("srv-entry-1", foodId = "f1")
            }

            manager.syncPendingQueue()

            assertEquals(0, syncQueue.pendingCount())
            assertEquals(temp.id, syncQueue.resolveId(temp.id))
        }

    @Test
    fun aDeleteRacingTheEndOfTheUploadDeletesTheServerEntry() =
        runTest {
            val repo = EntryRepository(api, userDb, db, syncQueue, json, NoopErrorReporter(), appModeManager())
            val temp = repo.createEntry(EntryCreate(mealType = "lunch", servings = 1.0, date = "2024-01-15", foodId = "f1"))
            coEvery { api.createEntry(any(), any(), any()) } returns serverEntry("srv-entry-1", foodId = "f1")
            manager.syncPendingQueue()
            val racing = spyk(syncQueue)
            coEvery { racing.resolveId(temp.id) } returnsMany listOf(temp.id, "srv-entry-1")

            EntryRepository(api, userDb, db, racing, json, NoopErrorReporter(), appModeManager()).deleteEntry(temp.id)

            val op = syncQueue.drain().single().operation as SyncOperation.DeleteEntry
            assertEquals("srv-entry-1", op.id)
            assertNull(userDb.userDataDatabaseQueries.selectEntryById("srv-entry-1").executeAsOneOrNull())
        }

    private suspend fun uploadedTempEntry(): Pair<EntryRepository, String> {
        val repo = EntryRepository(api, userDb, db, syncQueue, json, NoopErrorReporter(), appModeManager())
        val temp = repo.createEntry(EntryCreate(mealType = "lunch", servings = 1.0, date = "2024-01-15", foodId = "f1"))
        coEvery { api.createEntry(any(), any(), any()) } returns serverEntry("srv-entry-1", foodId = "f1")
        manager.syncPendingQueue()
        return repo to temp.id
    }

    @Test
    fun updateWithATempIdAfterUploadTargetsTheServerEntry() =
        runTest {
            // An edit sheet opened before the upload still holds the temp id.
            val (repo, tempId) = uploadedTempEntry()

            val updated = repo.updateEntry(tempId, EntryUpdate(servings = 3.0))

            assertEquals("srv-entry-1", updated.id)
            assertEquals(3.0, updated.servings)
            val op = syncQueue.drain().single().operation as SyncOperation.UpdateEntry
            assertEquals("srv-entry-1", op.id)
            val row = userDb.userDataDatabaseQueries.selectEntryById("srv-entry-1").executeAsOne()
            assertEquals(3.0, json.decodeFromString<Entry>(row.jsonData).servings)
        }

    @Test
    fun deleteWithATempIdAfterUploadDeletesTheServerEntry() =
        runTest {
            val (repo, tempId) = uploadedTempEntry()

            repo.deleteEntry(tempId)

            val op = syncQueue.drain().single().operation as SyncOperation.DeleteEntry
            assertEquals("srv-entry-1", op.id)
            assertNull(userDb.userDataDatabaseQueries.selectEntryById("srv-entry-1").executeAsOneOrNull())
        }

    @Test
    fun createWeightDrainReplacesLocalTempRowWithServerRecord() =
        runTest {
            val temp = weightEntry("temp_w1")
            userDb.userDataDatabaseQueries.insertWeightEntry(
                id = temp.id,
                entryDate = temp.entryDate,
                weightKg = temp.weightKg,
                loggedAt = temp.loggedAt,
                jsonData = json.encodeToString(temp),
            )
            syncQueue.enqueue(
                SyncOperation.CreateWeight(
                    json.encodeToString(WeightCreate(weightKg = 80.5, entryDate = "2024-01-15")),
                    localId = "temp_w1",
                ),
            )
            coEvery { api.createWeightEntry(any(), any(), any()) } returns weightEntry("srv-weight-1")

            manager.syncPendingQueue()

            val rows = userDb.userDataDatabaseQueries.selectAllWeightEntries().executeAsList()
            assertEquals(listOf("srv-weight-1"), rows.map { it.id })
        }

    @Test
    fun createFoodDrainRemapsQueuedUpdateDeleteAndRecipeIngredientReferences() =
        runTest {
            enqueueAt(SyncOperation.CreateFood(json.encodeToString(foodCreate()), localId = "temp_f1"), createdAt = 1)
            enqueueAt(SyncOperation.UpdateFood("temp_f1", json.encodeToString(foodCreate(name = "Brown Rice"))), createdAt = 2)
            enqueueAt(SyncOperation.DeleteFood("temp_f1"), createdAt = 3)
            enqueueAt(
                SyncOperation.CreateRecipe(
                    json.encodeToString(
                        RecipeCreate(
                            name = "Bowl",
                            totalServings = 2.0,
                            ingredients = listOf(RecipeIngredientInput("temp_f1", 100.0, ServingUnit.g)),
                        ),
                    ),
                    localId = "temp_r1",
                ),
                createdAt = 4,
            )
            coEvery { api.createFood(any(), any(), any()) } returns TestFixtures.food(id = "srv-food-1")
            coEvery { api.updateFood(any(), any(), any(), any()) } returns TestFixtures.food(id = "srv-food-1", name = "Brown Rice")
            coEvery { api.deleteFood(any(), any(), any(), any()) } returns Unit
            val recipeCreates = mutableListOf<RecipeCreate>()
            coEvery { api.createRecipe(capture(recipeCreates), any(), any()) } returns recipeDetail("srv-recipe-1", foodId = "srv-food-1")

            val synced = manager.syncPendingQueue()

            assertEquals(4, synced)
            assertEquals(0, syncQueue.pendingCount())
            coVerify { api.updateFood("srv-food-1", match { it.name == "Brown Rice" }, any(), any()) }
            coVerify { api.deleteFood("srv-food-1", any(), any(), any()) }
            assertEquals(listOf("srv-food-1"), recipeCreates.single().ingredients.map { it.foodId })
        }

    @Test
    fun createRecipeDrainRemapsAQueuedImagePatch() =
        runTest {
            enqueueAt(
                SyncOperation.CreateRecipe(
                    json.encodeToString(
                        RecipeCreate(
                            name = "Bowl",
                            totalServings = 2.0,
                            ingredients = listOf(RecipeIngredientInput("srv-food-1", 100.0, ServingUnit.g)),
                        ),
                    ),
                    localId = "temp_r1",
                ),
                createdAt = 1,
            )
            enqueueAt(SyncOperation.SetRecipeImage("temp_r1", "/uploads/a.webp"), createdAt = 2)
            coEvery { api.createRecipe(any(), any(), any()) } returns recipeDetail("srv-recipe-1", foodId = "srv-food-1")
            coEvery { api.setRecipeImage(any(), any(), any(), any()) } returns recipeDetail("srv-recipe-1", foodId = "srv-food-1")

            val synced = manager.syncPendingQueue()

            assertEquals(2, synced)
            assertEquals(0, syncQueue.pendingCount())
            coVerify { api.setRecipeImage("srv-recipe-1", "/uploads/a.webp", any(), any()) }
        }

    @Test
    fun createRecipeDrainRemapsQueuedLabelsAndKeepsThemInTheMirror() =
        runTest {
            val temp = recipeDetail("temp_r1", foodId = "srv-food-1").copy(labels = listOf("soup"))
            userDb.userDataDatabaseQueries.insertRecipeLabel("temp_r1", "soup")
            userDb.userDataDatabaseQueries.insertRecipe(
                id = temp.id,
                name = temp.name,
                totalServings = temp.totalServings,
                isFavorite = 0L,
                calories = temp.calories,
                protein = temp.protein,
                carbs = temp.carbs,
                fat = temp.fat,
                fiber = temp.fiber,
                jsonData = json.encodeToString(temp),
            )
            enqueueAt(
                SyncOperation.CreateRecipe(
                    json.encodeToString(
                        RecipeCreate(
                            name = "Bowl",
                            totalServings = 2.0,
                            ingredients = listOf(RecipeIngredientInput("srv-food-1", 100.0, ServingUnit.g)),
                        ),
                    ),
                    localId = "temp_r1",
                ),
                createdAt = 1,
            )
            enqueueAt(SyncOperation.SetRecipeLabels("temp_r1", listOf("soup")), createdAt = 2)
            coEvery { api.createRecipe(any(), any(), any()) } returns recipeDetail("srv-recipe-1", foodId = "srv-food-1")
            coEvery { api.setRecipeLabels(any(), any(), any(), any()) } returns
                RecipeLabelsSetResponse(labels = listOf("soup"), dropped = emptyList())

            val synced = manager.syncPendingQueue()

            assertEquals(2, synced)
            coVerify { api.setRecipeLabels("srv-recipe-1", listOf("soup"), any(), any()) }
            val queries = userDb.userDataDatabaseQueries
            assertEquals(
                listOf("srv-recipe-1"),
                queries.searchRecipes("%zzz%", "soup").executeAsList().map { it.id },
            )
            assertEquals(1L, queries.countRecipeLabels().executeAsOne())
        }

    @Test
    fun losingARecipeLabelWriteSurfacesAConflictNotice() =
        runTest {
            syncQueue.enqueue(SyncOperation.SetRecipeLabels("srv-recipe-1", listOf("soup")))
            coEvery { api.setRecipeLabels(any(), any(), any(), any()) } throws serverNewerConflict()

            manager.syncPendingQueue()

            assertEquals(1, manager.state.value.conflictNotices.size)
            assertEquals(0, syncQueue.pendingCount())
        }

    @Test
    fun createSupplementDrainRemapsQueuedLogAndLocalLogRows() =
        runTest {
            userDb.userDataDatabaseQueries.insertSupplementLog(
                id = "temp_s1-2024-01-15",
                supplementId = "temp_s1",
                date = "2024-01-15",
                takenAt = "2024-01-15T08:00:00Z",
            )
            enqueueAt(
                SyncOperation.CreateSupplement(
                    json.encodeToString(
                        SupplementCreate(
                            name = "Magnesium",
                            scheduleType = SupplementCreate.ScheduleType.daily,
                            ingredients = emptyList(),
                        ),
                    ),
                    localId = "temp_s1",
                ),
                createdAt = 1,
            )
            enqueueAt(SyncOperation.LogSupplement("temp_s1", "2024-01-15"), createdAt = 2)
            coEvery { api.createSupplement(any(), any(), any()) } returns supplement("srv-supp-1")
            coEvery { api.logSupplement(any(), any(), any(), any()) } returns
                com.bissbilanz.api.generated.model.SupplementLog(
                    supplementId = "srv-supp-1",
                    date = "2024-01-15",
                    takenAt = "2024-01-15T08:00:00Z",
                    entryIds = emptyList(),
                )

            val synced = manager.syncPendingQueue()

            assertEquals(2, synced)
            coVerify { api.logSupplement("srv-supp-1", "2024-01-15", any(), any()) }
            // Local log rows were re-keyed onto the server supplement id.
            val logs = userDb.userDataDatabaseQueries.selectAllSupplementLogs().executeAsList()
            assertEquals(listOf("srv-supp-1-2024-01-15"), logs.map { it.id })
            assertEquals(listOf("srv-supp-1"), logs.map { it.supplementId })
        }

    @Test
    fun remappedReferencesArePersistedForRetriesAcrossSyncRuns() =
        runTest {
            enqueueAt(SyncOperation.CreateFood(json.encodeToString(foodCreate()), localId = "temp_f1"), createdAt = 1)
            enqueueAt(
                SyncOperation.CreateEntry(
                    json.encodeToString(
                        EntryCreate(mealType = "lunch", servings = 1.0, date = "2024-01-15", foodId = "temp_f1"),
                    ),
                    localId = "temp_e1",
                ),
                createdAt = 2,
            )
            coEvery { api.createFood(any(), any(), any()) } returns TestFixtures.food(id = "srv-food-1")
            coEvery { api.createEntry(any(), any(), any()) } throws ApiException("server error", 500)

            assertEquals(1, manager.syncPendingQueue())

            // The queued entry row itself was rewritten, so the retry succeeds even
            // though the in-memory remap of the first run is gone.
            val queuedEntry = syncQueue.all().single().operation as SyncOperation.CreateEntry
            assertEquals("srv-food-1", json.decodeFromString<EntryCreate>(queuedEntry.body).foodId)

            // Reset backoff so the retry drains immediately in the test.
            syncQueue.setNextAttemptAt(syncQueue.all().single().id, 0)

            val entryCreates = mutableListOf<EntryCreate>()
            coEvery { api.createEntry(capture(entryCreates), any(), any()) } returns serverEntry("srv-entry-1", foodId = "srv-food-1")

            assertEquals(1, manager.syncPendingQueue())
            assertEquals(0, syncQueue.pendingCount())
            assertEquals("srv-food-1", entryCreates.single().foodId)
        }

    @Test
    fun remapRewritesAffectedIdSoCoalescingKeysStayConsistent() =
        runTest {
            enqueueAt(SyncOperation.CreateFood(json.encodeToString(foodCreate()), localId = "temp_f1"), createdAt = 1)
            enqueueAt(SyncOperation.UpdateFood("temp_f1", json.encodeToString(foodCreate(name = "Brown Rice"))), createdAt = 2)
            coEvery { api.createFood(any(), any(), any()) } returns TestFixtures.food(id = "srv-food-1")
            coEvery { api.updateFood(any(), any(), any(), any()) } throws ApiException("server error", 500)

            manager.syncPendingQueue()

            val remaining = syncQueue.findByAffected("foods", "srv-food-1")
            assertEquals(1, remaining.size)
            assertEquals("srv-food-1", (remaining.single().operation as SyncOperation.UpdateFood).id)
            assertTrue(syncQueue.findByAffected("foods", "temp_f1").isEmpty())
        }

    @Test
    fun chainedEntryCreateWaitsForBackedOffFoodCreateInsteadOfFailing() =
        runTest {
            enqueueAt(SyncOperation.CreateFood(json.encodeToString(foodCreate()), localId = "temp_f1"), createdAt = 1)
            enqueueAt(
                SyncOperation.CreateEntry(
                    json.encodeToString(
                        EntryCreate(mealType = "lunch", servings = 1.0, date = "2024-01-15", foodId = "temp_f1"),
                    ),
                    localId = "temp_e1",
                ),
                createdAt = 2,
            )
            coEvery { api.createFood(any(), any(), any()) } throws ApiException("server error", 500)
            // No stub for api.createEntry: if the entry create is (wrongly) attempted
            // early, MockK throws loudly instead of the test silently passing.

            // Drain 1: the food create 500s, backs off, and a server-scoped failure
            // ends the drain before it ever reaches the entry create behind it.
            val firstDrain = manager.syncPendingQueue()
            assertEquals(0, firstDrain)
            assertEquals(2, syncQueue.pendingCount())
            coVerify(exactly = 1) { api.createFood(any(), any(), any()) }

            // Drain 2: the food create's backoff excludes it from this batch, so the
            // entry create — still referencing its `temp_` foodId — is next in line.
            // It must wait rather than upload a request that can only fail (a `temp_`
            // id is never valid UUID shape).
            val secondDrain = manager.syncPendingQueue()
            assertEquals(0, secondDrain)
            assertEquals(2, syncQueue.pendingCount())
            coVerify(exactly = 0) { api.createEntry(any(), any(), any()) }
            assertTrue(
                manager.state.value.errors
                    .isEmpty(),
            )
            assertTrue(
                manager.state.value.conflictNotices
                    .isEmpty(),
            )
            val entryRow = syncQueue.all().single { it.operation is SyncOperation.CreateEntry }
            assertEquals(1, entryRow.retryCount)
        }

    @Test
    fun chainedEntryCreateIsParkedWhenItsFoodCreateIsParked() =
        runTest {
            enqueueAt(SyncOperation.CreateFood(json.encodeToString(foodCreate()), localId = "temp_f1"), createdAt = 1)
            enqueueAt(
                SyncOperation.CreateEntry(
                    json.encodeToString(
                        EntryCreate(mealType = "lunch", servings = 1.0, date = "2024-01-15", foodId = "temp_f1"),
                    ),
                    localId = "temp_e1",
                ),
                createdAt = 2,
            )
            coEvery { api.createFood(any(), any(), any()) } throws ApiException("invalid", 400)
            // No stub for api.createEntry: its referenced food was never created, so
            // it must never be attempted.

            assertEquals(0, manager.syncPendingQueue())

            // The food create is parked, so nothing can ever resolve the entry's reference:
            // it is parked too instead of looping in backoff.
            assertEquals(0, syncQueue.pendingCount())
            assertEquals(2, syncQueue.failedCount())
            assertEquals(
                listOf("HTTP 400", "it depends on a change the server rejected"),
                manager.parkedChanges().map { it.failureReason },
            )
            coVerify(exactly = 0) { api.createEntry(any(), any(), any()) }
        }

    @Test
    fun chainedEntryCreateIsParkedOnceItsFoodCreateIsGone() =
        runTest {
            enqueueAt(
                SyncOperation.CreateEntry(
                    json.encodeToString(
                        EntryCreate(mealType = "lunch", servings = 1.0, date = "2024-01-15", foodId = "temp_f1"),
                    ),
                    localId = "temp_e1",
                ),
                createdAt = 1,
            )

            assertEquals(0, manager.syncPendingQueue())

            assertEquals(0, syncQueue.pendingCount())
            assertEquals("the food or recipe it depended on was never created", manager.parkedChanges().single().failureReason)
            coVerify(exactly = 0) { api.createEntry(any(), any(), any()) }
        }

    @Test
    fun unauthorizedApiExceptionReleasesOperationsInsteadOfParkingThem() =
        runTest {
            syncQueue.enqueue(SyncOperation.DeleteEntry("e1"))
            syncQueue.enqueue(SyncOperation.DeleteEntry("e2"))
            coEvery { api.deleteEntry(any(), any(), any()) } throws ApiException("unauthorized", 401)

            assertEquals(0, manager.syncPendingQueue())

            assertEquals(2, syncQueue.pendingCount())
            assertEquals(0, syncQueue.failedCount())
            coVerify(exactly = 1) { api.deleteEntry(any(), any(), any()) }
            assertTrue(
                manager.state.value.errors
                    .single()
                    .contains("Session expired"),
            )
        }

    @Test
    fun persistentPayloadFailureIsParkedAfterTheRetryLimit() =
        runTest {
            syncQueue.enqueue(SyncOperation.DeleteEntry("e1"))
            coEvery { api.deleteEntry(any(), any(), any()) } throws SerializationException("unreadable payload")
            val id = syncQueue.all().single().id

            repeat(4) {
                syncQueue.setNextAttemptAt(id, 0)
                manager.syncPendingQueue()
                assertEquals(0, syncQueue.failedCount())
            }
            syncQueue.setNextAttemptAt(id, 0)
            manager.syncPendingQueue()

            assertEquals(0, syncQueue.pendingCount())
            assertEquals(1, syncQueue.failedCount())
            assertEquals(
                "its data could not be processed by this app version",
                manager.parkedChanges().single().failureReason,
            )
            coVerify(exactly = 5) { api.deleteEntry(any(), any(), any()) }
        }

    @Test
    fun persistentServerErrorOnOneChangeDoesNotBlockTheRestOfTheQueue() =
        runTest {
            enqueueAt(SyncOperation.DeleteEntry("e1"), createdAt = 1)
            enqueueAt(SyncOperation.DeleteEntry("e2"), createdAt = 2)
            coEvery { api.deleteEntry("e1", any(), any()) } throws ApiException("server error", 500)
            coEvery { api.deleteEntry("e2", any(), any()) } returns Unit

            val synced = manager.syncPendingQueue()

            assertEquals(1, synced)
            val remaining = syncQueue.all().single()
            assertEquals(SyncOperation.DeleteEntry("e1"), remaining.operation)
            assertEquals(1L, remaining.retryCount)
            assertTrue(remaining.nextAttemptAt > Clock.System.now().toEpochMilliseconds())
        }

    @Test
    fun gatewayOutageStatusesStillStopTheDrain() =
        runTest {
            listOf(502, 503, 504).forEach { status ->
                syncQueue.clear()
                syncQueue.enqueue(SyncOperation.DeleteEntry("e1"))
                syncQueue.enqueue(SyncOperation.DeleteEntry("e2"))
                coEvery { api.deleteEntry(any(), any(), any()) } throws ApiException("outage", status)

                manager.syncPendingQueue()

                assertEquals(listOf(0L, 1L), syncQueue.all().map { it.retryCount }.sorted(), "status $status")
            }
        }

    @Test
    fun laterChangeToARecordWaitsBehindAnEarlierBackedOffOne() =
        runTest {
            enqueueAt(SyncOperation.UpdateFood("f1", json.encodeToString(foodCreate(name = "A"))), createdAt = 1)
            enqueueAt(SyncOperation.UpdateFood("f1", json.encodeToString(foodCreate(name = "B"))), createdAt = 2)
            enqueueAt(SyncOperation.DeleteEntry("e1"), createdAt = 3)
            coEvery { api.updateFood(any(), any(), any(), any()) } throws ApiException("server error", 500)
            coEvery { api.deleteEntry(any(), any(), any()) } returns Unit

            val synced = manager.syncPendingQueue()

            // The unrelated change still uploads; the second edit of f1 is not sent ahead of
            // the first and is not charged a retry for waiting.
            assertEquals(1, synced)
            coVerify(exactly = 1) { api.updateFood(any(), any(), any(), any()) }
            val rows = syncQueue.all()
            assertEquals(2, rows.size)
            assertEquals(listOf(1L, 0L), rows.map { it.retryCount })
            assertTrue(rows[1].nextAttemptAt >= rows[0].nextAttemptAt)
        }

    @Test
    fun discardingAParkedCreateRemovesItsOptimisticLocalRow() =
        runTest {
            val queries = userDb.userDataDatabaseQueries
            listOf("temp_f1" to "Rice", "real-food" to "Oats").forEach { (id, name) ->
                queries.insertFood(
                    id = id,
                    name = name,
                    brand = null,
                    calories = 130.0,
                    protein = 2.7,
                    carbs = 28.0,
                    fat = 0.3,
                    fiber = 0.4,
                    isFavorite = 0L,
                    barcode = null,
                    jsonData = json.encodeToString(TestFixtures.food(id = id, name = name)),
                    rating = null,
                )
            }
            syncQueue.enqueue(SyncOperation.CreateFood(json.encodeToString(foodCreate()), localId = "temp_f1"))
            coEvery { api.createFood(any(), any(), any()) } throws ApiException("invalid", 400)
            manager.syncPendingQueue()
            assertNotNull(queries.selectFoodById("temp_f1").executeAsOneOrNull())

            manager.discardParked()

            assertNull(queries.selectFoodById("temp_f1").executeAsOneOrNull())
            assertNotNull(queries.selectFoodById("real-food").executeAsOneOrNull())
        }

    @Test
    fun drainsDoNotRunWhileSyncIsPausedForAWipe() =
        runTest {
            syncQueue.enqueue(SyncOperation.DeleteEntry("e1"))
            coEvery { api.deleteEntry(any(), any(), any()) } returns Unit

            var syncedWhilePaused = -1
            manager.withSyncPaused { syncedWhilePaused = manager.syncPendingQueue() }

            assertEquals(0, syncedWhilePaused)
            coVerify(exactly = 0) { api.deleteEntry(any(), any(), any()) }
            assertEquals(1, manager.syncPendingQueue())
        }

    private fun serverEntry(
        id: String,
        foodId: String? = null,
    ) = Entry(
        id = id,
        userId = "user-1",
        foodId = foodId,
        date = "2024-01-15",
        mealType = "lunch",
        servings = 1.0,
    )

    private fun weightEntry(id: String) =
        WeightEntry(
            id = id,
            userId = "user-1",
            weightKg = 80.5,
            entryDate = "2024-01-15",
            notes = null,
            loggedAt = "2024-01-15T08:00:00Z",
        )

    private fun recipeDetail(
        id: String,
        foodId: String,
    ) = RecipeDetail(
        id = id,
        userId = "user-1",
        name = "Bowl",
        totalServings = 2.0,
        isFavorite = false,
        imageUrl = null,
        calories = 100.0,
        protein = 10.0,
        carbs = 12.0,
        fat = 5.0,
        fiber = 2.0,
        ingredients =
            listOf(
                RecipeIngredient(
                    foodId = foodId,
                    quantity = 100.0,
                    servingUnit = RecipeIngredient.ServingUnit.g,
                    sortOrder = 0,
                ),
            ),
    )

    private fun supplement(id: String) =
        Supplement(
            id = id,
            userId = "user-1",
            name = "Magnesium",
            scheduleType = Supplement.ScheduleType.daily,
            scheduleDays = null,
            scheduleStartDate = null,
            isActive = true,
            sortOrder = 0,
            timeOfDay = null,
            ingredients = emptyList(),
        )

    private fun foodCreate(name: String = "Rice") =
        FoodCreate(
            name = name,
            servingSize = 100.0,
            servingUnit = ServingUnit.g,
            calories = 130.0,
            protein = 2.7,
            carbs = 28.0,
            fat = 0.3,
            fiber = 0.4,
        )

    /** A 409 carrying the last-write-wins conflict header the drain keys off. */
    private fun serverNewerConflict() =
        ApiException(
            "conflict",
            409,
            rawResponse =
                mockk<HttpResponse> {
                    every { headers } returns headersOf("X-Sync-Conflict", "server-newer")
                },
        )

    @Test
    fun executesUpdateWeightWithClearedKeys() =
        runTest {
            syncQueue.enqueue(
                SyncOperation.UpdateWeight("srv-weight-1", json.encodeToString(WeightUpdate(weightKg = 80.0)), listOf("notes")),
            )
            coEvery { api.updateWeightEntry("srv-weight-1", any(), any(), any(), listOf("notes")) } returns weightEntry("srv-weight-1")

            manager.syncPendingQueue()

            coVerify { api.updateWeightEntry("srv-weight-1", any(), any(), any(), listOf("notes")) }
            assertEquals(0, syncQueue.pendingCount())
        }

    @Test
    fun aDuplicateBarcodeConflictParksWithTheOtherFoodsName() =
        runTest {
            syncQueue.enqueue(SyncOperation.UpdateFood("srv-food-1", json.encodeToString(foodCreate("Cola"))))
            coEvery { api.updateFood("srv-food-1", any(), any(), any()) } throws
                ApiException(
                    "conflict",
                    409,
                    responseBody = """{"error": "A food with barcode 5449000169327 already exists: \"Coca-Cola Zero\""}""",
                )

            manager.syncPendingQueue()

            assertEquals(
                ParkReason.BARCODE_IN_USE_BY_PREFIX + "Coca-Cola Zero",
                manager.parkedChanges().single().failureReason,
            )
            assertTrue(
                manager.state.value.errors
                    .single()
                    .contains("already used by \"Coca-Cola Zero\""),
            )
        }

    @Test
    fun aConflictWithoutAReadableBodyParksWithTheGenericReason() =
        runTest {
            syncQueue.enqueue(SyncOperation.UpdateFood("srv-food-1", json.encodeToString(foodCreate("Cola"))))
            coEvery { api.updateFood("srv-food-1", any(), any(), any()) } throws ApiException("conflict", 409)

            manager.syncPendingQueue()

            assertEquals(ParkReason.CONFLICT, manager.parkedChanges().single().failureReason)
        }

    private fun insertCachedFood(
        id: String,
        name: String,
    ) {
        userDb.userDataDatabaseQueries.insertFood(
            id = id,
            name = name,
            brand = null,
            calories = 130.0,
            protein = 2.7,
            carbs = 28.0,
            fat = 0.3,
            fiber = 0.4,
            isFavorite = 0L,
            barcode = null,
            jsonData =
                json.encodeToString(
                    TestFixtures.food(id = id, name = name).copy(calories = 130.0, protein = 2.7, carbs = 28.0, fat = 0.3, fiber = 0.4),
                ),
            rating = null,
        )
    }

    private fun entryOf(foodId: String) =
        SyncOperation.CreateEntry(
            json.encodeToString(EntryCreate(mealType = "lunch", servings = 2.0, date = "2024-01-15", foodId = foodId)),
            localId = "temp_e1",
        )

    @Test
    fun discardingARejectedFoodCreateKeepsItsQueuedEntriesAsQuickEntries() =
        runTest {
            insertCachedFood("temp_f1", "Rice")
            enqueueAt(SyncOperation.CreateFood(json.encodeToString(foodCreate()), localId = "temp_f1"), createdAt = 1)
            enqueueAt(entryOf("temp_f1"), createdAt = 2)
            coEvery { api.createFood(any(), any(), any()) } throws ApiException("invalid", 400)
            manager.syncPendingQueue()
            val foodRow = manager.parkedChanges().single { it.operation is SyncOperation.CreateFood }
            assertEquals(2, manager.parkedChanges().size)

            manager.discardParked(foodRow.id)

            val remaining = manager.parkedChanges()
            assertTrue(remaining.isEmpty())
            val entry = syncQueue.all().single().operation as SyncOperation.CreateEntry
            val body = json.decodeFromString<EntryCreate>(entry.body)
            assertNull(body.foodId)
            assertEquals("Rice", body.quickName)
            assertEquals(130.0, body.quickCalories)
            assertEquals(2.0, body.servings)
            assertEquals(1, syncQueue.pendingCount())

            coEvery { api.createEntry(any(), any(), any()) } returns TestFixtures.entry()
            manager.syncPendingQueue()
            coVerify { api.createEntry(match { it.quickName == "Rice" && it.foodId == null }, any(), any()) }
            assertEquals(0, syncQueue.pendingCount())
        }

    @Test
    fun anEntryWhoseFoodCreateIsGoneIsLoggedAsAQuickEntryWhenTheFoodIsCached() =
        runTest {
            insertCachedFood("temp_f1", "Rice")
            enqueueAt(entryOf("temp_f1"), createdAt = 1)
            coEvery { api.createEntry(any(), any(), any()) } returns TestFixtures.entry()

            manager.syncPendingQueue()
            manager.syncPendingQueue()

            assertTrue(
                manager.state.value.conflictNotices
                    .single()
                    .contains("Rice"),
            )
            coVerify { api.createEntry(match { it.quickName == "Rice" && it.foodId == null && it.quickProtein == 2.7 }, any(), any()) }
            assertEquals(0, syncQueue.pendingCount())
            assertEquals(0, syncQueue.failedCount())
        }
}
