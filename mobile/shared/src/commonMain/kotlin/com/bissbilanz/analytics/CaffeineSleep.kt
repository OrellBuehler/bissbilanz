package com.bissbilanz.analytics

import kotlin.math.min

data class HourlyImpact(
    val hour: Int,
    val avgQuality: Double,
    val avgDuration: Double,
    val count: Int,
)

/** One row of [CAFFEINE_STEPS]. */
data class CaffeineStep(
    val maxMg: Int?,
    val hours: Int,
)

data class DoseCutoff(
    /** Largest dose in mg the cutoff is for; null for anything above the last step. */
    val maxMg: Int?,
    /** Local minutes of the day, wrapping at midnight. */
    val cutoffMinutes: Int,
)

data class CaffeineSleepResult(
    /** A personal cutoff, only when the split survives a multiplicity-corrected test. */
    val estimatedCutoffHour: Int?,
    /** Median local bedtime in minutes of the day, or the assumed one. */
    val bedtimeMinutes: Int,
    /** True when no night has a bedtime and [bedtimeMinutes] is the default 23:00. */
    val bedtimeAssumed: Boolean,
    /**
     * What the literature allows by dose, counted back from the bedtime: 100 mg up
     * to 4 h before bed did not disturb sleep, 400 mg did even 12 h before
     * (Gardiner 2025). The step between is an estimate, near the ~9 h a
     * meta-analysis gives for a cup of coffee (Gardiner 2023).
     */
    val doseCutoffs: List<DoseCutoff>,
    /** Median mg of each day's last timed caffeine entry, whole mg; null without one. */
    val usualDoseMg: Int?,
    /** The [doseCutoffs] time for [usualDoseMg]; null without one. */
    val usualCutoffMinutes: Int?,
    /** Bonferroni-corrected p-value of the best split, null when nothing was testable. */
    val pValue: Double?,
    /** Number of candidate cutoffs that had enough nights on both sides to test. */
    val comparisons: Int,
    val hourlyImpact: List<HourlyImpact>,
    val confidence: ConfidenceLevel,
    val sampleSize: Int,
)

data class CaffeineEntry(
    val date: String,
    val eatenAt: String?,
    val caffeine: Double,
)

data class SleepDataPoint(
    val date: String,
    val sleepQuality: Double?,
    val sleepDurationMinutes: Double?,
    /** ISO instant, null when the night carries none. */
    val bedtime: String? = null,
)

private const val MIN_NIGHTS_PER_SIDE = 5
private const val MIN_QUALITY_DELTA = 0.5
private const val SIGNIFICANCE = 0.05

/**
 * Buckets nights by the hour of the day's last caffeine and scans cutoffs
 * 12:00–20:00 for the split with the strongest quality drop. Nine candidate
 * split points searched for a maximum is a maximally-selected statistic, so the
 * winner's Welch p-value is Bonferroni-corrected over the candidates that were
 * actually testable before it may replace the dose-based times.
 *
 * Those need no test: they count back from the bedtime (the median of the last
 * [CAFFEINE_BEDTIME_NIGHTS] nights that have one) by the hours the dose needs.
 */
fun computeCaffeineSleepCutoff(
    caffeineEntries: List<CaffeineEntry>,
    sleepData: List<SleepDataPoint>,
    timeZone: String,
): CaffeineSleepResult {
    val sleepByDate = mutableMapOf<String, Pair<Double, Double>>()
    val bedtimeByDate = mutableMapOf<String, Int>()
    for (s in sleepData) {
        s.bedtime?.let { localMinutesOfDay(it, timeZone) }?.let { bedtimeByDate[s.date] = it }
        if (s.sleepQuality != null && s.sleepDurationMinutes != null) {
            sleepByDate[s.date] = Pair(s.sleepQuality, s.sleepDurationMinutes)
        }
    }

    // Minutes and mg; of two entries at the same minute the larger one counts, whatever their order.
    val lastCaffeineByDate = mutableMapOf<String, Pair<Int, Double>>()
    for (entry in caffeineEntries) {
        if (entry.eatenAt == null || entry.caffeine <= 0) continue
        val minutes = localMinutesOfDay(entry.eatenAt, timeZone) ?: continue
        val existing = lastCaffeineByDate[entry.date]
        if (existing == null || minutes > existing.first || (minutes == existing.first && entry.caffeine > existing.second)) {
            lastCaffeineByDate[entry.date] = Pair(minutes, entry.caffeine)
        }
    }

    val hourBuckets = mutableMapOf<Int, Pair<MutableList<Double>, MutableList<Double>>>()
    for ((date, last) in lastCaffeineByDate) {
        val lastHour = last.first / 60
        val nextDate = shiftDate(date, 1)
        val sleep = sleepByDate[nextDate] ?: continue
        val bucket = hourBuckets.getOrPut(lastHour) { Pair(mutableListOf(), mutableListOf()) }
        bucket.first.add(sleep.first)
        bucket.second.add(sleep.second)
    }

    val sortedBuckets = hourBuckets.entries.sortedBy { it.key }
    val hourlyImpact =
        sortedBuckets.map { (hour, pair) ->
            HourlyImpact(
                hour = hour,
                avgQuality = mean(pair.first),
                avgDuration = mean(pair.second),
                count = pair.first.size,
            )
        }

    val sampleSize = hourlyImpact.sumOf { it.count }

    var comparisons = 0
    var bestCandidate: Int? = null
    var bestP = 1.0
    for (candidate in 12..20) {
        val before = sortedBuckets.filter { it.key < candidate }.flatMap { it.value.first }
        val after = sortedBuckets.filter { it.key >= candidate }.flatMap { it.value.first }
        if (before.size < MIN_NIGHTS_PER_SIDE || after.size < MIN_NIGHTS_PER_SIDE) continue
        comparisons++
        val delta = mean(before) - mean(after)
        if (delta <= MIN_QUALITY_DELTA) continue
        val pValue = welchTTest(before, after).pValue
        if (pValue < bestP) {
            bestP = pValue
            bestCandidate = candidate
        }
    }

    val correctedP = if (comparisons > 0) min(1.0, bestP * comparisons) else null
    val estimatedCutoffHour =
        if (bestCandidate != null && correctedP != null && correctedP < SIGNIFICANCE) bestCandidate else null

    val latestBedtimes =
        bedtimeByDate.entries
            .sortedByDescending { it.key }
            .take(CAFFEINE_BEDTIME_NIGHTS)
            .map { it.value }
    val medianBedtime = circularMedianMinutes(latestBedtimes)
    val bedtimeMinutes = medianBedtime ?: CAFFEINE_DEFAULT_BEDTIME_MINUTES
    val doseCutoffs = CAFFEINE_STEPS.map { DoseCutoff(it.maxMg, (bedtimeMinutes - it.hours * 60).mod(24 * 60)) }

    val usualDoseMg = median(lastCaffeineByDate.values.map { it.second })?.let { jsRound(it).toInt() }
    val usualCutoff = usualDoseMg?.let { dose -> doseCutoffs.firstOrNull { it.maxMg == null || dose <= it.maxMg } }

    return CaffeineSleepResult(
        estimatedCutoffHour = estimatedCutoffHour,
        bedtimeMinutes = bedtimeMinutes,
        bedtimeAssumed = medianBedtime == null,
        doseCutoffs = doseCutoffs,
        usualDoseMg = usualDoseMg,
        usualCutoffMinutes = usualCutoff?.cutoffMinutes,
        pValue = correctedP,
        comparisons = comparisons,
        hourlyImpact = hourlyImpact,
        confidence = getConfidenceLevel(sampleSize),
        sampleSize = sampleSize,
    )
}
