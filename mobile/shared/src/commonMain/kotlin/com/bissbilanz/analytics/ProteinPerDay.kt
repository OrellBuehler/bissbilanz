package com.bissbilanz.analytics

data class LowestProteinMeal(
    val mealType: String,
    /** Grams on an average day with this meal. */
    val avgProtein: Double,
)

data class ProteinPerDayResult(
    /** Grams, averaged over the days with entries. */
    val avgPerDay: Double,
    /** [avgPerDay] per kg of body weight; null without a weight. */
    val perKg: Double?,
    val lowestMeal: LowestProteinMeal?,
    val confidence: ConfidenceLevel,
    /** Days with entries. */
    val sampleSize: Int,
)

private const val SNACKS = "Snacks"

/**
 * Daily protein, which matters more than how it is split across meals. The lowest
 * meal is a hint where there is room: among the meal types logged on at least half
 * of the days (two or more, "Snacks" never counts), the one with the least protein
 * on the days it was logged. A tie goes to the earlier one in [mealOrder], meals it
 * does not name last and alphabetically. [entries] are date, meal type and grams.
 */
fun computeProteinPerDay(
    entries: List<Triple<String, String, Double>>,
    bodyWeightKg: Double?,
    mealOrder: List<String> = emptyList(),
): ProteinPerDayResult {
    val sampleSize = entries.distinctBy { it.first }.size
    val avgPerDay = if (sampleSize > 0) entries.sumOf { it.third } / sampleSize else 0.0

    fun position(mealType: String) = mealOrder.indexOf(mealType).let { if (it == -1) mealOrder.size else it }

    val usual =
        entries
            .groupBy { it.second }
            .mapValues { (_, rows) -> Pair(rows.sumOf { it.third }, rows.distinctBy { it.first }.size) }
            .filter { (mealType, meal) -> mealType != SNACKS && meal.second * 2 >= sampleSize }
            .map { (mealType, meal) -> LowestProteinMeal(mealType, meal.first / meal.second) }
            .sortedWith(compareBy({ it.avgProtein }, { position(it.mealType) }, { it.mealType }))

    return ProteinPerDayResult(
        avgPerDay = avgPerDay,
        perKg = if (sampleSize > 0 && bodyWeightKg != null && bodyWeightKg > 0) avgPerDay / bodyWeightKg else null,
        lowestMeal = if (usual.size >= 2) usual.first() else null,
        confidence = getConfidenceLevel(sampleSize),
        sampleSize = sampleSize,
    )
}
