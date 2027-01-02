package com.bissbilanz.training

import com.bissbilanz.analytics.jsRound
import com.bissbilanz.api.generated.model.TrainingCardioMinutes
import com.bissbilanz.api.generated.model.TrainingEnergy
import com.bissbilanz.api.generated.model.TrainingSessionDoc
import kotlin.math.max
import kotlin.math.min

/**
 * Easy, moderate and hard minutes of a workout, and its calories net of rest. Worked out once
 * when a workout is saved and stored with it. Pinned by `tests/fixtures/shared/training-cardio.json`
 * (web `$lib/training/cardio.ts`; iOS calls this one).
 */
private data class CardioPart(
    val activityId: String,
    val seconds: Int,
    val meters: Double?,
    val intensity: String?,
)

data class SessionEnergy(
    val netKcal: Int,
    val met: Double,
)

private const val SECONDS_PER_MINUTE = 60.0
private const val SECONDS_PER_HOUR = 3600.0
private const val KMH_PER_MS = 3.6
private const val HUNDREDTHS = 100.0

fun intensityOfRating(
    rating: Double,
    rules: TrainingRules,
): String =
    when {
        rating >= rules.cardio.hardFromRating -> Intensity.HARD
        rating <= rules.cardio.easyUpToRating -> Intensity.EASY
        else -> Intensity.MODERATE
    }

private fun durationSeconds(
    startedAt: String,
    endedAt: String?,
): Int = if (endedAt == null) 0 else max(0, jsRound((instantMillis(endedAt) - instantMillis(startedAt)) / MS_PER_SECOND).toInt())

private const val MS_PER_SECOND = 1000.0

private fun cardioParts(
    seconds: Int,
    doc: TrainingSessionDoc,
    rules: TrainingRules,
): List<CardioPart> {
    if (doc.activity != ACTIVITY_STRENGTH) {
        return listOf(
            CardioPart(doc.activity, seconds, doc.distanceM, doc.workoutEffort?.let { intensityOfRating(it, rules) }),
        )
    }
    return doc.items.filter { it.mode == ItemMode.CARDIO }.flatMap { item ->
        item.sets.filter { it.status == SetStatus.DONE }.map {
            CardioPart(item.exerciseId, it.actual?.seconds ?: 0, it.actual?.meters, it.target?.intensity?.takeIf(Intensity.ALL::contains))
        }
    }
}

private fun CardioPart.isStroll(rules: CardioRules) =
    meters != null &&
        seconds > 0 &&
        activityId in rules.strollActivities &&
        meters / seconds * KMH_PER_MS < rules.strollBelowKmh

/** null for a workout without cardio, and for one that still runs. */
fun cardioMinutes(
    startedAt: String,
    endedAt: String?,
    doc: TrainingSessionDoc,
    catalog: TrainingCatalog,
): TrainingCardioMinutes? {
    if (endedAt == null) return null
    val rules = catalog.rules
    val parts = cardioParts(durationSeconds(startedAt, endedAt), doc, rules).ifEmpty { return null }
    val seconds = mutableMapOf<String, Int>()
    for (part in parts) {
        if (part.isStroll(rules.cardio)) continue
        val met = catalog.activityById[part.activityId]?.met ?: 0.0
        val intensity = part.intensity ?: if (met >= rules.cardio.hardFromMet) Intensity.HARD else Intensity.MODERATE
        seconds[intensity] = (seconds[intensity] ?: 0) + part.seconds
    }

    fun minutes(intensity: String) = jsRound((seconds[intensity] ?: 0) / SECONDS_PER_MINUTE)
    return TrainingCardioMinutes(
        easyMin = minutes(Intensity.EASY),
        moderateMin = minutes(Intensity.MODERATE),
        hardMin = minutes(Intensity.HARD),
        source = if (parts.any { it.intensity != null }) "rating" else "type",
    )
}

/**
 * Calories above resting: (MET - 1) x kg x hours, cardio by its activity and effort,
 * everything else of a strength workout as lifting. null without a body weight.
 */
fun sessionEnergy(
    startedAt: String,
    endedAt: String?,
    doc: TrainingSessionDoc,
    catalog: TrainingCatalog,
): SessionEnergy? {
    val kg = doc.bodyWeightKg ?: return null
    val total = durationSeconds(startedAt, endedAt)
    if (total <= 0) return null
    val rules = catalog.rules
    var left = total
    var metSeconds = 0.0
    for (part in cardioParts(total, doc, rules)) {
        val activity = catalog.activityById[part.activityId] ?: catalog.activityById["other"]
        val met = part.intensity?.let { activity?.metByEffort?.get(it) } ?: activity?.met ?: rules.strengthMet
        val seconds = min(left, part.seconds)
        metSeconds += seconds * met
        left -= seconds
    }
    metSeconds += left * rules.strengthMet
    return SessionEnergy(
        netKcal = jsRound((metSeconds - total) / SECONDS_PER_HOUR * kg).toInt(),
        met = jsRound(metSeconds / total * HUNDREDTHS) / HUNDREDTHS,
    )
}

/** What a finished workout stores of its own figures; calories typed by hand stay as they are. */
data class WorkoutResults(
    val netKcal: Int?,
    val doc: TrainingSessionDoc,
)

fun workoutResults(
    startedAt: String,
    endedAt: String?,
    netKcal: Int?,
    doc: TrainingSessionDoc,
    catalog: TrainingCatalog,
): WorkoutResults {
    val cardio = cardioMinutes(startedAt, endedAt, doc, catalog)
    if (doc.energy?.source == ENERGY_MANUAL) return WorkoutResults(netKcal, doc.copy(cardio = cardio))
    val energy = sessionEnergy(startedAt, endedAt, doc, catalog)
    return WorkoutResults(
        netKcal = energy?.netKcal,
        doc = doc.copy(cardio = cardio, energy = energy?.let { TrainingEnergy(met = it.met, source = ENERGY_ESTIMATE) }),
    )
}

const val ENERGY_MANUAL = "manual"
const val ENERGY_ESTIMATE = "estimate"
