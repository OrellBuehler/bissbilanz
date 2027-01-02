package com.bissbilanz.training

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlin.time.Instant
import kotlin.uuid.ExperimentalUuidApi
import kotlin.uuid.Uuid

/** The documents of the training module; each kind has its own route and its rows in one table. */
@Serializable
enum class TrainingKind(
    val key: String,
    val path: String,
) {
    @SerialName("session")
    SESSION("session", "sessions"),

    @SerialName("plan")
    PLAN("plan", "plans"),

    @SerialName("goal")
    GOAL("goal", "goals"),

    @SerialName("exercise")
    EXERCISE("exercise", "exercises"),

    @SerialName("measurement")
    MEASUREMENT("measurement", "measurements"),
    ;

    /** The table name a queued change of this kind is keyed on. */
    val queueTable: String get() = "training_$path"
}

object ItemMode {
    const val REPS = "reps"
    const val SECONDS = "seconds"
    const val CARDIO = "cardio"
}

object SetKind {
    const val WARMUP = "warmup"
    const val WORK = "work"
}

object SetStatus {
    const val OPEN = "open"
    const val DONE = "done"
    const val SKIPPED = "skipped"
}

object Intensity {
    const val EASY = "easy"
    const val MODERATE = "moderate"
    const val HARD = "hard"
    val ALL = listOf(EASY, MODERATE, HARD)
}

/** The activity of a workout of sets; every other value is a cardio activity. */
const val ACTIVITY_STRENGTH = "strength"
const val TRAINING_SCHEMA_VERSION = 1

/** When the app asks how many repetitions were left. */
enum class EffortPrompt(
    val value: String,
) {
    LAST("last"),
    EVERY("every"),
    NEVER("never"),
    ;

    companion object {
        fun of(value: String?): EffortPrompt = entries.firstOrNull { it.value == value } ?: LAST
    }
}

/** How effort is shown: repetitions left, or the same value as RPE. */
enum class EffortScale(
    val value: String,
) {
    LEFT("left"),
    RPE("rpe"),
    ;

    companion object {
        fun of(value: String?): EffortScale = entries.firstOrNull { it.value == value } ?: LEFT
    }
}

internal fun instantMillis(iso: String): Long = Instant.parse(iso).toEpochMilliseconds()

/** Always with milliseconds, as the server and the web write it, so stored times sort as text. */
fun isoInstant(millis: Long): String {
    val text = Instant.fromEpochMilliseconds(millis).toString()
    return if ('.' in text) {
        val (head, fraction) = text.dropLast(1).split('.')
        "$head.${fraction.padEnd(MILLIS_DIGITS, '0')}Z"
    } else {
        "${text.dropLast(1)}.000Z"
    }
}

private const val MILLIS_DIGITS = 3

@OptIn(ExperimentalUuidApi::class)
internal fun newTrainingId(): String = Uuid.random().toString()
