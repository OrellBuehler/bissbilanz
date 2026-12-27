package com.bissbilanz.android.mealplan

import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.repository.PreferencesRepository
import com.bissbilanz.util.mealTypes
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flow

/** The meal types there are; [custom] is null while the server could not be asked. */
data class MealTypes(
    val custom: List<String>?,
    val order: List<String> = emptyList(),
) {
    /** In the user's order. Unknown custom types keep whatever is in [selected]. */
    fun available(selected: Set<String>): List<String> =
        (mealTypes + (custom ?: selected.toList()))
            .distinct()
            .sortedBy { type -> order.indexOf(type).takeIf { it >= 0 } ?: order.size }

    /** The ticked types that still exist, or the default ones when none does. */
    fun chosen(selected: Set<String>): List<String> {
        val available = available(selected)
        return available
            .filter { it in selected }
            .ifEmpty { available.filter { it in StoredFillRules().mealTypes } }
    }
}

class FillMealTypes(
    private val api: BissbilanzApi,
    private val appModeManager: AppModeManager,
    private val preferencesRepo: PreferencesRepository,
    private val errorReporter: ErrorReporter,
) {
    fun watch(): Flow<MealTypes> =
        combine(
            flow {
                emit(if (appModeManager.isLocal) emptyList() else null)
                if (!appModeManager.isLocal) custom()?.let { emit(it) }
            },
            preferencesRepo.preferences(),
        ) { custom, preferences -> MealTypes(custom, preferences?.mealOrder.orEmpty()) }

    suspend fun current(): MealTypes =
        MealTypes(
            custom = if (appModeManager.isLocal) emptyList() else custom(),
            order =
                preferencesRepo
                    .preferences()
                    .first()
                    ?.mealOrder
                    .orEmpty(),
        )

    private suspend fun custom(): List<String>? =
        try {
            api
                .getMealTypes()
                .mealTypes
                .sortedBy { it.sortOrder }
                .map { it.name }
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            errorReporter.captureException(e)
            null
        }
}
