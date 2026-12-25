package com.bissbilanz.analytics

import kotlin.math.abs

data class FoodSleepImpact(
    val foodName: String,
    val foodId: String,
    val avgQualityWith: Double,
    val avgQualityWithout: Double,
    val delta: Double,
    val occurrences: Int,
    val pValue: Double,
    /** Benjamini–Hochberg adjusted p across every food screened. */
    val qValue: Double,
)

data class FoodSleepResult(
    /** Only foods whose effect survives FDR control and the minimum effect size. */
    val foodImpacts: List<FoodSleepImpact>,
    val overallAvgQuality: Double,
    /** Number of foods that were testable (enough nights with and without). */
    val comparisons: Int,
)

data class EveningFoodEntry(
    val date: String,
    val foodId: String,
    val foodName: String,
    val nutrients: Map<String, Double>,
)

data class SleepQualityPoint(
    val date: String,
    val quality: Double,
)

const val FOOD_SLEEP_MIN_OCCURRENCES: Int = 5
private const val MIN_NIGHTS_WITHOUT = 3
private const val MIN_EFFECT = 0.5
private const val FDR_LEVEL = 0.1

/**
 * Screens every evening food for a difference in next-night sleep quality. A
 * night carries the date of the morning it ends, so the evening of day D pairs
 * with the night dated D + 1. Nights whose evening lies before the first evening
 * food are left out: what was eaten then is unknown, not "without". Each food's
 * Welch t-test is adjusted for the number of foods screened and only foods
 * clearing both the FDR threshold and a half-point minimum effect are returned,
 * so the user never sees the largest of many chance differences.
 */
fun detectFoodSleepPatterns(
    eveningFoods: List<EveningFoodEntry>,
    sleepData: List<SleepQualityPoint>,
    minOccurrences: Int = FOOD_SLEEP_MIN_OCCURRENCES,
): FoodSleepResult {
    if (sleepData.isEmpty()) return FoodSleepResult(foodImpacts = emptyList(), overallAvgQuality = 0.0, comparisons = 0)

    val sleepMap = LinkedHashMap<String, Double>()
    for (entry in sleepData) sleepMap[entry.date] = entry.quality

    val overallAvgQuality = mean(sleepData.map { it.quality })

    val firstEvening = eveningFoods.minOfOrNull { it.date }.orEmpty()
    val foodsByIdName = LinkedHashMap<String, Pair<String, MutableSet<String>>>()
    for (food in eveningFoods) {
        val night = shiftDate(food.date, 1)
        if (!sleepMap.containsKey(night)) continue
        val existing = foodsByIdName.getOrPut(food.foodId) { Pair(food.foodName, mutableSetOf()) }
        existing.second.add(night)
    }

    class Candidate(
        val impact: FoodSleepImpact,
    )

    val candidates = mutableListOf<Candidate>()
    for ((foodId, pair) in foodsByIdName) {
        val (name, dates) = pair
        if (dates.size < minOccurrences) continue
        val withQuality = mutableListOf<Double>()
        val withoutQuality = mutableListOf<Double>()
        for ((night, quality) in sleepMap) {
            if (night <= firstEvening) continue
            if (dates.contains(night)) withQuality.add(quality) else withoutQuality.add(quality)
        }
        if (withQuality.isEmpty() || withoutQuality.size < MIN_NIGHTS_WITHOUT) continue
        val avgQualityWith = mean(withQuality)
        val avgQualityWithout = mean(withoutQuality)
        val pValue = welchTTest(withQuality, withoutQuality).pValue
        candidates.add(
            Candidate(
                FoodSleepImpact(
                    foodName = name,
                    foodId = foodId,
                    avgQualityWith = avgQualityWith,
                    avgQualityWithout = avgQualityWithout,
                    delta = avgQualityWith - avgQualityWithout,
                    occurrences = dates.size,
                    pValue = pValue,
                    qValue = 1.0,
                ),
            ),
        )
    }

    val qValues = benjaminiHochberg(candidates.map { it.impact.pValue })
    val foodImpacts =
        candidates
            .mapIndexed { i, c -> c.impact.copy(qValue = qValues[i]) }
            .filter { abs(it.delta) >= MIN_EFFECT && it.qValue <= FDR_LEVEL }
            .sortedByDescending { abs(it.delta) }

    return FoodSleepResult(foodImpacts = foodImpacts, overallAvgQuality = overallAvgQuality, comparisons = candidates.size)
}
