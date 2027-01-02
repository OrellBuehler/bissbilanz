package com.bissbilanz.android.training

import android.app.Application
import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.generated.model.TrainingItem
import com.bissbilanz.api.generated.model.TrainingSession
import com.bissbilanz.repository.TrainingRepository
import com.bissbilanz.training.ExerciseInfo
import com.bissbilanz.training.TrainingCatalog
import com.bissbilanz.training.WorkoutEvent
import com.bissbilanz.training.WorkoutState
import com.bissbilanz.training.applyEvent
import com.bissbilanz.training.doneSets
import com.bissbilanz.training.newTrainingItem
import com.bissbilanz.training.newWorkout
import com.bissbilanz.training.toSession
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.mockk
import io.mockk.slot
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.io.IOException
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Clock
import kotlin.time.Duration
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Instant

/** The running workout must survive a killed process, a full disk and being forgotten. */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = Application::class)
class WorkoutStoreTest {
    @get:Rule
    val folder = TemporaryFolder()

    private val json = Json { ignoreUnknownKeys = true }
    private val reported = mutableListOf<Throwable>()
    private val reporter =
        object : ErrorReporter {
            override fun captureException(e: Throwable) {
                reported += e
            }
        }
    private val repository = mockk<TrainingRepository>(relaxed = true) { coEvery { bodyWeightOn(any()) } returns 80.0 }
    private val catalog =
        TrainingCatalog.parse(
            File("../../training-data/dist/catalog.json").readText(),
            File("../../training-data/dist/activities.json").readText(),
            File("../../training-data/dist/rules.json").readText(),
        )
    private val assets = mockk<TrainingAssets> { coEvery { catalog() } returns catalog }
    private val directory get() = File(folder.root, "training")

    private fun file() = WorkoutDraftFile(directory, json, reporter)

    /** A new process: nothing but the files is left of the one before. */
    private fun TestScope.store(file: WorkoutDraftFile = file()) =
        WorkoutStore(file, repository, assets, reporter, backgroundScope, StandardTestDispatcher(testScheduler))

    private fun squat(): TrainingItem {
        val exercise = catalog.exerciseById.getValue("barbell-back-squat")
        return newTrainingItem(ExerciseInfo.of(exercise, exercise.name.en, catalog.rules), null, catalog.rules)
    }

    private fun WorkoutStore.finishSet(index: Int) {
        val set =
            assertNotNull(workout.value)
                .doc.items
                .first()
                .sets[index]
        assertTrue(dispatch(WorkoutEvent.Done(set.id)))
    }

    /** A workout whose only set was done [ago], as an app killed right after would leave it. */
    private fun abandoned(
        ago: Duration,
        done: Boolean = true,
    ): WorkoutState {
        val at = (Clock.System.now() - ago).toEpochMilliseconds()
        val item = squat()
        val state = newWorkout(at - 10.minutes.inWholeMilliseconds, "2026-11-30", null, items = listOf(item))
        return if (done) state.applyEvent(WorkoutEvent.Done(item.sets.first().id), at) else state
    }

    @Test
    fun aKilledAppGoesOnWhereItWas() =
        runTest {
            val first = store()
            first.start("Legs", listOf(squat()))
            first.finishSet(0)
            first.setNotes("Left knee fine")
            runCurrent()

            val second = store()
            assertFalse(second.loaded.value)
            second.load()

            assertEquals(first.workout.value, second.workout.value)
            val state = assertNotNull(second.workout.value)
            assertEquals("Left knee fine", state.doc.notes)
            assertEquals(80.0, state.doc.bodyWeightKg)
            assertNotNull(state.rest, "the rest goes on from its end, not from a counter")
            assertTrue(reported.isEmpty())
        }

    @Test
    fun startingWhileOneRunsKeepsTheRunningOne() =
        runTest {
            val store = store()
            val running = store.start("Legs", listOf(squat()))

            assertEquals(running, store.start("Push"))
        }

    @Test
    fun finishingStoresTheWorkoutAndClearsTheDraft() =
        runTest {
            val saved = slot<TrainingSession>()
            coEvery { repository.saveSession(capture(saved)) } returns Unit
            val store = store()
            store.start("Legs", listOf(squat()))
            store.finishSet(0)

            val session = assertNotNull(store.finish())

            assertEquals(session, saved.captured)
            assertNotNull(session.endedAt)
            assertEquals(1, session.doneSets.size)
            assertNull(store.workout.value)
            assertNull(file().read())
        }

    @Test
    fun aFailedSaveKeepsTheWorkoutRunning() =
        runTest {
            coEvery { repository.saveSession(any()) } throws IOException("disk full")
            val store = store()
            store.start(items = listOf(squat()))

            assertTrue(runCatching { store.finish() }.isFailure)
            runCurrent()

            assertNotNull(store.workout.value)
            assertNotNull(file().read())
        }

    @Test
    fun aDraftThatCannotBeWrittenIsSaidAndKeptInMemory() =
        runTest {
            val broken = WorkoutDraftFile(folder.newFile("in-the-way"), json, reporter)
            val store = store(broken)

            store.start(items = listOf(squat()))
            runCurrent()

            assertTrue(store.unsaved.value)
            assertNotNull(store.workout.value)
            assertEquals(1, reported.size)
        }

    @Test
    fun anUnreadableDraftIsPutAsideNotDeleted() =
        runTest {
            directory.mkdirs()
            File(directory, "workout.json").writeText("{\"state\":")
            val store = store()

            store.load()

            assertNull(store.workout.value)
            assertTrue(store.loaded.value)
            assertEquals(1, reported.size)
            val aside = directory.listFiles().orEmpty().single()
            assertTrue(aside.name.startsWith("unreadable-"))
            assertEquals("{\"state\":", aside.readText())
        }

    @Test
    fun aCopyGoesToTheServerAtMostEveryFiveMinutes() =
        runTest {
            val store = store()
            store.start(items = listOf(squat()))

            store.upload()
            store.upload()
            runCurrent()

            coVerify(exactly = 1) { repository.saveSession(match { it.endedAt == null }) }
        }

    @Test
    fun anEmptyWorkoutIsNeverSentAndDiscardingItAsksNothingOfTheServer() =
        runTest {
            val store = store()
            store.start()
            store.upload()
            runCurrent()

            store.discard()

            assertNull(store.workout.value)
            coVerify(exactly = 0) { repository.saveSession(any()) }
            coVerify(exactly = 0) { repository.deleteSession(any()) }
        }

    @Test
    fun anEmptiedWorkoutReplacesItsFullerCopyOnTheServer() =
        runTest {
            file().write(WorkoutDraft(abandoned(ago = 1.hours).let { it.copy(doc = it.doc.copy(items = emptyList())) }, uploadedAt = 1))
            val store = store()
            store.load()

            store.upload()
            runCurrent()

            coVerify(exactly = 1) { repository.saveSession(match { it.doc.items.isEmpty() }) }
        }

    @Test
    fun discardingAnUploadedWorkoutDeletesTheCopy() =
        runTest {
            val store = store()
            val id = store.start(items = listOf(squat())).id
            store.upload()
            runCurrent()

            store.discard()

            coVerify(exactly = 1) { repository.deleteSession(id) }
        }

    @Test
    fun aWorkoutForgottenForADayEndsAtItsLastSet() =
        runTest {
            val state = abandoned(ago = 25.hours)
            file().write(WorkoutDraft(state))
            val saved = slot<TrainingSession>()
            coEvery { repository.saveSession(capture(saved)) } returns Unit

            store().closeForgotten()
            runCurrent()

            assertEquals(
                state.doc.items
                    .first()
                    .sets
                    .first()
                    .doneAt,
                saved.captured.endedAt,
            )
            assertNull(file().read())
        }

    @Test
    fun aForgottenWorkoutWithoutASetIsDroppedAndARecentOneLeftAlone() =
        runTest {
            file().write(WorkoutDraft(abandoned(ago = 25.hours, done = false)))
            store().closeForgotten()
            runCurrent()
            assertNull(file().read())

            file().write(WorkoutDraft(abandoned(ago = 3.hours)))
            store().closeForgotten()
            runCurrent()
            assertNotNull(file().read())
            coVerify(exactly = 0) { repository.saveSession(any()) }
        }

    /** A workout whose copy was sent; another device left [revision] of it, null when it deleted it. */
    private fun sent(
        ago: Duration,
        revision: (Int) -> Int?,
    ) {
        val state = abandoned(ago)
        val copy = state.toSession(null)
        file().write(WorkoutDraft(state, uploadedAt = 1, uploadedRev = state.doc.rev))
        coEvery { repository.refresh() } returns true
        coEvery { repository.session(state.id) } returns
            revision(state.doc.rev)?.let { copy.copy(doc = copy.doc.copy(rev = it)) }
    }

    @Test
    fun whatAnotherDeviceDidToAForgottenWorkoutWins() =
        runTest {
            for (ago in listOf(3.hours, 25.hours)) {
                for (change in listOf<(Int) -> Int?>({ null }, { it + 1 })) {
                    sent(ago, change)
                    store().closeForgotten()
                    runCurrent()
                    assertNull(file().read())
                }
            }
            coVerify(exactly = 0) { repository.saveSession(any()) }
            coVerify(exactly = 0) { repository.deleteSession(any()) }
        }

    @Test
    fun aForgottenWorkoutNobodyElseTouchedEndsAsUsual() =
        runTest {
            sent(3.hours) { it }
            store().closeForgotten()
            runCurrent()
            assertNotNull(file().read())

            sent(25.hours) { it }
            store().closeForgotten()
            runCurrent()
            assertNull(file().read())
            coVerify(exactly = 1) { repository.saveSession(match { it.endedAt != null }) }
        }

    @Test
    fun withoutAnAnswerFromTheServerAWorkoutItKnowsStaysOpen() =
        runTest {
            sent(25.hours) { null }
            coEvery { repository.refresh() } returns false

            store().closeForgotten()
            runCurrent()

            assertNotNull(file().read())
            coVerify(exactly = 0) { repository.saveSession(any()) }
        }

    /** Does a second set at the time of the first one, so the copy that was sent lacks it. */
    private fun addUnsentSet() {
        val draft = assertNotNull(file().read())
        val sets =
            draft.state.doc.items
                .first()
                .sets
        val at = Instant.parse(assertNotNull(sets[0].doneAt)).toEpochMilliseconds()
        file().write(draft.copy(state = draft.state.applyEvent(WorkoutEvent.Done(sets[1].id), at)))
    }

    @Test
    fun aQuietWorkoutIsOnlySentOnceTheServerSaidThatNobodyChangedIt() =
        runTest {
            sent(3.hours) { it }
            coEvery { repository.saveSession(any()) } answers {
                val saved = firstArg<TrainingSession>()
                coEvery { repository.session(saved.id) } returns saved
            }
            addUnsentSet()
            val store = store()
            store.load()

            store.upload()
            runCurrent()
            coVerify(exactly = 0) { repository.saveSession(any()) }

            repeat(2) {
                store.closeForgotten()
                runCurrent()
            }
            coVerify(exactly = 1) { repository.saveSession(match { it.doneSets.size == 2 && it.endedAt == null }) }
            assertNotNull(store.workout.value)
        }

    @Test
    fun endingAForgottenWorkoutByHandAsksTheServerFirst() =
        runTest {
            sent(3.hours) { it + 1 }
            assertTrue(store().finishForgotten())
            runCurrent()
            assertNull(file().read())
            coVerify(exactly = 0) { repository.saveSession(any()) }

            sent(3.hours) { it }
            coEvery { repository.refresh() } returns false
            assertFalse(store().finishForgotten())
            runCurrent()
            assertNotNull(file().read())
            coVerify(exactly = 0) { repository.saveSession(any()) }

            coEvery { repository.refresh() } returns true
            assertTrue(store().finishForgotten())
            runCurrent()
            assertNull(file().read())
            coVerify(exactly = 1) { repository.saveSession(match { it.endedAt != null }) }
        }

    @Test
    fun signingOutWritesNothingOverAQuietWorkoutWithoutAnAnswer() =
        runTest {
            sent(3.hours) { it }
            coEvery { repository.refresh() } returns false
            coEvery { repository.isUnsent(any()) } returns false
            assertTrue(store().handOver { })

            addUnsentSet()
            assertFalse(store().handOver { })
            coVerify(exactly = 0) { repository.saveSession(any()) }
        }

    @Test
    fun beforeSigningOutTheWorkoutIsSentAsItIsNow() =
        runTest {
            val store = store()
            assertTrue(store.handOver { error("nothing to deliver") })

            val id = store.start(items = listOf(squat())).id
            store.upload()
            runCurrent()
            store.finishSet(0)
            var delivered = 0
            coEvery { repository.isUnsent(id) } returnsMany listOf(true, false)

            assertFalse(store.handOver { delivered++ })
            assertTrue(store.handOver { delivered++ })

            runCurrent()
            assertEquals(2, delivered)
            coVerify(exactly = 1) { repository.saveSession(match { it.doneSets.size == 1 && it.endedAt == null }) }
            assertEquals(
                store.workout.value
                    ?.doc
                    ?.rev,
                file().read()?.uploadedRev,
            )
        }

    @Test
    fun signingOutWipesTheDraftAndWhatWasPutAside() =
        runTest {
            val store = store()
            store.start(items = listOf(squat()))
            runCurrent()
            File(directory, "unreadable-1.json").writeText("{}")

            store.wipe()

            assertNull(store.workout.value)
            assertFalse(directory.exists())
        }
}
