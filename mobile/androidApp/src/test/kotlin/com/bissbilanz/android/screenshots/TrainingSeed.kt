package com.bissbilanz.android.screenshots

import android.os.Looper
import com.bissbilanz.android.training.TrainingAssets
import com.bissbilanz.android.training.WorkoutDraft
import com.bissbilanz.android.training.WorkoutDraftFile
import com.bissbilanz.api.generated.model.PreferencesUpdate
import com.bissbilanz.api.generated.model.TrainingItem
import com.bissbilanz.api.generated.model.TrainingSession
import com.bissbilanz.repository.PreferencesRepository
import com.bissbilanz.repository.TrainingRepository
import com.bissbilanz.training.CardioEntry
import com.bissbilanz.training.ExerciseInfo
import com.bissbilanz.training.SetField
import com.bissbilanz.training.TrainingCatalog
import com.bissbilanz.training.WorkoutEvent
import com.bissbilanz.training.WorkoutState
import com.bissbilanz.training.applyEvent
import com.bissbilanz.training.newTrainingItem
import com.bissbilanz.training.newWorkout
import com.bissbilanz.training.toSession
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import org.koin.core.context.GlobalContext
import org.robolectric.Shadows.shadowOf
import kotlin.time.Instant

private const val MINUTE = 60_000L

/**
 * A few workouts of the last week on the demo diary, and one running since 20:05 whose rest has
 * 80 seconds to go. The clock is stopped ([SeededApp]), so the counters hold still.
 */
object TrainingSeed {
    private val koin get() = GlobalContext.get()
    private val now get() = SeededApp.NOW.toEpochMilliseconds()

    private fun item(
        catalog: TrainingCatalog,
        exerciseId: String,
    ): TrainingItem {
        val exercise = catalog.exerciseById.getValue(exerciseId)
        val item = newTrainingItem(ExerciseInfo.of(exercise, exercise.name.en, catalog.rules), null, catalog.rules)
        return item.copy(id = exerciseId, sets = item.sets.mapIndexed { index, set -> set.copy(id = "$exerciseId-$index") })
    }

    /** Closes the first [count] sets of [exerciseId], four minutes apart. */
    private fun WorkoutState.lift(
        exerciseId: String,
        kg: Double?,
        reps: Int,
        effort: Double? = null,
        count: Int = 3,
        from: Long,
    ): WorkoutState =
        (0 until count).fold(this) { state, index ->
            val set = "$exerciseId-$index"
            val at = from + index * 4 * MINUTE
            val done =
                state
                    .applyEvent(WorkoutEvent.Edit(set, mapOf(SetField.KG to kg, SetField.REPS to reps.toDouble())), at)
                    .applyEvent(WorkoutEvent.Done(set), at)
            if (index == count - 1) done.applyEvent(WorkoutEvent.Effort(set, effort), at) else done
        }

    private fun workout(
        catalog: TrainingCatalog,
        startedAt: String,
        name: String?,
        vararg exercises: String,
    ): WorkoutState {
        val start = Instant.parse(startedAt).toEpochMilliseconds()
        return newWorkout(start, startedAt.take(10), 76.8, name, exercises.map { item(catalog, it) }).copy(id = startedAt)
    }

    fun run(
        id: String,
        startedAt: String,
    ) = CardioEntry(
        id = id,
        activity = "running",
        date = startedAt.take(10),
        startedAt = startedAt,
        minutes = 35,
        distanceM = 6200.0,
        workoutEffort = 5.0,
        bodyWeightKg = 76.8,
        notes = null,
    )

    private fun history(
        catalog: TrainingCatalog,
        german: Boolean,
    ): List<TrainingSession> {
        val push = Instant.parse("2026-11-28T09:00:00Z").toEpochMilliseconds()
        val legs = Instant.parse("2026-11-25T17:30:00Z").toEpochMilliseconds()
        return listOf(
            workout(catalog, "2026-11-28T09:00:00Z", null, "barbell-bench-press", "seated-cable-row", "dumbbell-lateral-raise", "plank")
                .lift("barbell-bench-press", 60.0, 8, 2.0, from = push + 5 * MINUTE)
                .lift("seated-cable-row", 45.0, 10, 1.0, from = push + 20 * MINUTE)
                .lift("dumbbell-lateral-raise", 8.0, 12, from = push + 34 * MINUTE)
                .applyEvent(WorkoutEvent.Done("plank-0"), push + 47 * MINUTE)
                .applyEvent(WorkoutEvent.Finish(), push + 52 * MINUTE)
                .toSession(catalog),
            run("run", "2026-11-27T06:10:00.000Z").toSession(catalog),
            workout(
                catalog,
                "2026-11-25T17:30:00Z",
                if (german) "Beine" else "Legs",
                "barbell-back-squat",
                "romanian-deadlift",
                "standing-calf-raise",
            ).lift("barbell-back-squat", 82.5, 6, 1.0, from = legs + 6 * MINUTE)
                .lift("romanian-deadlift", 70.0, 8, 2.0, from = legs + 22 * MINUTE)
                .lift("standing-calf-raise", 50.0, 12, from = legs + 36 * MINUTE)
                .applyEvent(WorkoutEvent.Finish(), legs + 48 * MINUTE)
                .toSession(catalog),
        )
    }

    /** Two of the three bench sets are done, the second 40 seconds ago. */
    private fun running(catalog: TrainingCatalog): WorkoutState {
        val state =
            workout(catalog, "2026-11-30T19:05:00Z", null, "barbell-bench-press", "seated-cable-row", "dumbbell-lateral-raise", "plank")
        return state
            .lift("barbell-bench-press", 62.5, 8, count = 2, from = now - 40_000 - 4 * MINUTE)
    }

    /** Switches the module on and logs the week, then whatever else [more] adds. */
    fun week(
        german: Boolean = false,
        running: Boolean,
        more: suspend (TrainingCatalog) -> Unit = {},
    ) {
        val catalog = runBlocking { koin.get<TrainingAssets>().catalog() }
        onBackground {
            koin.get<PreferencesRepository>().updatePreferences(PreferencesUpdate(trainingEnabled = true))
            more(catalog)
            val repository = koin.get<TrainingRepository>()
            history(catalog, german).forEach { repository.saveSession(it) }
            if (running) koin.get<WorkoutDraftFile>().write(WorkoutDraft(running(catalog)))
        }
    }

    /** The database notifies its queries on the main looper, which the test has to keep turning. */
    private fun onBackground(block: suspend () -> Unit) {
        var failure: Throwable? = null
        val thread = Thread { runCatching { runBlocking { withContext(Dispatchers.Default) { block() } } }.onFailure { failure = it } }
        thread.start()
        while (thread.isAlive) {
            shadowOf(Looper.getMainLooper()).idle()
            Thread.sleep(10)
        }
        failure?.let { throw it }
    }
}
