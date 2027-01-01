package com.bissbilanz.android.ui.components.training

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import com.bissbilanz.android.R
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.api.generated.model.TrainingItem
import com.bissbilanz.api.generated.model.TrainingSession
import com.bissbilanz.api.generated.model.TrainingSet
import com.bissbilanz.api.generated.model.TrainingSetActual
import com.bissbilanz.training.EffortScale
import com.bissbilanz.training.ItemMode
import com.bissbilanz.training.SetKind
import com.bissbilanz.training.TrainingLibrary
import com.bissbilanz.training.effortLabel
import com.bissbilanz.training.isStrength
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.roundToInt

private const val MINUTES_AS_HOURS = 90
private const val NAMES_SHOWN = 3

/** How the training screens write weights, sets, times and distances. */
fun clockText(seconds: Int): String {
    val total = max(0, seconds)
    val hours = total / 3600
    val minutes = total % 3600 / 60
    val rest = (total % 60).toString().padStart(2, '0')
    return if (hours > 0) "$hours:${minutes.toString().padStart(2, '0')}:$rest" else "$minutes:$rest"
}

@Composable
fun durationText(minutes: Int): String =
    if (minutes < MINUTES_AS_HOURS) {
        stringResource(R.string.training_minutes, minutes.toString())
    } else {
        stringResource(R.string.training_hours_minutes, minutes / 60, minutes % 60)
    }

fun distanceText(meters: Double): String = "${formatLocalizedNumber(meters / 1000, 2)} km"

/** "80 kg", or "+10 kg" and "−15 kg" where the weight is extra. */
fun weightText(
    kg: Double,
    extra: Boolean,
): String {
    val sign =
        if (!extra) {
            ""
        } else if (kg > 0) {
            "+"
        } else {
            "−"
        }
    return "$sign${formatLocalizedNumber(if (extra) abs(kg) else kg, 2)} kg"
}

@Composable
private fun withoutWeight(
    mode: String,
    actual: TrainingSetActual,
): String {
    val seconds = actual.seconds ?: 0
    return when (mode) {
        ItemMode.CARDIO -> {
            val minutes = stringResource(R.string.training_minutes, (seconds / 60.0).roundToInt().toString())
            listOfNotNull(minutes, actual.meters?.takeIf { it > 0 }?.let(::distanceText)).joinToString(" · ")
        }
        ItemMode.SECONDS -> {
            val right = actual.secondsRight
            if (right != null && right != seconds) "${clockText(seconds)} / ${clockText(right)}" else clockText(seconds)
        }
        else -> (actual.reps ?: 0).toString()
    }
}

/** One set: "80 kg × 8", "+10 kg × 6", "0:30", "20 min · 4.2 km". */
@Composable
fun setText(
    mode: String,
    actual: TrainingSetActual,
    extra: Boolean = false,
): String = setsText(mode, listOf(actual), extra)

/** Sets in one line, the weight once for neighbours that share it: "80 kg × 8, 8, 7". */
@Composable
fun setsText(
    mode: String,
    sets: List<TrainingSetActual>,
    extra: Boolean = false,
): String {
    val groups = mutableListOf<Pair<Double?, MutableList<String>>>()
    sets.forEach { actual ->
        val kg = actual.kg?.takeUnless { extra && it == 0.0 }
        val value = withoutWeight(mode, actual)
        val last = groups.lastOrNull()
        if (last != null && last.first == kg) last.second += value else groups += kg to mutableListOf(value)
    }
    return groups
        .map { (kg, values) ->
            val text = values.joinToString(", ")
            when {
                kg != null -> "${weightText(kg, extra)} × $text"
                mode == ItemMode.REPS -> stringResource(R.string.training_reps, text)
                else -> text
            }
        }.joinToString(" · ")
}

@Composable
fun setCount(count: Int): String = pluralStringResource(R.plurals.training_sets, count, count)

@Composable
fun exerciseCount(count: Int): String = pluralStringResource(R.plurals.training_exercises, count, count)

/** The name of a workout: its own, else that of its activity. */
@Composable
fun sessionTitle(
    session: TrainingSession,
    library: TrainingLibrary?,
): String =
    session.doc.name
        ?: if (session.isStrength) {
            stringResource(R.string.training_workout)
        } else {
            library?.nameOf(session.doc.activity, session.doc.activity) ?: session.doc.activity
        }

fun TrainingLibrary?.nameOf(item: TrainingItem): String = this?.nameOf(item.exerciseId, item.name) ?: item.name

/** The weight of this exercise is extra and optional (bodyweight, bands). */
fun TrainingLibrary?.hasExtraWeight(item: TrainingItem): Boolean = this?.get(item.exerciseId)?.info?.extraWeight ?: false

/** "Bench press, Row, Squat +2". */
fun exerciseNames(
    items: List<TrainingItem>,
    library: TrainingLibrary?,
): String {
    val names = items.map { library.nameOf(it) }.distinct()
    val more = names.size - NAMES_SHOWN
    return names.take(NAMES_SHOWN).joinToString(", ") + if (more > 0) " +$more" else ""
}

/** What a workout was, in one line: its exercises, or how far it went. */
@Composable
fun sessionSummary(
    session: TrainingSession,
    library: TrainingLibrary?,
): String? =
    if (session.isStrength) {
        exerciseNames(session.doc.items, library).ifEmpty { "${exerciseCount(0)} · ${setCount(0)}" }
    } else {
        session.doc.distanceM
            ?.takeIf { it > 0 }
            ?.let(::distanceText)
    }

/** "Set 3", "Warm-up 1". */
@Composable
fun setLabel(
    item: TrainingItem,
    set: TrainingSet,
): String {
    val index = item.sets.filter { it.kind == set.kind }.indexOfFirst { it.id == set.id } + 1
    return "${stringResource(if (set.kind == SetKind.WARMUP) R.string.training_warmup else R.string.training_set)} $index"
}

@Composable
fun effortText(
    effort: Double,
    scale: EffortScale,
): String {
    val label = effortLabel(effort, scale)
    return if (scale ==
        EffortScale.RPE
    ) {
        "${stringResource(R.string.training_rpe)} $label"
    } else {
        "${stringResource(R.string.training_reps_left)}: $label"
    }
}

val EQUIPMENT = listOf("barbell", "dumbbell", "machine", "cable", "bodyweight", "kettlebell", "band", "other")

@Composable
fun equipmentLabel(id: String): String =
    stringResource(
        when (id) {
            "barbell" -> R.string.training_equipment_barbell
            "dumbbell" -> R.string.training_equipment_dumbbell
            "machine" -> R.string.training_equipment_machine
            "cable" -> R.string.training_equipment_cable
            "bodyweight" -> R.string.training_equipment_bodyweight
            "kettlebell" -> R.string.training_equipment_kettlebell
            "band" -> R.string.training_equipment_band
            else -> R.string.training_equipment_other
        },
    )
