package com.bissbilanz.training

import com.bissbilanz.analytics.jsRound
import com.bissbilanz.api.generated.model.TrainingExercise
import com.bissbilanz.api.generated.model.TrainingItem
import com.bissbilanz.api.generated.model.TrainingSession
import com.bissbilanz.api.generated.model.TrainingSessionDoc
import com.bissbilanz.api.generated.model.TrainingSet
import com.bissbilanz.api.generated.model.TrainingSetActual
import kotlin.math.max

private const val MINUTE_MS = 60_000L
private const val EQUIPMENT_OTHER = "other"
private const val DEFAULT_WEIGHT_STEP = 2.5
private val WEIGHTED = setOf("barbell", "dumbbell", "kettlebell", "machine", "cable")

/** What the logging needs to know of an exercise, from the catalogue or an own one. */
data class ExerciseInfo(
    val id: String,
    val name: String,
    val equipment: String = EQUIPMENT_OTHER,
    val mode: String,
    val perSide: Boolean = false,
    val restSec: Int = 0,
    val weightStepKg: Double = 0.0,
    val own: Boolean = false,
) {
    /** The set cannot be closed without one. */
    val needsWeight: Boolean get() = mode == ItemMode.REPS && equipment in WEIGHTED

    /** A weight comes on top and may be negative (bodyweight, bands), not the load itself. */
    val extraWeight: Boolean get() = equipment !in WEIGHTED

    companion object {
        fun of(
            exercise: CatalogExercise,
            name: String,
            rules: TrainingRules,
        ) = ExerciseInfo(
            id = exercise.id,
            name = name,
            equipment = exercise.equipment,
            mode = exercise.mode,
            perSide = exercise.perSide,
            restSec = rules.restFor(exercise.pattern),
            weightStepKg = rules.weightStep(exercise.equipment),
        )

        fun of(
            exercise: TrainingExercise,
            rules: TrainingRules,
        ) = ExerciseInfo(
            id = exercise.id,
            name = exercise.name,
            equipment = exercise.doc.equipment,
            mode = exercise.doc.mode,
            perSide = exercise.doc.perSide,
            restSec = rules.restFor(null),
            weightStepKg = exercise.doc.weightStepKg ?: rules.weightStep(exercise.doc.equipment),
            own = true,
        )

        fun of(
            activity: Activity,
            name: String,
        ) = ExerciseInfo(id = activity.id, name = name, mode = ItemMode.CARDIO)
    }
}

/** The done sets of the newest workout with an exercise. */
data class LastTime(
    val sessionId: String,
    val date: String,
    val sets: List<LastSet>,
    val restSec: Int = 0,
    val weightStepKg: Double? = null,
    val note: String? = null,
)

/** The done sets of an exercise in a finished workout, null when there are none. */
fun TrainingSession.lastSetsOf(exerciseId: String): LastTime? {
    if (endedAt == null) return null
    val items = doc.items.filter { it.exerciseId == exerciseId }
    val sets =
        items
            .flatMap { it.sets }
            .filter { it.status == SetStatus.DONE }
            .mapNotNull { set -> set.actual?.let { LastSet(set.kind, it) } }
    if (sets.isEmpty()) return null
    val item = items.last()
    return LastTime(id, date, sets, item.restSec, item.weightStepKg, item.note)
}

private fun openSet(
    kind: String,
    actual: TrainingSetActual?,
) = TrainingSet(
    id = newTrainingId(),
    kind = kind,
    target = null,
    actual = actual,
    effort = null,
    status = SetStatus.OPEN,
    startedAt = null,
    doneAt = null,
    heart = null,
)

/**
 * An exercise as it is added to a workout: the sets, the rest, the weight step and the note of
 * last time, else the usual ones.
 */
fun newTrainingItem(
    info: ExerciseInfo,
    last: LastTime?,
    rules: TrainingRules,
    planned: List<String> = last?.sets?.map { it.kind }.orEmpty(),
): TrainingItem {
    val kinds =
        when {
            info.mode == ItemMode.CARDIO -> listOf(SetKind.WORK)
            planned.isNotEmpty() -> planned
            else -> List(rules.defaults.sets) { SetKind.WORK }
        }
    val seen = mutableMapOf<String, Int>()
    val sets =
        kinds.map { kind ->
            if (info.mode == ItemMode.CARDIO) return@map openSet(kind, null)
            val index = seen[kind] ?: 0
            seen[kind] = index + 1
            val values =
                prefill(
                    PrefillInput(
                        index = index,
                        kind = kind,
                        range = rules.defaults.reps.takeIf { last == null && info.mode == ItemMode.REPS },
                        last = last?.sets.orEmpty(),
                    ),
                )
            openSet(
                kind,
                if (info.mode == ItemMode.REPS) {
                    TrainingSetActual(kg = values.kg, reps = values.reps)
                } else {
                    TrainingSetActual(kg = values.kg, seconds = values.seconds ?: rules.defaults.seconds)
                },
            )
        }
    return TrainingItem(
        id = newTrainingId(),
        exerciseId = info.id,
        name = info.name,
        group = null,
        mode = info.mode,
        perSide = info.perSide,
        restSec = last?.restSec ?: info.restSec,
        weightStepKg = last?.weightStepKg,
        note = last?.note,
        pain = null,
        sets = sets,
    )
}

fun emptyTrainingDoc(activity: String) =
    TrainingSessionDoc(
        schemaVersion = TRAINING_SCHEMA_VERSION,
        rev = 0,
        name = null,
        planId = null,
        planDayId = null,
        bodyWeightKg = null,
        readiness = null,
        origin = "logged",
        activity = activity,
        cardio = null,
        recordedBy = null,
        distanceM = null,
        workoutEffort = null,
        heart = null,
        notes = null,
        items = emptyList(),
        energy = null,
        linkedWorkout = null,
        exported = emptyList(),
    )

fun newWorkout(
    now: Long,
    date: String,
    bodyWeightKg: Double?,
    name: String? = null,
    items: List<TrainingItem> = emptyList(),
) = WorkoutState(
    id = newTrainingId(),
    date = date,
    startedAt = isoInstant(now),
    doc = emptyTrainingDoc(ACTIVITY_STRENGTH).copy(name = name, bodyWeightKg = bodyWeightKg, items = items),
)

/** A strength workout entered afterwards; its exercises are added to it like to any past one. */
fun pastWorkout(
    date: String,
    startedAt: String,
    endedAt: String,
    bodyWeightKg: Double?,
) = TrainingSession(
    id = newTrainingId(),
    date = date,
    startedAt = startedAt,
    endedAt = endedAt,
    netKcal = null,
    doc = emptyTrainingDoc(ACTIVITY_STRENGTH).copy(bodyWeightKg = bodyWeightKg),
)

/** Works out the cardio minutes and the calories of a finished workout and stores them with it. */
fun TrainingSession.withResults(catalog: TrainingCatalog): TrainingSession {
    val results = workoutResults(startedAt, endedAt, netKcal, doc, catalog)
    return copy(netKcal = results.netKcal, doc = results.doc)
}

/** The row of a workout, with its results once it has ended. */
fun WorkoutState.toSession(catalog: TrainingCatalog?): TrainingSession {
    val row = TrainingSession(id = id, date = date, startedAt = startedAt, endedAt = endedAt, netKcal = null, doc = doc)
    return if (endedAt != null && catalog != null) row.withResults(catalog) else row
}

private fun TrainingSession.reopened() = WorkoutState(id = id, date = date, startedAt = startedAt, doc = doc)

/** The end of a workout that never got one, because its device went quiet: its last set. */
fun TrainingSession.suggestedEnd(): String = reopened().suggestedEnd()

/**
 * Applies changes to a workout of the past. Its end stays where it is, and so do the values of
 * sets that are not done: they can still be counted.
 */
fun TrainingSession.edited(
    events: List<WorkoutEvent>,
    catalog: TrainingCatalog,
): TrainingSession {
    val end = endedAt ?: suggestedEnd()
    val at = instantMillis(end)
    val state = events.fold(reopened()) { state, event -> state.applyEvent(event, at) }
    return copy(endedAt = end, doc = state.doc).withResults(catalog)
}

/** Adds an exercise to a workout of the past: every set that has its values counts at once. */
fun addPastItem(
    item: TrainingItem,
    needsWeight: Boolean,
): List<WorkoutEvent> = listOf(WorkoutEvent.AddItem(item)) + item.sets.map { WorkoutEvent.Done(it.id, needsWeight = needsWeight) }

/** Takes an exercise out of a workout of the past, its done sets included. */
fun removePastItem(item: TrainingItem): List<WorkoutEvent> =
    item.sets.filter { it.status != SetStatus.OPEN }.map { WorkoutEvent.Undo(it.id) } + WorkoutEvent.RemoveItem(item.id)

val TrainingSession.isStrength: Boolean get() = doc.activity == ACTIVITY_STRENGTH

/**
 * A set needs its repetitions or its seconds before it can count as done, and its weight where
 * the exercise is done with one.
 */
fun TrainingItem.canBeDone(
    set: TrainingSet,
    needsWeight: Boolean = false,
): Boolean =
    (!needsWeight || set.actual?.kg != null) &&
        (if (mode == ItemMode.REPS) set.actual?.reps != null else (set.actual?.seconds ?: 0) > 0)

/** What one tap on the stepper of the weight adds. */
fun TrainingItem.weightStepOf(info: ExerciseInfo?): Double = weightStepKg ?: info?.weightStepKg ?: DEFAULT_WEIGHT_STEP

val TrainingSession.doneSets: List<TrainingSet> get() = doc.items.flatMap { it.sets }.filter { it.status == SetStatus.DONE }

/** Minutes of a finished workout. */
val TrainingSession.durationMinutes: Int
    get() = endedAt?.let { max(0, jsRound((instantMillis(it) - instantMillis(startedAt)) / MINUTE_MS.toDouble()).toInt()) } ?: 0

/**
 * The exercises of an earlier workout with today's starting values. Rests, weight steps, notes
 * and supersets come along; an exercise that is no longer known keeps its own details.
 */
suspend fun TrainingSession.repeatItems(
    rules: TrainingRules,
    infoOf: (String) -> ExerciseInfo?,
    lastTime: suspend (String) -> LastTime?,
): List<TrainingItem> {
    val groups = mutableMapOf<String, String>()
    return doc.items.map { item ->
        val info =
            infoOf(item.exerciseId) ?: ExerciseInfo(
                id = item.exerciseId,
                name = item.name,
                mode = item.mode,
                perSide = item.perSide,
                weightStepKg = rules.weightStep(EQUIPMENT_OTHER),
            )
        val kinds = item.sets.filter { it.status != SetStatus.SKIPPED }.map { it.kind }
        newTrainingItem(info, lastTime(item.exerciseId), rules, kinds).copy(
            restSec = item.restSec,
            weightStepKg = item.weightStepKg,
            note = item.note,
            group = item.group?.let { groups.getOrPut(it) { newTrainingId() } },
        )
    }
}

/** The exercises and activities used last, newest first and each once. */
fun List<TrainingSession>.recentExerciseIds(): List<String> =
    flatMap { session -> if (session.isStrength) session.doc.items.map { it.exerciseId } else listOf(session.doc.activity) }.distinct()

/** The newest workout of every different set of exercises, to start one of them again. */
fun List<TrainingSession>.distinctWorkouts(): List<TrainingSession> =
    filter { it.isStrength && it.doc.items.isNotEmpty() }
        .distinctBy { session ->
            session.doc.items
                .map { it.exerciseId }
                .sorted()
        }

/** A run or a ride logged by hand. */
data class CardioEntry(
    val id: String = newTrainingId(),
    val activity: String,
    val date: String,
    val startedAt: String,
    val minutes: Int,
    val distanceM: Double?,
    /** Effort of the whole workout, 1 to 10. */
    val workoutEffort: Double?,
    val bodyWeightKg: Double?,
    val notes: String?,
)

/** The row. What the form does not show stays as it was in [edited]. */
fun CardioEntry.toSession(
    catalog: TrainingCatalog,
    edited: TrainingSession? = null,
): TrainingSession {
    val sameTime = edited?.takeIf { it.startedAt == startedAt && it.durationMinutes == minutes }
    val known = edited?.doc?.let { it.copy(rev = it.rev + 1) } ?: emptyTrainingDoc(activity)
    return TrainingSession(
        id = id,
        date = date,
        startedAt = startedAt,
        endedAt = sameTime?.endedAt ?: isoInstant(instantMillis(startedAt) + minutes * MINUTE_MS),
        netKcal = edited?.netKcal,
        doc =
            known.copy(
                activity = activity,
                distanceM = distanceM,
                workoutEffort = workoutEffort,
                bodyWeightKg = bodyWeightKg,
                notes = notes,
            ),
        createdAt = edited?.createdAt,
        updatedAt = edited?.updatedAt,
    ).withResults(catalog)
}
