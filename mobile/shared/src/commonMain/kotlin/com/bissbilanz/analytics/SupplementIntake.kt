package com.bissbilanz.analytics

/** One logged day of a nutrient: its known amount and whether enough of the day's food carried one. */
data class IntakeDay(
    val value: Double?,
    val measured: Boolean,
)

/** A mean daily intake over [days]; with [lowerBound] the real one is at least [avg]. */
data class IntakeEstimate(
    val avg: Double,
    val days: Int,
    val lowerBound: Boolean,
)

/**
 * The mean daily intake of one nutrient, or null when nothing can be said about it. Port of
 * `$lib/analytics/supplement-intake.ts`, pinned by `tests/fixtures/shared/supplement-intake.json`.
 *
 * Only days whose food mostly carries a value are averaged: a day without one is unknown, not
 * zero. A supplement has no calories, so it never makes a day count, however much it brings. What
 * it brings was taken all the same: once one carried the nutrient ([supplemented]), the intake is
 * at least everything known over every logged day, and that floor replaces an average it exceeds
 * or that does not exist.
 */
fun intakeEstimate(
    days: List<IntakeDay>,
    supplemented: Boolean,
): IntakeEstimate? {
    val measured = days.mapNotNull { day -> day.value?.takeIf { day.measured } }
    val avg = if (measured.isEmpty()) null else measured.sum() / measured.size
    if (supplemented && days.isNotEmpty()) {
        val floor = days.sumOf { it.value ?: 0.0 } / days.size
        if (avg == null || floor > avg) return IntakeEstimate(floor, days.size, lowerBound = true)
    }
    return avg?.let { IntakeEstimate(it, measured.size, lowerBound = false) }
}

/** What a verdict on a lower bound is worth: reaching a target or a limit holds, being below says nothing. */
fun lowerBoundVerdict(
    verdict: String,
    referenceType: String,
): String {
    val reached = if (referenceType == "cdrr") "above_limit" else "likely_adequate"
    return if (verdict == reached) verdict else "no_conclusion"
}
