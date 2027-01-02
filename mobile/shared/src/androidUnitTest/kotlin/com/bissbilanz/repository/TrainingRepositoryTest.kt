package com.bissbilanz.repository

import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.generated.model.TrainingExercise
import com.bissbilanz.api.generated.model.TrainingExerciseDoc
import com.bissbilanz.api.generated.model.TrainingSession
import com.bissbilanz.mode.AppMode
import com.bissbilanz.sync.ParkReason
import com.bissbilanz.sync.SyncOperation
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.test.appModeManager
import com.bissbilanz.test.inMemoryCacheDatabase
import com.bissbilanz.test.inMemoryUserDataDatabase
import com.bissbilanz.training.ExerciseInfo
import com.bissbilanz.training.ItemMode
import com.bissbilanz.training.SetStatus
import com.bissbilanz.training.TrainingCatalog
import com.bissbilanz.training.emptyTrainingDoc
import com.bissbilanz.training.isoInstant
import com.bissbilanz.training.newTrainingItem
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.mockk
import io.mockk.spyk
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import java.io.File
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class TrainingRepositoryTest {
    private val json = Json { ignoreUnknownKeys = true }
    private val api = mockk<BissbilanzApi>()
    private val db = inMemoryUserDataDatabase()
    private val cacheDb = inMemoryCacheDatabase()
    private val mode = appModeManager(AppMode.SYNCED)
    private val queue = SyncQueue(cacheDb, json, mode)
    private val reported = mutableListOf<Throwable>()
    private val reporter =
        object : ErrorReporter {
            override fun captureException(e: Throwable) {
                reported += e
            }
        }
    private val repository = TrainingRepository(api, db, cacheDb, queue, json, reporter, mode)
    private val today = LocalDate.now()

    private val rules =
        TrainingCatalog
            .parse(
                File("../../training-data/dist/catalog.json").readText(),
                File("../../training-data/dist/activities.json").readText(),
                File("../../training-data/dist/rules.json").readText(),
            ).rules

    private fun workout(
        id: String,
        date: LocalDate = today,
        ended: Boolean = true,
        kg: Double? = null,
    ): TrainingSession {
        val start = Instant.parse("${date}T17:00:00.000Z").toEpochMilli()
        val item =
            newTrainingItem(ExerciseInfo("bench", "Bench", mode = ItemMode.REPS), null, rules).let { item ->
                item.copy(sets = item.sets.map { it.copy(status = SetStatus.DONE, actual = it.actual?.copy(kg = kg)) })
            }
        return TrainingSession(
            id = id,
            date = date.toString(),
            startedAt = isoInstant(start),
            endedAt = if (ended) isoInstant(start + 3_600_000) else null,
            netKcal = null,
            doc = emptyTrainingDoc("strength").copy(items = listOf(item)),
        )
    }

    private fun ownExercise(schemaVersion: Int) =
        TrainingExercise(
            id = "e1",
            name = "Sled push",
            archived = false,
            doc =
                TrainingExerciseDoc(
                    schemaVersion = schemaVersion,
                    equipment = "machine",
                    mode = ItemMode.REPS,
                    perSide = false,
                    contributions = mapOf("quads" to 1.0),
                    alsoInvolved = emptyList(),
                    weightStepKg = null,
                ),
        )

    private fun serverHas(vararg sessions: TrainingSession) {
        coEvery { api.getTrainingSessions(any()) } returns sessions.toList()
        coEvery { api.getTrainingExercises() } returns emptyList()
    }

    private suspend fun ids() = repository.sessions().first().map { it.id }

    @Test
    fun savingAWorkoutTwiceQueuesOnlyTheNewestVersion() =
        runTest {
            repository.saveSession(workout("w1", kg = 80.0))
            repository.saveSession(workout("w1", kg = 90.0))

            val operation = queue.all().single().operation as SyncOperation.UpsertTraining
            assertTrue("\"kg\":90" in operation.body)
            assertTrue("\"endedAt\"" in operation.body)
            assertTrue("\"updatedAt\"" !in operation.body && "\"id\":\"w1\"" !in operation.body)
            assertEquals(
                90.0,
                repository
                    .session("w1")
                    ?.doc
                    ?.items
                    ?.single()
                    ?.sets
                    ?.first()
                    ?.actual
                    ?.kg,
            )
        }

    @Test
    fun aRunningWorkoutSaysThatItHasNoEnd() =
        runTest {
            repository.saveSession(workout("w1", ended = false))

            val operation = queue.all().single().operation as SyncOperation.UpsertTraining
            assertTrue("\"endedAt\":null" in operation.body)
        }

    @Test
    fun aDocumentOfALaterVersionIsWrittenWithTheVersionOfThisBuild() =
        runTest {
            val later = workout("w1")
            repository.saveSession(later.copy(doc = later.doc.copy(schemaVersion = 2)))
            repository.saveExercise(ownExercise(schemaVersion = 2))

            val bodies = queue.all().map { (it.operation as SyncOperation.UpsertTraining).body }
            assertEquals(2, bodies.size)
            assertTrue(bodies.all { "\"schemaVersion\":1" in it })
            assertEquals(1, repository.session("w1")?.doc?.schemaVersion)
        }

    @Test
    fun localModeStoresAWorkoutAndQueuesNothing() =
        runTest {
            mode.setMode(AppMode.LOCAL)

            repository.saveSession(workout("w1"))
            repository.refresh()

            assertEquals(listOf("w1"), ids())
            assertTrue(queue.all().isEmpty())
            coVerify(exactly = 0) { api.getTrainingSessions(any()) }
        }

    @Test
    fun aRefreshKeepsWhatWasNotUploadedAndDropsWhatIsGone() =
        runTest {
            serverHas(workout("deleted-elsewhere"), workout("changed-here"), workout("refused-here"))
            repository.refresh()
            repository.saveSession(workout("changed-here", kg = 100.0))
            repository.saveSession(workout("refused-here", kg = 100.0))
            repository.saveSession(workout("new-here"))
            queue.park(queue.all().first { it.operation.affectedId == "refused-here" }.id, ParkReason.NOT_SUPPORTED)

            serverHas(workout("changed-here", kg = 1.0), workout("new-on-server"))
            repository.refresh()

            assertEquals(setOf("changed-here", "refused-here", "new-here", "new-on-server"), ids().toSet())
            assertEquals(
                100.0,
                repository
                    .session("changed-here")
                    ?.doc
                    ?.items
                    ?.first()
                    ?.sets
                    ?.first()
                    ?.actual
                    ?.kg,
            )
            assertTrue(reported.isEmpty())
        }

    @Test
    fun laterRefreshesAskForTheLastNinetyDaysAndLeaveOlderWorkoutsAlone() =
        runTest {
            val old = today.minusDays(200)
            serverHas(workout("old", old), workout("recent"))
            repository.refresh()
            serverHas()
            repository.refresh()

            coVerify(exactly = 1) { api.getTrainingSessions(null) }
            coVerify(exactly = 1) { api.getTrainingSessions(today.minusDays(90).toString()) }
            assertEquals(listOf("old"), ids())
        }

    @Test
    fun onceAWeekTheWholeHistoryIsReadAgain() =
        runTest {
            serverHas(workout("deleted-elsewhere", today.minusDays(200)))
            repository.refresh()
            serverHas(workout("late-entry", today.minusDays(150)))
            val meta = cacheDb.bissbilanzDatabaseQueries
            val lately = Instant.now().minus(Duration.ofDays(6)).toString()
            meta.upsertSyncMeta(TrainingRepository.SYNC_META, lately)
            repository.refresh()
            assertTrue("deleted-elsewhere" in ids())
            assertEquals(lately, meta.selectSyncMeta(TrainingRepository.SYNC_META).executeAsOne())

            meta.upsertSyncMeta(TrainingRepository.SYNC_META, Instant.now().minus(Duration.ofDays(8)).toString())
            repository.refresh()
            assertEquals(listOf("late-entry"), ids())
            coVerify(exactly = 2) { api.getTrainingSessions(null) }
        }

    @Test
    fun whatIsWrittenAndSentWhileTheServerIsAskedSurvivesItsOlderAnswer() =
        runTest {
            serverHas(workout("deleted"))
            repository.refresh()
            repository.saveSession(workout("sent"))
            coEvery { api.getTrainingSessions(any()) } coAnswers {
                repository.saveSession(workout("finished"))
                repository.deleteSession("deleted")
                queue.all().forEach { queue.remove(it.id) }
                listOf(workout("deleted"))
            }
            repository.refresh()

            assertEquals(setOf("sent", "finished"), ids().toSet())
        }

    @Test
    fun aRefreshThatMeetsAWriteOnItsWayToTheQueueKeepsIt() =
        runTest {
            serverHas(workout("w1", kg = 80.0), workout("w2"))
            repository.refresh()
            val slow = spyk(queue)
            val racing = TrainingRepository(api, db, cacheDb, slow, json, reporter, mode)
            coEvery { slow.enqueueDocument(any()) } coAnswers {
                racing.refresh()
                callOriginal()
            }

            val changed = workout("w1", kg = 90.0)
            racing.saveSession(changed)
            racing.deleteSession("w2")

            assertEquals(listOf("w1"), ids())
            assertEquals(changed.doc, repository.session("w1")?.doc)
        }

    @Test
    fun aRefreshSaysWhetherTheServerAnswered() =
        runTest {
            serverHas()
            assertTrue(repository.refresh())
            coEvery { api.getTrainingSessions(any()) } throws IllegalStateException("down")
            assertFalse(repository.refresh())
        }

    @Test
    fun aWorkoutIsUnsentWhileTheQueueHoldsAChangeToIt() =
        runTest {
            repository.saveSession(workout("w1"))
            assertTrue(repository.isUnsent("w1"))
            assertFalse(repository.isUnsent("w2"))
        }

    @Test
    fun afterAChangeWasGivenUpTheWholeHistoryIsReadAgain() =
        runTest {
            serverHas(workout("old", today.minusDays(200)))
            repository.refresh()
            queue.forgetTrainingRefresh()
            repository.refresh()

            coVerify(exactly = 2) { api.getTrainingSessions(null) }
        }

    @Test
    fun lastTimeIsTheNewestFinishedWorkoutWithTheExercise() =
        runTest {
            repository.saveSession(workout("older", today.minusDays(7), kg = 70.0))
            repository.saveSession(workout("newer", today.minusDays(2), kg = 80.0))
            repository.saveSession(workout("running", ended = false, kg = 90.0))

            assertEquals("newer", repository.lastTime("bench")?.sessionId)
            assertEquals(
                80.0,
                repository
                    .lastTime("bench")
                    ?.sets
                    ?.first()
                    ?.actual
                    ?.kg,
            )
            assertEquals("older", repository.lastTime("bench", exceptSessionId = "newer")?.sessionId)
            assertNull(repository.lastTime("squat"))
        }

    @Test
    fun theBodyWeightIsTheNewestUpToTheDay() =
        runTest {
            fun weigh(
                id: String,
                date: String,
                kg: Double,
            ) = db.userDataDatabaseQueries.insertWeightEntry(id, date, kg, null, "{}")
            weigh("a", "2026-01-01", 80.0)
            weigh("b", "2026-02-01", 79.0)
            weigh("c", "2026-03-01", 78.0)

            assertEquals(79.0, repository.bodyWeightOn("2026-02-15"))
            assertNull(repository.bodyWeightOn("2025-12-31"))
        }

    @Test
    fun deletingAWorkoutQueuesTheDeleteInsteadOfItsWaitingWrite() =
        runTest {
            repository.saveSession(workout("w1"))
            repository.deleteSession("w1")

            assertTrue(ids().isEmpty())
            assertEquals("DeleteTraining", queue.all().single().operation::class.simpleName)
        }
}
