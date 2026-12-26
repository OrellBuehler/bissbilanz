package com.bissbilanz.analytics

/**
 * Which days of data each insight is computed on, and how far below its normal
 * threshold it may still show as a rough estimate. Mirrors
 * `src/lib/analytics/insight-windows.ts` line for line; the golden vectors hold
 * the two together, so web, Android and iOS widen the same insights by the same
 * amount.
 *
 * [id] is the web's insight card id. [MEAL_TIMING] is the apps' eating-window
 * summary (the web shows that as `eating-window` and `meal-spacing`).
 *
 * - Plain summaries of the range (averages, shares, scores) follow the range and
 *   show as a rough estimate from [INSIGHT_ROUGH_MIN_DAYS] days.
 * - Weekday vs weekend needs several weekends; food diversity counts weeks.
 * - The TDEE model and the forecast built on it look at the TDEE window only,
 *   whatever the range, and the plateau test at its own shorter one. Its deficit
 *   still comes from the TDEE window's estimate, so its data has to cover that.
 *   Their rough tier lives in [computeAdaptiveTDEE], so the table carries none
 *   for them.
 * - Correlations need 7 or more pairs (or 5 nights per side) and keep their
 *   significance filters, so they get a wider window but no rough tier.
 * - NOVA counts entries (7 come within two or three days), so it follows the
 *   range without a rough tier. Omega averages days like the other summaries and
 *   reads them with the nutrient-adequacy rule, so it shares that card's tier.
 */
enum class InsightKind(
    val id: String,
    /** Days the insight needs at least; 0 when it simply follows the selected range. */
    val minDays: Int,
    /** Computed on exactly [minDays], whatever the range (the TDEE model's own window). */
    val fixed: Boolean,
    /**
     * Smallest sample (in the unit the insight counts) shown as a rough estimate
     * below the normal threshold; null when the insight has no rough tier.
     */
    val roughFloor: Int?,
) {
    NOVA_SCORE("nova-score", 0, false, null),
    OMEGA_RATIO("omega-ratio", 0, false, INSIGHT_ROUGH_MIN_DAYS),
    DII_SCORE("dii-score", 0, false, INSIGHT_ROUGH_MIN_DAYS),
    TEF("tef", 0, false, INSIGHT_ROUGH_MIN_DAYS),
    PROTEIN_DISTRIBUTION("protein-distribution", 0, false, INSIGHT_ROUGH_MIN_DAYS),
    CALORIE_FRONT_LOADING("calorie-front-loading", 0, false, INSIGHT_ROUGH_MIN_DAYS),
    CALORIE_CYCLING("calorie-cycling", 0, false, INSIGHT_ROUGH_MIN_DAYS),
    MEAL_REGULARITY("meal-regularity", 0, false, INSIGHT_ROUGH_MIN_DAYS),
    EATING_WINDOW("eating-window", 0, false, INSIGHT_ROUGH_MIN_DAYS),
    MEAL_SPACING("meal-spacing", 0, false, INSIGHT_ROUGH_MIN_DAYS),
    MEAL_TIMING("meal-timing", 0, false, null),
    NUTRIENT_ADEQUACY("nutrient-adequacy", 0, false, INSIGHT_ROUGH_MIN_DAYS),
    WEEKDAY_WEEKEND("weekday-weekend", INSIGHT_WEEKDAY_WEEKEND_WINDOW_DAYS, false, INSIGHT_ROUGH_MIN_DAYS_PER_SIDE),
    FOOD_DIVERSITY("food-diversity", INSIGHT_FOOD_DIVERSITY_WINDOW_DAYS, false, INSIGHT_ROUGH_MIN_WEEKS),
    ADAPTIVE_TDEE("adaptive-tdee", TDEE_WINDOW_DAYS, true, null),
    PLATEAU_DETECTION("plateau-detection", PLATEAU_WINDOW_DAYS, true, null),
    WEIGHT_FORECAST("weight-forecast", TDEE_WINDOW_DAYS, true, null),
    SODIUM_WEIGHT("sodium-weight", INSIGHT_CORRELATION_WINDOW_DAYS, false, null),
    CALORIC_LAG("caloric-lag", INSIGHT_CORRELATION_WINDOW_DAYS, false, null),
    MACRO_IMPACT("macro-impact", INSIGHT_CORRELATION_WINDOW_DAYS, false, null),
    MEAL_TIMING_WEIGHT("meal-timing-weight", INSIGHT_CORRELATION_WINDOW_DAYS, false, null),
    MICRONUTRIENT_GAPS("micronutrient-gaps", INSIGHT_CORRELATION_WINDOW_DAYS, false, null),
    FOOD_SLEEP("food-sleep", INSIGHT_CORRELATION_WINDOW_DAYS, false, null),
    NUTRIENT_SLEEP("nutrient-sleep", INSIGHT_CORRELATION_WINDOW_DAYS, false, null),
    PRE_SLEEP_WINDOW("pre-sleep-window", INSIGHT_CORRELATION_WINDOW_DAYS, false, null),
    CAFFEINE_SLEEP("caffeine-sleep", INSIGHT_CORRELATION_WINDOW_DAYS, false, null),
    ;

    /** Days of data this insight is computed on when the screen shows the last [rangeDays] days. */
    fun windowDays(rangeDays: Int): Int = if (fixed) minDays else maxOf(rangeDays, minDays)

    /**
     * True when a result the analytics rated insufficient still has enough data for
     * a rough estimate: at least [roughFloor], counted in the insight's own unit
     * (days; weeks for food diversity; the smaller of weekdays and weekend days for
     * the weekday/weekend split). Shown as low confidence with a warning.
     */
    fun isRoughEstimate(
        confidence: ConfidenceLevel,
        sampleSize: Int,
    ): Boolean {
        val floor = roughFloor ?: return false
        return confidence == ConfidenceLevel.INSUFFICIENT && sampleSize >= floor
    }

    companion object {
        fun fromId(id: String): InsightKind = entries.first { it.id == id }
    }
}

/** Days the insights screen has to load so every insight finds its window in them. */
fun insightsLoadDays(rangeDays: Int): Int = InsightKind.entries.maxOf { it.windowDays(rangeDays) }
