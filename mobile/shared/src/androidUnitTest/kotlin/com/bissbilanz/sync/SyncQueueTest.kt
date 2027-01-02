package com.bissbilanz.sync

import app.cash.sqldelight.driver.jdbc.sqlite.JdbcSqliteDriver
import com.bissbilanz.cache.BissbilanzDatabase
import com.bissbilanz.mode.AppMode
import com.bissbilanz.test.appModeManager
import com.bissbilanz.training.TrainingKind
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Clock

class SyncQueueTest {
    private lateinit var db: BissbilanzDatabase
    private lateinit var queue: SyncQueue
    private val json = Json { ignoreUnknownKeys = true }

    @BeforeTest
    fun setup() {
        val driver = JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY)
        BissbilanzDatabase.Schema.create(driver)
        db = BissbilanzDatabase(driver)
        queue = SyncQueue(db, json, appModeManager())
    }

    @Test
    fun removeWithFollowUpSignalsTheQueuedFollowUp() =
        runTest {
            queue.enqueue(SyncOperation.CreateEntry("{}", localId = "temp_e1"))
            val drained = queue.drain().single()
            val signals = mutableListOf<Unit>()
            val collector =
                backgroundScope.launch(
                    UnconfinedTestDispatcher(testScheduler),
                ) { queue.enqueueSignal.collect { signals += it } }

            queue.removeWithFollowUp(drained.id, queue.currentGeneration()) { listOf(SyncOperation.DeleteEntry("srv-1")) }

            assertEquals(1, signals.size)
            collector.cancel()
        }

    @Test
    fun removeWithFollowUpQueuesNothingOnceTheQueueWasCleared() =
        runTest {
            queue.enqueue(SyncOperation.CreateEntry("{}", localId = "temp_e1"))
            val drained = queue.drain().single()
            val generation = queue.currentGeneration()
            queue.clear()

            var called = false
            val queued =
                queue.removeWithFollowUp(drained.id, generation) {
                    called = true
                    listOf(SyncOperation.DeleteEntry("srv-1"))
                }

            assertTrue(queued.isEmpty())
            assertEquals(false, called)
            assertEquals(0, queue.pendingCount())
        }

    @Test
    fun removeWithFollowUpQueuesNothingInLocalMode() =
        runTest {
            db.bissbilanzDatabaseQueries.insertSyncQueueItem("""{"type":"delete_entry","id":"e1"}""", 0, "entries", "e1", "k", "t")
            val localQueue = SyncQueue(db, json, appModeManager(AppMode.LOCAL))
            val id = localQueue.all().single().id

            localQueue.removeWithFollowUp(id, localQueue.currentGeneration()) { listOf(SyncOperation.DeleteEntry("srv-1")) }

            assertTrue(localQueue.all().isEmpty())
        }

    @Test
    fun remapsOlderThanTheRetentionArePruned() =
        runTest {
            val old = Clock.System.now().toEpochMilliseconds() - 31L * 24 * 60 * 60 * 1000
            db.bissbilanzDatabaseQueries.upsertTempIdRemap("temp_old", "srv-old", old)

            queue.recordTempIdRemap("temp_new", "srv-new")

            assertEquals("temp_old", queue.resolveId("temp_old"))
            assertEquals("srv-new", queue.resolveId("temp_new"))
        }

    @Test
    fun removeWithFollowUpQueuesTheFollowUpAndDropsTheRow() =
        runTest {
            queue.enqueue(SyncOperation.CreateEntry("{}", localId = "temp_e1"))
            val drained = queue.drain().single()

            val queued =
                queue.removeWithFollowUp(drained.id, queue.currentGeneration()) { row ->
                    assertEquals(drained.id, row?.id)
                    listOf(SyncOperation.DeleteEntry("srv-1"))
                }

            assertEquals(listOf(SyncOperation.DeleteEntry("srv-1")), queued)
            val remaining = queue.all().single()
            assertEquals(SyncOperation.DeleteEntry("srv-1"), remaining.operation)
        }

    @Test
    fun removeWithFollowUpSeesARowRemovedWhileInFlight() =
        runTest {
            queue.enqueue(SyncOperation.CreateEntry("{}", localId = "temp_e1"))
            val drained = queue.drain().single()
            queue.removeByAffected("entries", "temp_e1")

            var seen: QueuedRequest? = drained
            queue.removeWithFollowUp(drained.id, queue.currentGeneration()) { row ->
                seen = row
                emptyList()
            }

            assertNull(seen)
            assertEquals(0, queue.pendingCount())
        }

    @Test
    fun aDocumentWriteReplacesTheOlderOnesOfTheSameDocument() =
        runTest {
            fun write(
                id: String,
                body: String,
            ) = SyncOperation.UpsertTraining(TrainingKind.SESSION, id, body)
            queue.enqueueDocument(write("w1", "a"))
            queue.enqueueDocument(write("w2", "other"))
            val first = queue.drain().first()
            queue.park(first.id, "HTTP 400")

            queue.enqueueDocument(write("w1", "b"))

            val rows = queue.all()
            assertEquals(listOf("other", "b"), rows.map { (it.operation as SyncOperation.UpsertTraining).body })
            assertEquals(0, queue.failedCount())
            assertNotEquals(first.idempotencyKey, rows.last().idempotencyKey)
            assertEquals(false, queue.contains(first.id))
            assertTrue(queue.contains(rows.last().id))
        }

    @Test
    fun aDocumentDeleteReplacesItsWaitingWrite() =
        runTest {
            queue.enqueueDocument(SyncOperation.UpsertTraining(TrainingKind.SESSION, "w1", "a"))
            queue.enqueueDocument(SyncOperation.DeleteTraining(TrainingKind.SESSION, "w1"))
            queue.enqueueDocument(SyncOperation.UpsertTraining(TrainingKind.EXERCISE, "w1", "same id, other kind"))

            assertEquals(
                listOf("DeleteTraining", "UpsertTraining"),
                queue.all().map { it.operation::class.simpleName },
            )
        }

    @Test
    fun enqueueAndDrainReturnsQueuedOperations() =
        runTest {
            queue.enqueue(SyncOperation.CreateFood("""{"name":"Rice"}""", localId = "temp_1"))
            queue.enqueue(SyncOperation.DeleteEntry("e1"))

            val drained = queue.drain()

            assertEquals(2, drained.size)
            val create = drained[0].operation as SyncOperation.CreateFood
            assertEquals("""{"name":"Rice"}""", create.body)
            assertEquals("temp_1", create.localId)
            val delete = drained[1].operation as SyncOperation.DeleteEntry
            assertEquals("e1", delete.id)
        }

    @Test
    fun nextRetryAtIsNullWhenNothingIsBackedOff() =
        runTest {
            queue.enqueue(SyncOperation.DeleteFood("f1"))

            assertNull(queue.nextRetryAt())
        }

    @Test
    fun nextRetryAtReturnsTheSoonestFutureGate() =
        runTest {
            queue.enqueue(SyncOperation.DeleteFood("f1"))
            queue.enqueue(SyncOperation.DeleteFood("f2"))
            queue.enqueue(SyncOperation.DeleteFood("f3"))
            val ids = queue.all().map { it.id }
            val now = Clock.System.now().toEpochMilliseconds()
            queue.setNextAttemptAt(ids[0], now + 60_000)
            queue.setNextAttemptAt(ids[1], now + 5_000)
            // Already due — must not win over the two future gates.
            queue.setNextAttemptAt(ids[2], now - 5_000)

            assertEquals(now + 5_000, queue.nextRetryAt())
        }

    @Test
    fun drainExcludesInProgressItems() =
        runTest {
            queue.enqueue(SyncOperation.DeleteFood("f1"))

            val first = queue.drain()
            val second = queue.drain()

            assertEquals(1, first.size)
            assertTrue(second.isEmpty())
        }

    @Test
    fun releaseForRetryMakesItemDrainableAgain() =
        runTest {
            queue.enqueue(SyncOperation.DeleteFood("f1"))
            val first = queue.drain().single()

            queue.releaseForRetry(first.id)

            assertEquals(1, queue.drain().size)
        }

    @Test
    fun removeDeletesItem() =
        runTest {
            queue.enqueue(SyncOperation.DeleteFood("f1"))
            val drained = queue.drain().single()

            queue.remove(drained.id)

            assertEquals(0, queue.pendingCount())
            assertTrue(queue.drain().isEmpty())
        }

    @Test
    fun incrementAndGetRetryCountIncrements() =
        runTest {
            queue.enqueue(SyncOperation.DeleteFood("f1"))
            val id = queue.drain().single().id

            assertEquals(1, queue.incrementAndGetRetryCount(id))
            assertEquals(2, queue.incrementAndGetRetryCount(id))
            assertEquals(3, queue.incrementAndGetRetryCount(id))
        }

    @Test
    fun findByAffectedReturnsOnlyMatchingItems() =
        runTest {
            queue.enqueue(SyncOperation.CreateFood("""{"name":"Rice"}""", localId = "temp_1"))
            queue.enqueue(SyncOperation.CreateFood("""{"name":"Oats"}""", localId = "temp_2"))
            // Same id but different table must not match.
            queue.enqueue(SyncOperation.UpdateEntry("temp_1", "{}"))

            val matches = queue.findByAffected("foods", "temp_1")

            assertEquals(1, matches.size)
            val op = matches.single().operation as SyncOperation.CreateFood
            assertEquals("""{"name":"Rice"}""", op.body)
        }

    @Test
    fun findByAffectedReturnsEmptyListWhenNothingMatches() =
        runTest {
            queue.enqueue(SyncOperation.CreateFood("{}", localId = "temp_1"))

            assertTrue(queue.findByAffected("foods", "temp_2").isEmpty())
        }

    @Test
    fun replaceOperationRewritesStoredOperation() =
        runTest {
            queue.enqueue(SyncOperation.CreateFood("""{"name":"Rice"}""", localId = "temp_1"))
            val queued = queue.findByAffected("foods", "temp_1").single()

            queue.replaceOperation(
                queued.id,
                SyncOperation.CreateFood("""{"name":"Brown Rice"}""", localId = "temp_1"),
            )

            val drained = queue.drain().single().operation as SyncOperation.CreateFood
            assertEquals("""{"name":"Brown Rice"}""", drained.body)
            assertEquals("temp_1", drained.localId)
        }

    @Test
    fun removeByAffectedDeletesMatchingItems() =
        runTest {
            queue.enqueue(SyncOperation.CreateFood("{}", localId = "temp_1"))
            queue.enqueue(SyncOperation.CreateFood("{}", localId = "temp_2"))

            queue.removeByAffected("foods", "temp_1")

            assertEquals(1, queue.pendingCount())
            val remaining = queue.drain().single().operation as SyncOperation.CreateFood
            assertEquals("temp_2", remaining.localId)
        }

    @Test
    fun unparkGivesTheChangeAFreshIdempotencyKeyAndKeepsItsEditTime() =
        runTest {
            queue.enqueue(SyncOperation.DeleteEntry("e1"))
            queue.enqueue(SyncOperation.DeleteEntry("e2"))
            val (first, second) = queue.drain()
            queue.park(first.id, "HTTP 405")
            queue.park(second.id, "HTTP 405")

            queue.unpark(first.id)

            val afterOne = queue.all().associateBy { it.id }
            assertNull(afterOne.getValue(first.id).failedAt)
            assertNotEquals(first.idempotencyKey, afterOne.getValue(first.id).idempotencyKey)
            assertEquals(first.clientEditedAt, afterOne.getValue(first.id).clientEditedAt)
            assertEquals(second.idempotencyKey, afterOne.getValue(second.id).idempotencyKey)
            assertNotNull(afterOne.getValue(second.id).failedAt)

            queue.unpark()

            val afterAll = queue.all().associateBy { it.id }
            assertTrue(afterAll.values.all { it.failedAt == null })
            assertNotEquals(second.idempotencyKey, afterAll.getValue(second.id).idempotencyKey)
            assertEquals(second.clientEditedAt, afterAll.getValue(second.id).clientEditedAt)
            assertNotEquals(afterAll.getValue(first.id).idempotencyKey, afterAll.getValue(second.id).idempotencyKey)
        }

    @Test
    fun unparkLeavesAPendingChangeAlone() =
        runTest {
            queue.enqueue(SyncOperation.DeleteEntry("e1"))
            val pending = queue.all().single()

            queue.unpark(pending.id)

            assertEquals(pending.idempotencyKey, queue.all().single().idempotencyKey)
        }

    @Test
    fun enqueueIsNoOpInLocalMode() =
        runTest {
            // In Local mode the DB is the primary store; the login migrator uploads
            // cache state, so queued ops would double-apply.
            val localQueue = SyncQueue(db, json, appModeManager(AppMode.LOCAL))

            localQueue.enqueue(SyncOperation.CreateFood("{}", localId = "temp_1"))

            assertEquals(0, localQueue.pendingCount())
            assertTrue(localQueue.drain().isEmpty())
        }

    @Test
    fun enqueueWorksWhenModeIsSynced() =
        runTest {
            val syncedQueue = SyncQueue(db, json, appModeManager(AppMode.SYNCED))

            syncedQueue.enqueue(SyncOperation.DeleteEntry("e1"))

            assertEquals(1, syncedQueue.pendingCount())
        }

    @Test
    fun createOperationWithoutLocalIdDecodesFromLegacyJson() =
        runTest {
            // Old queued rows were serialized before localId existed.
            val legacy = """{"type":"create_food","body":"{}"}"""
            db.bissbilanzDatabaseQueries.insertSyncQueueItem(
                operation = legacy,
                createdAt = 0,
                affectedTable = "foods",
                affectedId = null,
                idempotencyKey = null,
                clientEditedAt = null,
            )

            val drained = queue.drain().single().operation as SyncOperation.CreateFood

            assertEquals(null, drained.localId)
        }
}
