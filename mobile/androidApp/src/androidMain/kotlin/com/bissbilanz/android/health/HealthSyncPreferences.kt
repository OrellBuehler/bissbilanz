package com.bissbilanz.android.health

import android.content.Context
import java.time.Instant

/** What an import counts as a day's activity calories. */
enum class HealthActivityScope(
    val key: String,
) {
    /** The active calories burned in recorded workouts. */
    WORKOUTS("workouts"),

    /** The whole day's active calories, everyday movement included. */
    ALL_ACTIVITY("all_activity"),
}

/**
 * Per-direction Health Connect toggles. Split the way iOS splits them: someone
 * whose scale already writes to Health Connect wants the read side only, and
 * would get duplicates if the app wrote back.
 */
class HealthSyncPreferences(
    context: Context,
) {
    private val prefs = context.getSharedPreferences("health_connect", Context.MODE_PRIVATE)

    var readWeight: Boolean
        get() = prefs.getBoolean(KEY_READ_WEIGHT, false)
        set(value) = prefs.edit().putBoolean(KEY_READ_WEIGHT, value).apply()

    var writeWeight: Boolean
        get() = prefs.getBoolean(KEY_WRITE_WEIGHT, false)
        set(value) = prefs.edit().putBoolean(KEY_WRITE_WEIGHT, value).apply()

    var readSleep: Boolean
        get() = prefs.getBoolean(KEY_READ_SLEEP, false)
        set(value) = prefs.edit().putBoolean(KEY_READ_SLEEP, value).apply()

    var writeSleep: Boolean
        get() = prefs.getBoolean(KEY_WRITE_SLEEP, false)
        set(value) = prefs.edit().putBoolean(KEY_WRITE_SLEEP, value).apply()

    /** Reads active calories into the day's `activityCalories`; [activityScope] says which count. */
    var readActivity: Boolean
        get() = prefs.getBoolean(KEY_READ_ACTIVITY, false)
        set(value) = prefs.edit().putBoolean(KEY_READ_ACTIVITY, value).apply()

    /** The user's choice of what counts as activity, workouts until chosen. */
    var activityScope: HealthActivityScope
        get() = storedScope(KEY_ACTIVITY_SCOPE) ?: HealthActivityScope.WORKOUTS
        set(value) = prefs.edit().putString(KEY_ACTIVITY_SCOPE, value.key).apply()

    /**
     * What the stored activity calories were last imported with, null before the first
     * import. Builds without the choice imported workouts only.
     */
    var importedActivityScope: HealthActivityScope?
        get() = storedScope(KEY_IMPORTED_ACTIVITY_SCOPE) ?: lastActivityImportAt?.let { HealthActivityScope.WORKOUTS }
        set(value) = prefs.edit().putString(KEY_IMPORTED_ACTIVITY_SCOPE, value?.key).apply()

    private fun storedScope(key: String): HealthActivityScope? =
        prefs.getString(key, null)?.let { stored -> HealthActivityScope.entries.firstOrNull { it.key == stored } }

    var writeNutrition: Boolean
        get() = prefs.getBoolean(KEY_WRITE_NUTRITION, false)
        set(value) = prefs.edit().putBoolean(KEY_WRITE_NUTRITION, value).apply()

    /** Imports also while the app is closed ([HealthImportWorker]). */
    var readInBackground: Boolean
        get() = prefs.getBoolean(KEY_READ_IN_BACKGROUND, false)
        set(value) = prefs.edit().putBoolean(KEY_READ_IN_BACKGROUND, value).apply()

    /** Writes the water counter's day total. */
    var writeWater: Boolean
        get() = prefs.getBoolean(KEY_WRITE_WATER, false)
        set(value) = prefs.edit().putBoolean(KEY_WRITE_WATER, value).apply()

    /** Timestamp of the last successful export or import, for the settings screen's status row. */
    var lastSyncedAt: Instant?
        get() = prefs.getLong(KEY_LAST_SYNCED_AT, -1L).takeIf { it >= 0 }?.let(Instant::ofEpochMilli)
        set(value) {
            val editor = prefs.edit()
            if (value == null) {
                editor.remove(KEY_LAST_SYNCED_AT)
            } else {
                editor.putLong(KEY_LAST_SYNCED_AT, value.toEpochMilli())
            }
            editor.apply()
        }

    /**
     * Timestamp of the last successful activity-calories import. Unset means the next
     * import scans the full look-back window; otherwise it starts a few days before this.
     */
    var lastActivityImportAt: Instant?
        get() = prefs.getLong(KEY_LAST_ACTIVITY_IMPORT_AT, -1L).takeIf { it >= 0 }?.let(Instant::ofEpochMilli)
        set(value) {
            val editor = prefs.edit()
            if (value == null) {
                editor.remove(KEY_LAST_ACTIVITY_IMPORT_AT)
            } else {
                editor.putLong(KEY_LAST_ACTIVITY_IMPORT_AT, value.toEpochMilli())
            }
            editor.apply()
        }

    val anyReadEnabled: Boolean
        get() = readWeight || readSleep || readActivity

    val anyEnabled: Boolean
        get() = anyReadEnabled || writeWeight || writeSleep || writeNutrition || writeWater

    /** Per-nutrient opt-in for [EXTENDED_HEALTH_NUTRIENTS], off by default like iOS. */
    fun nutrientEnabled(key: String): Boolean = prefs.getBoolean(nutrientPrefKey(key), false)

    fun setNutrientEnabled(
        key: String,
        value: Boolean,
    ) {
        prefs.edit().putBoolean(nutrientPrefKey(key), value).apply()
    }

    fun setAllNutrientsEnabled(value: Boolean) {
        val editor = prefs.edit()
        EXTENDED_HEALTH_NUTRIENTS.forEach { editor.putBoolean(nutrientPrefKey(it.key), value) }
        editor.apply()
    }

    fun enabledNutrientKeys(): Set<String> = EXTENDED_HEALTH_NUTRIENTS.filter { nutrientEnabled(it.key) }.map { it.key }.toSet()

    /** Turns every toggle off and clears the last-synced marker, for the settings screen's disconnect action. */
    fun reset() {
        prefs.edit().clear().apply()
    }

    private fun nutrientPrefKey(key: String) = "$KEY_NUTRIENT_PREFIX$key"

    private companion object {
        const val KEY_READ_WEIGHT = "read_weight"
        const val KEY_WRITE_WEIGHT = "write_weight"
        const val KEY_READ_SLEEP = "read_sleep"
        const val KEY_WRITE_SLEEP = "write_sleep"
        const val KEY_READ_ACTIVITY = "read_activity"
        const val KEY_ACTIVITY_SCOPE = "activity_scope"
        const val KEY_IMPORTED_ACTIVITY_SCOPE = "imported_activity_scope"
        const val KEY_WRITE_NUTRITION = "write_nutrition"
        const val KEY_READ_IN_BACKGROUND = "read_in_background"
        const val KEY_WRITE_WATER = "write_water"
        const val KEY_LAST_SYNCED_AT = "last_synced_at"
        const val KEY_LAST_ACTIVITY_IMPORT_AT = "last_activity_import_at"
        const val KEY_NUTRIENT_PREFIX = "nutrient_"
    }
}
