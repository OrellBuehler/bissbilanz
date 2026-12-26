package com.bissbilanz.analytics

import kotlinx.datetime.LocalDate
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

data class TDEEResult(
    val estimatedTDEE: Double?,
    val trend: String,
    val avgIntake: Double,
    val weeklyRate: Double,
    val confidence: ConfidenceLevel,
    /** Weigh-ins in the window. */
    val sampleSize: Int,
    /** Days in the window with calories logged. */
    val calorieDays: Int = 0,
    /** Calendar days spanned by the weigh-ins in the window (first to last, inclusive). */
    val spanDays: Int = 0,
    /**
     * Below the normal thresholds but above the rough floor, computed only when the
     * caller asked for it (`allowRough`); [confidence] is then LOW.
     */
    val roughEstimate: Boolean = false,
    /** The estimate's 95% range (see [calorieRange]); null without an estimate and for a rough one. */
    val rangeLow: Double? = null,
    val rangeHigh: Double? = null,
)

/** What a TDEE estimate below the rough floor still lacks; all zero/false once it can be shown. */
data class TDEEShortfall(
    val weighIns: Int,
    val calorieDays: Int,
    val span: Boolean,
)

fun tdeeShortfall(result: TDEEResult): TDEEShortfall {
    if (result.confidence != ConfidenceLevel.INSUFFICIENT) return TDEEShortfall(0, 0, false)
    val weighIns = maxOf(0, TDEE_ROUGH_MIN_WEIGH_INS - result.sampleSize)
    return TDEEShortfall(
        weighIns = weighIns,
        calorieDays = maxOf(0, TDEE_ROUGH_MIN_CALORIE_DAYS - result.calorieDays),
        span = weighIns == 0 && result.spanDays < TDEE_ROUGH_MIN_SPAN_DAYS,
    )
}

data class PlateauResult(
    val isPlateaued: Boolean,
    /** Calendar days spanned by the weights the plateau test ran on. */
    val plateauDays: Int,
    val estimatedDeficit: Double?,
    /**
     * "intake_variance" or "none". Metabolic adaptation and sodium-driven water
     * retention are not identifiable from a scale plus a food log, so they are no
     * longer asserted.
     */
    val cause: String,
    val confidence: ConfidenceLevel,
    val sampleSize: Int,
)

data class WeightForecast(
    /** Trailing 7-day smoothed weight the projection is anchored on. */
    val currentWeight: Double?,
    val weeklyRate: Double,
    val day30: Double?,
    val day60: Double?,
    val day90: Double?,
    val sampleSize: Int,
    val confidence: ConfidenceLevel,
    /** The weekly rate came from a rough TDEE estimate (see [TDEEResult.roughEstimate]). */
    val roughEstimate: Boolean = false,
)

private const val MIN_MAINTENANCE_KCAL = 1200.0
private const val MAX_MAINTENANCE_KCAL = 5000.0

internal class DatedPoint(
    val date: String,
    val day: Int,
    val value: Double,
)

private fun epochDay(date: String): Int = LocalDate.parse(date).toEpochDays().toInt()

/**
 * OLS slope of value on calendar day (kg/day). Regressing on the date rather
 * than the row index keeps sparse logging from compressing time.
 */
private fun slopePerDay(points: List<DatedPoint>): Double {
    val n = points.size
    val xMean = points.sumOf { it.day.toDouble() } / n
    val yMean = points.sumOf { it.value } / n
    var num = 0.0
    var den = 0.0
    for (p in points) {
        val dx = p.day - xMean
        num += dx * (p.value - yMean)
        den += dx * dx
    }
    return if (den == 0.0) 0.0 else num / den
}

/** The 95% range of a maintenance estimate in kcal, see [calorieRange]. */
data class CalorieRange(
    val low: Double,
    val high: Double,
)

/**
 * 95% range of a maintenance estimate, from how far the weigh-ins scatter around
 * their own trend: the standard error of the OLS slope (kg/day) times the Student
 * quantile times [kcalPerKg], at least [TDEE_RANGE_MIN_HALF_WIDTH_KCAL] either way
 * because a food log is never exact. Kept within the plausible 1200–5000 kcal and
 * rounded to [TDEE_RANGE_ROUND_KCAL]. Null below three weigh-ins and for an
 * estimate outside the plausible band.
 */
internal fun calorieRange(
    estimate: Double,
    points: List<DatedPoint>,
    kcalPerKg: Double,
): CalorieRange? {
    val n = points.size
    if (n < 3 || estimate < MIN_MAINTENANCE_KCAL || estimate > MAX_MAINTENANCE_KCAL) return null
    val slope = slopePerDay(points)
    val xMean = points.sumOf { it.day.toDouble() } / n
    val yMean = points.sumOf { it.value } / n
    var ssr = 0.0
    var sxx = 0.0
    for (p in points) {
        val dx = p.day - xMean
        val residual = p.value - yMean - slope * dx
        ssr += residual * residual
        sxx += dx * dx
    }
    val se = sqrt(ssr / (n - 2) / sxx)
    val halfWidth = max(TDEE_RANGE_MIN_HALF_WIDTH_KCAL, studentT95((n - 2).toDouble()) * se * kcalPerKg)

    fun roundTo(kcal: Double) = jsRound(kcal / TDEE_RANGE_ROUND_KCAL) * TDEE_RANGE_ROUND_KCAL
    return CalorieRange(
        low = roundTo(max(MIN_MAINTENANCE_KCAL, estimate - halfWidth)),
        high = roundTo(min(MAX_MAINTENANCE_KCAL, estimate + halfWidth)),
    )
}

/** One weight per measured date (same-date entries collapse to the latest); the slope is fitted to these. */
internal fun measuredWeights(series: List<Pair<String, Double?>>): List<DatedPoint> =
    weightMovingAverage(series.mapNotNull { (date, kg) -> kg?.let { WeightChartInput(date, it) } }, 1)
        .map { DatedPoint(it.date, epochDay(it.date), it.weightKg) }

/** Trailing 7-calendar-day smoothed weights, one per measured date, for the projection anchor. */
private fun smoothedWeights(series: List<Pair<String, Double?>>): List<DatedPoint> =
    weightMovingAverage(series.mapNotNull { (date, kg) -> kg?.let { WeightChartInput(date, it) } }, 7)
        .map { DatedPoint(it.date, epochDay(it.date), it.movingAvg) }

private fun stddev(values: List<Double>): Double {
    val m = mean(values)
    return sqrt(values.sumOf { (it - m) * (it - m) } / values.size)
}

private fun cutoffFromData(
    dates: List<String>,
    windowDays: Int,
): String {
    if (dates.isEmpty()) return ""
    val maxDate = dates.max()
    return shiftDate(maxDate, -windowDays)
}

private class WindowInputs(
    val weights: List<DatedPoint>,
    val calories: List<Double>,
)

private fun windowInputs(
    weightSeries: List<Pair<String, Double?>>,
    calorieSeries: List<Pair<String, Double?>>,
    windowDays: Int,
): WindowInputs {
    val allDates = weightSeries.map { it.first } + calorieSeries.map { it.first }
    val cutoff = cutoffFromData(allDates, windowDays)
    val weights = measuredWeights(weightSeries).filter { it.date >= cutoff }
    val calories = calorieSeries.filter { it.first >= cutoff && it.second != null }.map { it.second!! }
    return WindowInputs(weights, calories)
}

/**
 * [allowRough] returns a rough estimate (LOW confidence, [TDEEResult.roughEstimate]
 * set) when the window has fewer weigh-ins or logged days than the normal
 * thresholds but at least [TDEE_ROUGH_MIN_WEIGH_INS] weigh-ins spanning
 * [TDEE_ROUGH_MIN_SPAN_DAYS] days and [TDEE_ROUGH_MIN_CALORIE_DAYS] logged days.
 * Off by default, so every existing caller keeps the old verdict; the insight
 * cards opt in.
 */
fun computeAdaptiveTDEE(
    weightSeries: List<Pair<String, Double?>>,
    calorieSeries: List<Pair<String, Double?>>,
    windowDays: Int = TDEE_WINDOW_DAYS,
    allowRough: Boolean = false,
): TDEEResult {
    val (weights, calories) = windowInputs(weightSeries, calorieSeries, windowDays).let { Pair(it.weights, it.calories) }
    val sampleSize = weights.size
    val calorieDays = calories.size
    val spanDays = if (weights.isNotEmpty()) weights.last().day - weights.first().day + 1 else 0
    val normal = sampleSize >= TDEE_MIN_WEIGH_INS && calorieDays >= TDEE_MIN_CALORIE_DAYS
    val rough =
        !normal &&
            allowRough &&
            sampleSize >= TDEE_ROUGH_MIN_WEIGH_INS &&
            spanDays >= TDEE_ROUGH_MIN_SPAN_DAYS &&
            calorieDays >= TDEE_ROUGH_MIN_CALORIE_DAYS
    if (!normal && !rough) {
        return TDEEResult(
            estimatedTDEE = null,
            trend = "maintenance",
            avgIntake = if (calories.isNotEmpty()) mean(calories) else 0.0,
            weeklyRate = 0.0,
            confidence = ConfidenceLevel.INSUFFICIENT,
            sampleSize = sampleSize,
            calorieDays = calorieDays,
            spanDays = spanDays,
            roughEstimate = false,
        )
    }
    val weeklyRate = slopePerDay(weights) * 7
    val weeklyEnergyBalance = weeklyRate * KCAL_PER_KG_FAT
    val avgDailyIntake = mean(calories)
    var estimatedTDEE = avgDailyIntake - weeklyEnergyBalance / 7
    var confidence: ConfidenceLevel =
        when {
            rough || sampleSize < 14 -> ConfidenceLevel.LOW
            sampleSize >= 21 -> ConfidenceLevel.HIGH
            else -> ConfidenceLevel.MEDIUM
        }
    if (estimatedTDEE < MIN_MAINTENANCE_KCAL || estimatedTDEE > MAX_MAINTENANCE_KCAL) {
        estimatedTDEE = max(MIN_MAINTENANCE_KCAL, min(MAX_MAINTENANCE_KCAL, estimatedTDEE))
        confidence = ConfidenceLevel.LOW
    }
    val range = if (rough) null else calorieRange(estimatedTDEE, weights, KCAL_PER_KG_FAT)
    val trend =
        when {
            weeklyRate < -0.05 -> "loss"
            weeklyRate > 0.05 -> "gain"
            else -> "maintenance"
        }
    return TDEEResult(
        estimatedTDEE = estimatedTDEE,
        trend = trend,
        avgIntake = avgDailyIntake,
        weeklyRate = weeklyRate,
        confidence = confidence,
        sampleSize = sampleSize,
        calorieDays = calorieDays,
        spanDays = spanDays,
        roughEstimate = rough,
        rangeLow = range?.low,
        rangeHigh = range?.high,
    )
}

/**
 * Looks at its own [PLATEAU_WINDOW_DAYS], not at the longer TDEE window: a plateau
 * is about the latest two weeks, [estimatedTDEE] is the best estimate available.
 */
fun detectPlateau(
    weightSeries: List<Pair<String, Double?>>,
    calorieSeries: List<Pair<String, Double?>>,
    estimatedTDEE: Double?,
): PlateauResult {
    val inputs = windowInputs(weightSeries, calorieSeries, PLATEAU_WINDOW_DAYS)
    val weights = inputs.weights
    val calories = inputs.calories
    val sampleSize = weights.size
    val confidence: ConfidenceLevel =
        when {
            sampleSize >= 14 -> ConfidenceLevel.MEDIUM
            sampleSize >= 7 -> ConfidenceLevel.LOW
            else -> ConfidenceLevel.INSUFFICIENT
        }

    fun notPlateaued(conf: ConfidenceLevel) =
        PlateauResult(
            isPlateaued = false,
            plateauDays = 0,
            estimatedDeficit = null,
            cause = "none",
            confidence = conf,
            sampleSize = sampleSize,
        )

    if (sampleSize < 3) return notPlateaued(ConfidenceLevel.INSUFFICIENT)
    val spanDays = weights.last().day - weights.first().day + 1
    // Fewer than seven weigh-ins over fewer than ten days cannot separate "flat"
    // from "not enough data": the slope's own standard error is of the order of
    // the plateau threshold there.
    if (sampleSize < 7 || spanDays < PLATEAU_MIN_SPAN_DAYS) return notPlateaued(confidence)
    val weeklyRate = slopePerDay(weights) * 7
    if (abs(weeklyRate) >= PLATEAU_THRESHOLD_KG_PER_WEEK) return notPlateaued(confidence)

    val estimatedDeficit = if (estimatedTDEE != null && calories.isNotEmpty()) estimatedTDEE - mean(calories) else null
    val cause = if (calories.isNotEmpty() && stddev(calories) > 300) "intake_variance" else "none"
    return PlateauResult(
        isPlateaued = true,
        plateauDays = spanDays,
        estimatedDeficit = estimatedDeficit,
        cause = cause,
        confidence = confidence,
        sampleSize = sampleSize,
    )
}

/**
 * Projects the smoothed current weight forward at [weeklyRate], decelerating as
 * expenditure falls with mass (≈ 22 kcal/kg/day, Hall 2011): an exponential
 * approach with time constant τ = 7700 / 22 ≈ 350 days. [rateConfidence] is the
 * confidence of the rate estimate itself, which is what the projection rests on.
 */
fun projectWeight(
    weightSeries: List<Pair<String, Double?>>,
    weeklyRate: Double,
    rateConfidence: ConfidenceLevel? = null,
    rateRough: Boolean = false,
): WeightForecast {
    val smoothed = smoothedWeights(weightSeries)
    val currentWeight = smoothed.lastOrNull()?.value
    val sampleSize = smoothed.size
    val confidence: ConfidenceLevel =
        rateConfidence
            ?: when {
                sampleSize > 21 -> ConfidenceLevel.HIGH
                sampleSize > 14 -> ConfidenceLevel.MEDIUM
                sampleSize > 7 -> ConfidenceLevel.LOW
                else -> ConfidenceLevel.INSUFFICIENT
            }
    val tau = KCAL_PER_KG_FAT / EXPENDITURE_PER_KG_KCAL_PER_DAY
    val dailyRate = weeklyRate / 7

    fun project(days: Int): Double? = currentWeight?.let { it + dailyRate * tau * (1 - exp(-days / tau)) }
    return WeightForecast(
        currentWeight = currentWeight,
        weeklyRate = weeklyRate,
        day30 = project(30),
        day60 = project(60),
        day90 = project(90),
        sampleSize = sampleSize,
        confidence = confidence,
        roughEstimate = rateRough,
    )
}
