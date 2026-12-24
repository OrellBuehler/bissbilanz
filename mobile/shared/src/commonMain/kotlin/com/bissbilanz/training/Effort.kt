package com.bissbilanz.training

import com.bissbilanz.analytics.jsRound
import kotlin.math.min

private const val MAX_LEFT = 5.0
private const val RPE_MAX = 10.0

/**
 * Effort is stored as repetitions left, 0 to 5 in half steps (5 means 5 or more). RPE is the
 * same value counted from 10. Pinned by `tests/fixtures/shared/training-effort.json`.
 */
val EFFORT_CHOICES: List<Double> = (0..MAX_LEFT.toInt()).map { it.toDouble() }

fun effortFromInput(
    value: Double,
    scale: EffortScale,
): Double? {
    if (!value.isFinite() || value !in 0.0..RPE_MAX) return null
    val left = if (scale == EffortScale.RPE) RPE_MAX - value else value
    return min(MAX_LEFT, jsRound(left * 2) / 2)
}

/** "0" to "5+" repetitions left, or "10" to "≤5" as RPE. */
fun effortLabel(
    effort: Double,
    scale: EffortScale,
): String {
    if (scale == EffortScale.RPE) return if (effort >= MAX_LEFT) "≤5" else plain(RPE_MAX - effort)
    return if (effort >= MAX_LEFT) "5+" else plain(effort)
}

private fun plain(value: Double) = if (value == value.toInt().toDouble()) value.toInt().toString() else value.toString()
