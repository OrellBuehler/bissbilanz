package com.bissbilanz.android.health

import androidx.health.connect.client.units.Mass

/** Unit an extended nutrient is written to Health Connect's `NutritionRecord` in. */
enum class HealthNutrientUnit {
    GRAM,
    MILLIGRAM,
    MICROGRAM,
}

/**
 * One extended nutrient the app can write to Health Connect as part of the daily
 * nutrition totals, mirroring iOS's `HealthNutrient` catalog. Each is individually
 * opt-in and off by default — the five core macros (energy/protein/carbs/fat/fiber)
 * stay under the coarser [HealthSyncPreferences.writeNutrition] toggle, unchanged.
 */
data class HealthNutrient(
    val key: String,
    val unit: HealthNutrientUnit,
)

/**
 * Extended nutrients grouped the way the rest of the app groups them (see
 * `nutrientCategories()` in `SettingsScreen.kt`), filtered to the keys Health
 * Connect's `NutritionRecord` actually has a field for. `water` has no
 * `NutritionRecord` counterpart — Health Connect models water intake as a separate
 * `HydrationRecord` — and is deliberately absent, the same way iOS omits nutrients
 * HealthKit has no dietary type for.
 */
val EXTENDED_HEALTH_NUTRIENT_CATEGORIES: List<Pair<String, List<HealthNutrient>>> =
    listOf(
        "fat_breakdown" to
            listOf(
                HealthNutrient("saturatedFat", HealthNutrientUnit.GRAM),
                HealthNutrient("monounsaturatedFat", HealthNutrientUnit.GRAM),
                HealthNutrient("polyunsaturatedFat", HealthNutrientUnit.GRAM),
                HealthNutrient("cholesterol", HealthNutrientUnit.MILLIGRAM),
            ),
        "sugar_carb" to
            listOf(
                HealthNutrient("sugar", HealthNutrientUnit.GRAM),
            ),
        "mineral" to
            listOf(
                HealthNutrient("sodium", HealthNutrientUnit.MILLIGRAM),
                HealthNutrient("potassium", HealthNutrientUnit.MILLIGRAM),
                HealthNutrient("calcium", HealthNutrientUnit.MILLIGRAM),
                HealthNutrient("iron", HealthNutrientUnit.MILLIGRAM),
                HealthNutrient("magnesium", HealthNutrientUnit.MILLIGRAM),
                HealthNutrient("phosphorus", HealthNutrientUnit.MILLIGRAM),
                HealthNutrient("zinc", HealthNutrientUnit.MILLIGRAM),
                HealthNutrient("copper", HealthNutrientUnit.MILLIGRAM),
                HealthNutrient("manganese", HealthNutrientUnit.MILLIGRAM),
                HealthNutrient("selenium", HealthNutrientUnit.MICROGRAM),
                HealthNutrient("iodine", HealthNutrientUnit.MICROGRAM),
                HealthNutrient("chromium", HealthNutrientUnit.MICROGRAM),
                HealthNutrient("molybdenum", HealthNutrientUnit.MICROGRAM),
                HealthNutrient("chloride", HealthNutrientUnit.MILLIGRAM),
            ),
        "vitamin" to
            listOf(
                HealthNutrient("vitaminA", HealthNutrientUnit.MICROGRAM),
                HealthNutrient("vitaminB1", HealthNutrientUnit.MILLIGRAM),
                HealthNutrient("vitaminB2", HealthNutrientUnit.MILLIGRAM),
                HealthNutrient("vitaminB3", HealthNutrientUnit.MILLIGRAM),
                HealthNutrient("vitaminB5", HealthNutrientUnit.MILLIGRAM),
                HealthNutrient("vitaminB6", HealthNutrientUnit.MILLIGRAM),
                HealthNutrient("vitaminB7", HealthNutrientUnit.MICROGRAM),
                HealthNutrient("vitaminB9", HealthNutrientUnit.MICROGRAM),
                HealthNutrient("vitaminB12", HealthNutrientUnit.MICROGRAM),
                HealthNutrient("vitaminC", HealthNutrientUnit.MILLIGRAM),
                HealthNutrient("vitaminD", HealthNutrientUnit.MICROGRAM),
                HealthNutrient("vitaminE", HealthNutrientUnit.MILLIGRAM),
                HealthNutrient("vitaminK", HealthNutrientUnit.MICROGRAM),
            ),
        "other" to
            listOf(
                HealthNutrient("caffeine", HealthNutrientUnit.MILLIGRAM),
            ),
    )

val EXTENDED_HEALTH_NUTRIENTS: List<HealthNutrient> = EXTENDED_HEALTH_NUTRIENT_CATEGORIES.flatMap { it.second }

private val EXTENDED_HEALTH_NUTRIENT_BY_KEY: Map<String, HealthNutrient> = EXTENDED_HEALTH_NUTRIENTS.associateBy { it.key }

/** Looks up an already-resolved total by nutrient key and converts it to the unit that key's `NutritionRecord` field expects. */
internal fun Map<String, Double>.massOf(key: String): Mass? {
    val value = this[key] ?: return null
    return when (EXTENDED_HEALTH_NUTRIENT_BY_KEY[key]?.unit ?: return null) {
        HealthNutrientUnit.GRAM -> Mass.grams(value)
        HealthNutrientUnit.MILLIGRAM -> Mass.milligrams(value)
        HealthNutrientUnit.MICROGRAM -> Mass.micrograms(value)
    }
}
