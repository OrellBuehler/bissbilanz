package com.bissbilanz.analytics

import kotlinx.datetime.LocalDate

/**
 * Direction of a recent weight change, for the on-device trend indicator.
 * Lives in the shared module so the iOS and Android trend cards classify
 * identically instead of each re-deriving the thresholds.
 */
enum class WeightTrendDirection { RISING, FALLING, STEADY }

/**
 * Classifies a weight change (in kg) over a period into a trend direction.
 * Changes within [steadyBandKg] of zero are treated as daily-fluctuation noise
 * rather than a real trend.
 */
fun classifyWeightTrend(
    deltaKg: Double,
    steadyBandKg: Double = 0.3,
): WeightTrendDirection =
    when {
        deltaKg > steadyBandKg -> WeightTrendDirection.RISING
        deltaKg < -steadyBandKg -> WeightTrendDirection.FALLING
        else -> WeightTrendDirection.STEADY
    }

/** One dated weight measurement feeding the chart smoothing. */
data class WeightChartInput(
    val date: String,
    val weightKg: Double,
    val loggedAt: String? = null,
)

/** A collapsed per-day weight with its trailing calendar-day moving average. */
data class WeightChartPoint(
    val date: String,
    val weightKg: Double,
    val movingAvg: Double,
)

/**
 * The canonical weight-chart smoothing shared across server, web, Android and
 * iOS: same-date measurements collapse to the latest [WeightChartInput.loggedAt]
 * (later input order wins ties or missing timestamps), then each day gets the
 * average of the collapsed weights within the trailing [windowDays]-calendar-day
 * window ending on it. Days with sparse history average fewer points, so every
 * point has a value; a gap wider than the window resets the average rather than
 * smearing over it like a row-based window would. Mirrors the TS
 * `weightMovingAverage` and is locked by the golden parity vectors.
 */
fun weightMovingAverage(
    entries: List<WeightChartInput>,
    windowDays: Int = 7,
): List<WeightChartPoint> {
    require(windowDays >= 1) { "windowDays must be >= 1, was $windowDays" }
    val byDate = LinkedHashMap<String, WeightChartInput>()
    for (entry in entries) {
        runCatching { LocalDate.parse(entry.date) }.getOrNull() ?: continue
        val current = byDate[entry.date]
        if (current == null || (entry.loggedAt ?: "") >= (current.loggedAt ?: "")) {
            byDate[entry.date] = entry
        }
    }
    val daily = byDate.values.sortedBy { it.date }
    val epochDays = daily.map { LocalDate.parse(it.date).toEpochDays() }
    return daily.mapIndexed { i, entry ->
        val windowStart = epochDays[i] - (windowDays - 1)
        var sum = 0.0
        var count = 0
        var j = i
        while (j >= 0 && epochDays[j] >= windowStart) {
            sum += daily[j].weightKg
            count++
            j--
        }
        WeightChartPoint(date = entry.date, weightKg = entry.weightKg, movingAvg = sum / count)
    }
}

/** Slope and intercept of an ordinary least-squares line `y = slope * x + intercept`. */
data class LinearFit(
    val slope: Double,
    val intercept: Double,
)

/**
 * Ordinary least-squares fit of [ys] on [xs]. Returns null when the inputs are
 * mismatched in length, have fewer than two points, or have zero variance in x
 * (a vertical line has no defined slope).
 *
 * Callers pick their own x scale — entry index for evenly-spaced points, or day
 * offsets when real gaps between entries should matter — so the same fit backs
 * both the iOS and Android weight-projection charts.
 */
fun linearRegression(
    xs: List<Double>,
    ys: List<Double>,
): LinearFit? {
    val n = xs.size
    if (n < 2 || ys.size != n) return null
    val xMean = xs.sum() / n
    val yMean = ys.sum() / n
    var num = 0.0
    var den = 0.0
    for (i in 0 until n) {
        val dx = xs[i] - xMean
        num += dx * (ys[i] - yMean)
        den += dx * dx
    }
    if (den == 0.0) return null
    val slope = num / den
    return LinearFit(slope = slope, intercept = yMean - slope * xMean)
}

/** The weights a [WEIGHT_PROJECTION_WINDOW_DAYS]-day fit projects 14, 30 and 60 days past the newest entry, in kg. */
data class WeightProjections(
    val in14d: Double,
    val in30d: Double,
    val in60d: Double,
)

const val WEIGHT_PROJECTION_WINDOW_DAYS = 90

/**
 * The projected-weight figures of the weight screen: a least-squares line over
 * the entries of the last [windowDays] days before the newest entry, on real
 * day offsets, extrapolated from the newest entry's day and rounded to 0.1 kg.
 * Null with fewer than three dated entries in the window or when they all fall
 * on one day. Independent of the chart's range, which fits its own line.
 */
fun weightProjections(
    entries: List<WeightChartInput>,
    windowDays: Int = WEIGHT_PROJECTION_WINDOW_DAYS,
): WeightProjections? {
    val dated =
        entries.mapNotNull { entry ->
            runCatching { LocalDate.parse(entry.date.take(10)) }.getOrNull()?.let { it.toEpochDays() to entry.weightKg }
        }
    val newest = dated.maxOfOrNull { it.first } ?: return null
    val window = dated.filter { newest - it.first <= windowDays }
    if (window.size < 3) return null
    val first = window.minOf { it.first }
    val fit =
        linearRegression(
            xs = window.map { (it.first - first).toDouble() },
            ys = window.map { it.second },
        ) ?: return null
    val lastX = (newest - first).toDouble()

    fun project(days: Int): Double = kotlin.math.round((fit.slope * (lastX + days) + fit.intercept) * 10) / 10
    return WeightProjections(in14d = project(14), in30d = project(30), in60d = project(60))
}

/**
 * The weekly change under the weight headline: the mean of the entries in the
 * seven days up to the newest entry minus the mean of the seven days before
 * that. Averaging smooths the day-to-day fluctuation a point-to-point delta
 * would amplify. Null when either week has no entry.
 */
fun weightDelta7d(entries: List<WeightChartInput>): Double? {
    val dated =
        entries.mapNotNull { entry ->
            runCatching { LocalDate.parse(entry.date.take(10)) }.getOrNull()?.let { it.toEpochDays() to entry.weightKg }
        }
    val newest = dated.maxOfOrNull { it.first } ?: return null
    val recent = dated.filter { newest - it.first < 7 }.map { it.second }
    val previous = dated.filter { newest - it.first in 7 until 14 }.map { it.second }
    if (recent.isEmpty() || previous.isEmpty()) return null
    return recent.average() - previous.average()
}
