package com.bissbilanz.android.mealplan

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

data class StoredFillRules(
    val mealTypes: Set<String> = setOf("Lunch", "Dinner"),
    val onlyRated: Boolean = false,
    val maxPerWeek: Int = 2,
    val useLeftovers: Boolean = true,
)

/** The rules of "Fill the gaps", kept on this device. */
class FillRulesStore(
    context: Context,
) {
    private val prefs = context.getSharedPreferences("meal_plan_fill", Context.MODE_PRIVATE)

    private val _rules = MutableStateFlow(read())
    val rules: StateFlow<StoredFillRules> = _rules.asStateFlow()

    fun save(rules: StoredFillRules) {
        prefs
            .edit()
            .putStringSet("meal_types", rules.mealTypes)
            .putBoolean("only_rated", rules.onlyRated)
            .putInt("max_per_week", rules.maxPerWeek)
            .putBoolean("use_leftovers", rules.useLeftovers)
            .apply()
        _rules.value = rules
    }

    private fun read(): StoredFillRules {
        val defaults = StoredFillRules()
        return StoredFillRules(
            mealTypes = prefs.getStringSet("meal_types", null)?.toSet()?.ifEmpty { null } ?: defaults.mealTypes,
            onlyRated = prefs.getBoolean("only_rated", defaults.onlyRated),
            maxPerWeek = prefs.getInt("max_per_week", defaults.maxPerWeek),
            useLeftovers = prefs.getBoolean("use_leftovers", defaults.useLeftovers),
        )
    }
}
