package com.bissbilanz.training

import com.bissbilanz.api.generated.model.TrainingEnergy
import com.bissbilanz.api.generated.model.TrainingExercise
import com.bissbilanz.api.generated.model.TrainingExerciseDoc
import com.bissbilanz.api.generated.model.TrainingItem
import com.bissbilanz.api.generated.model.TrainingSession
import com.bissbilanz.api.generated.model.TrainingSet
import com.bissbilanz.api.generated.model.TrainingSetActual
import kotlinx.coroutines.test.runTest
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The same cases as the web's `tests/training/session.test.ts`. */
class TrainingSessionsTest {
    private val catalog = TrainingCatalog.parse(dist("catalog.json"), dist("activities.json"), dist("rules.json"))
    private val rules = catalog.rules
    private val bench =
        ExerciseInfo("bench-press", "Bench press", "barbell", ItemMode.REPS, restSec = 120, weightStepKg = 2.5)

    private fun dist(file: String) = File("../../training-data/dist/$file").readText()

    private fun set(
        id: String,
        kind: String = SetKind.WORK,
        status: String = SetStatus.DONE,
        kg: Double? = 80.0,
        reps: Int? = 8,
    ) = TrainingSet(
        id = id,
        kind = kind,
        target = null,
        actual = if (status == SetStatus.DONE) TrainingSetActual(kg = kg, reps = reps) else null,
        effort = null,
        status = status,
        startedAt = null,
        doneAt = if (status == SetStatus.DONE) "2026-03-02T17:05:00.000Z" else null,
        heart = null,
    )

    private fun item(
        id: String,
        exerciseId: String,
        sets: List<TrainingSet>,
    ) = TrainingItem(id, exerciseId, exerciseId, null, ItemMode.REPS, false, 90, null, null, sets)

    private fun session(
        id: String,
        items: List<TrainingItem>,
        activity: String = ACTIVITY_STRENGTH,
    ) = TrainingSession(
        id = id,
        date = "2026-03-02",
        startedAt = "2026-03-02T17:00:00.000Z",
        endedAt = "2026-03-02T18:00:00.000Z",
        netKcal = null,
        doc = emptyTrainingDoc(activity).copy(items = items),
    )

    private val benchSets = listOf(set("w1", SetKind.WARMUP, kg = 40.0, reps = 10), set("a1"), set("a2", reps = 7))
    private val benchDay = session("s1", listOf(item("i1", "bench-press", benchSets)))

    private fun entry(bodyWeightKg: Double?) =
        CardioEntry("c1", "running", "2026-03-02", "2026-03-02T17:00:00.000Z", 30, 5000.0, null, bodyWeightKg, null)

    @Test
    fun aNewExerciseStartsWithTheUsualSets() {
        val item = newTrainingItem(bench, null, rules)

        assertEquals(rules.defaults.sets, item.sets.size)
        assertEquals(TrainingSetActual(reps = rules.defaults.reps.first()), item.sets.first().actual)
        assertEquals(
            item.sets.size,
            item.sets
                .map { it.id }
                .toSet()
                .size,
        )
    }

    @Test
    fun aKnownExerciseTakesOverTheSetsOfLastTime() {
        val item = newTrainingItem(bench, benchDay.lastSetsOf("bench-press"), rules)

        assertEquals(listOf(SetKind.WARMUP, SetKind.WORK, SetKind.WORK), item.sets.map { it.kind })
        assertEquals(benchSets.map { it.actual }, item.sets.map { it.actual })
        assertTrue(item.sets.all { it.status == SetStatus.OPEN && it.doneAt == null })
    }

    @Test
    fun aKnownExerciseTakesOverRestWeightStepAndNoteOfLastTime() {
        val day =
            session("s", listOf(item("i", "bench-press", benchSets).copy(restSec = 0, weightStepKg = 1.25, note = "Rack 7")))

        val item = newTrainingItem(bench, day.lastSetsOf("bench-press"), rules)
        assertEquals(0, item.restSec)
        assertEquals("Rack 7", item.note)
        assertEquals(1.25, item.weightStepOf(bench))

        val first = newTrainingItem(bench, null, rules)
        assertEquals(120, first.restSec)
        assertNull(first.weightStepKg)
        assertNull(first.note)
        assertEquals(2.5, first.weightStepOf(bench))
    }

    @Test
    fun aCardioMachineIsOneSetWithoutValues() {
        val item = newTrainingItem(ExerciseInfo("rowing-machine", "Rowing", mode = ItemMode.CARDIO), null, rules)

        assertNull(item.sets.single().actual)
    }

    @Test
    fun lastTimeOnlyCountsFinishedWorkoutsAndDoneSets() {
        assertNull(benchDay.copy(endedAt = null).lastSetsOf("bench-press"))
        assertNull(benchDay.lastSetsOf("squat"))
        assertNull(session("s", listOf(item("i", "bench-press", listOf(set("a", status = SetStatus.SKIPPED))))).lastSetsOf("bench-press"))
    }

    @Test
    fun repeatingKeepsTheOpenSetsAndNotTheSkippedOnes() =
        runTest {
            val sets =
                listOf(set("a"), set("b", status = SetStatus.OPEN), set("c", status = SetStatus.OPEN), set("d", status = SetStatus.SKIPPED))
            val cutShort =
                session(
                    "s",
                    listOf(
                        item("i1", "bench-press", sets).copy(restSec = 200, weightStepKg = 5.0, note = "Bank flach", group = "g"),
                        item("i2", "gone", listOf(set("e"))).copy(name = "An old one", group = "g"),
                    ),
                )

            val (first, second) =
                cutShort.repeatItems(rules, { id -> bench.takeIf { it.id == id } }, { benchDay.lastSetsOf(it) })

            assertEquals(listOf(8, 7, 7), first.sets.map { it.actual?.reps })
            assertEquals(200, first.restSec)
            assertEquals(5.0, first.weightStepKg)
            assertEquals("Bank flach", first.note)
            assertEquals(first.group, second.group)
            assertNotEquals("g", first.group)
            assertEquals("An old one", second.name)
        }

    @Test
    fun everySetOfExercisesIsOfferedOnce() {
        val other = session("s2", listOf(item("x", "squat", listOf(set("y")))))
        val run = session("s3", emptyList(), activity = "running")

        assertEquals(listOf("s1", "s2"), listOf(benchDay, run, other, benchDay.copy(id = "old")).distinctWorkouts().map { it.id })
        assertEquals(listOf("bench-press", "running", "squat"), listOf(benchDay, run, other, benchDay).recentExerciseIds())
    }

    @Test
    fun aRunGetsItsEndItsMinutesAndItsCalories() {
        val run = entry(70.0).toSession(catalog)

        assertEquals("2026-03-02T17:30:00.000Z", run.endedAt)
        assertEquals(30.0, run.doc.cardio?.hardMin)
        assertTrue((run.netKcal ?: 0) > 200)
        assertEquals(ENERGY_ESTIMATE, run.doc.energy?.source)
        assertEquals(30, run.durationMinutes)
        assertNull(entry(null).toSession(catalog).netKcal)
    }

    @Test
    fun changingARunKeepsWhatTheFormDoesNotShow() {
        val run = entry(70.0).toSession(catalog)
        val known =
            run.copy(
                startedAt = "2026-03-02T17:00:12.000Z",
                endedAt = "2026-03-02T17:30:31.000Z",
                netKcal = 321,
                doc = run.doc.copy(name = "Evening run", energy = TrainingEnergy(met = 9.0, source = ENERGY_MANUAL)),
            )
        val same = entry(70.0).copy(startedAt = known.startedAt, notes = "Windy")

        val edited = same.toSession(catalog, known)

        assertEquals(known.endedAt, edited.endedAt)
        assertEquals(321, edited.netKcal)
        assertEquals("Evening run", edited.doc.name)
        assertEquals("Windy", edited.doc.notes)
        assertEquals(run.doc.rev + 1, edited.doc.rev)
        assertEquals("2026-03-02T17:45:12.000Z", same.copy(minutes = 45).toSession(catalog, known).endedAt)
    }

    @Test
    fun editingAPastWorkoutKeepsItsEndAndHandTypedCalories() {
        val manual =
            benchDay.copy(
                netKcal = 321,
                doc = benchDay.doc.copy(bodyWeightKg = 70.0, energy = TrainingEnergy(met = 3.5, source = ENERGY_MANUAL)),
            )

        val edited = manual.edited(listOf(WorkoutEvent.Edit("a2", mapOf(SetField.REPS to 9.0))), catalog)

        assertEquals(manual.endedAt, edited.endedAt)
        assertEquals(listOf(10, 8, 9), edited.doneSets.map { it.actual?.reps })
        assertEquals(321, edited.netKcal)
        assertEquals("2026-03-02T17:05:00.000Z", benchDay.copy(endedAt = null).edited(emptyList(), catalog).endedAt)
    }

    @Test
    fun aSetTakenBackInAPastWorkoutKeepsItsValuesAndCanBeCountedAgain() {
        val skipped = benchDay.edited(listOf(WorkoutEvent.Undo("a2"), WorkoutEvent.SkipSet("a2")), catalog)
        assertEquals(listOf(10, 8), skipped.doneSets.map { it.actual?.reps })

        val counted =
            listOf(
                WorkoutEvent.Undo("a2"),
                WorkoutEvent.Edit("a2", mapOf(SetField.REPS to 6.0)),
                WorkoutEvent.Done("a2", needsWeight = true),
            ).fold(skipped) { session, event -> session.edited(listOf(event), catalog) }

        assertEquals(listOf(10, 8, 6), counted.doneSets.map { it.actual?.reps })
        assertEquals(benchDay.doneSets.map { it.actual?.kg }, counted.doneSets.map { it.actual?.kg })
    }

    @Test
    fun anExerciseAddedToAPastWorkoutCountsWithTheSetsOfLastTime() {
        val empty = pastWorkout("2026-03-04", "2026-03-04T17:00:00.000Z", "2026-03-04T18:00:00.000Z", 70.0)
        val item = newTrainingItem(bench, benchDay.lastSetsOf("bench-press"), rules)

        val added = empty.edited(addPastItem(item, needsWeight = true), catalog)
        assertEquals(empty.id, added.id)
        assertEquals(empty.endedAt, added.endedAt)
        assertEquals(benchSets.map { it.actual }, added.doneSets.map { it.actual })
        assertTrue((added.netKcal ?: 0) > 0)

        val removed = added.edited(removePastItem(added.doc.items.single()), catalog)
        assertTrue(removed.doc.items.isEmpty())
        assertTrue(removed.doc.rev > added.doc.rev)
    }

    @Test
    fun aSetWithoutTheWeightItNeedsStaysOpenUntilItHasOne() {
        val item = newTrainingItem(bench, null, rules)
        val added = benchDay.edited(addPastItem(item, needsWeight = true), catalog)
        val open = added.doc.items[1].sets
        assertTrue(open.all { it.status == SetStatus.OPEN })
        assertFalse(item.canBeDone(open.first(), needsWeight = true))

        val typed = added.edited(listOf(WorkoutEvent.Edit(open.first().id, mapOf(SetField.KG to 60.0))), catalog).doc.items[1]
        assertEquals(List(open.size) { 60.0 }, typed.sets.map { it.actual?.kg })
        assertTrue(typed.canBeDone(typed.sets.last(), needsWeight = true))
    }

    @Test
    fun aSetCountsOnlyWithItsRepetitions() {
        val item = benchDay.doc.items.first()
        val set = item.sets.last()
        assertTrue(item.canBeDone(set))
        assertFalse(item.canBeDone(set.copy(actual = set.actual?.copy(reps = null))))
        assertFalse(item.canBeDone(set.copy(actual = null)))
    }

    @Test
    fun searchFindsNamesInBothLanguagesAndOwnExercisesFirst() {
        val own =
            TrainingExercise(
                "own-1",
                "Bankdrücken eng",
                false,
                TrainingExerciseDoc(1, "barbell", ItemMode.REPS, false, mapOf("chest" to 1.0), emptyList(), 1.25),
            )
        val library = TrainingLibrary(catalog, listOf(own), "de")

        assertEquals(
            "own-1",
            library.exercises
                .first()
                .info.id,
        )
        assertEquals(1.25, library["own-1"]?.info?.weightStepKg)
        assertEquals(
            "own-1",
            library.exercises
                .matching("bankdrucken e")
                .first()
                .info.id,
        )
        val squat = library.exercises.matching("back squat").first()
        assertEquals("barbell-back-squat", squat.info.id)
        assertNotNull(library["running"])
        assertTrue(library.exercises.matching("zzzz").isEmpty())
        assertEquals("fallback", library.nameOf("unknown", "fallback"))
    }

    @Test
    fun everyActivityAndExerciseHasItsRules() {
        for (exercise in catalog.exercises) {
            assertTrue(rules.restFor(exercise.pattern) > 0, exercise.id)
            assertTrue(rules.weightStep(exercise.equipment) > 0, exercise.id)
            assertTrue(exercise.muscles.keys.all { it in catalog.muscleById }, exercise.id)
        }
        val howTo = TrainingCatalog.parseHowTo(dist("texts.json"))
        assertEquals(catalog.exercises.map { it.id }.toSet(), howTo.keys)
    }
}
