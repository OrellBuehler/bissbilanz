package com.bissbilanz.repository

import com.bissbilanz.api.generated.model.EntryRangeItem
import com.bissbilanz.model.Entry
import com.bissbilanz.userdata.UserDataDatabaseQueries
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlin.time.Instant

/**
 * Writes [entry] into the local entry cache, flattening the macro columns the day-log
 * and dashboard queries sort and sum on. Shared with the sync manager, which swaps an
 * uploaded temp-id row for the server record and has to produce an identical row.
 */
internal fun UserDataDatabaseQueries.cacheEntryRow(
    entry: Entry,
    json: Json,
) {
    insertEntry(
        id = entry.id,
        date = entry.date,
        mealType = entry.mealType,
        servings = entry.servings,
        foodId = entry.foodId,
        recipeId = entry.recipeId,
        foodName = entry.quickName ?: entry.food?.name ?: entry.recipe?.name ?: entry.foodName,
        calories = entry.quickCalories ?: entry.food?.calories ?: entry.calories ?: 0.0,
        protein = entry.quickProtein ?: entry.food?.protein ?: entry.protein ?: 0.0,
        carbs = entry.quickCarbs ?: entry.food?.carbs ?: entry.carbs ?: 0.0,
        fat = entry.quickFat ?: entry.food?.fat ?: entry.fat ?: 0.0,
        fiber = entry.quickFiber ?: entry.food?.fiber ?: entry.fiber ?: 0.0,
        jsonData = json.encodeToString(entry),
        loggedAt = entry.loggedAtMillis(),
        plannedMealId = entry.plannedMealId,
    )
}

/** When the entry was logged, for the recent-foods order: its creation time, else its eaten time. */
internal fun Entry.loggedAtMillis(): Long? =
    listOfNotNull(createdAt, eatenAt).firstNotNullOfOrNull { Instant.parseOrNull(it) }?.toEpochMilliseconds()

internal fun EntryRangeItem.toEntry(): Entry =
    Entry(
        id = id,
        foodId = foodId,
        recipeId = recipeId,
        supplementId = supplementId,
        date = date,
        mealType = mealType,
        servings = servings,
        notes = notes,
        quickName = quickName,
        quickCalories = quickCalories,
        quickProtein = quickProtein,
        quickCarbs = quickCarbs,
        quickFat = quickFat,
        quickFiber = quickFiber,
        quickNutrients = quickNutrients,
        eatenAt = eatenAt,
        foodName = foodName,
        calories = calories,
        protein = protein,
        carbs = carbs,
        fat = fat,
        fiber = fiber,
        servingSize = servingSize,
        servingUnit = servingUnit?.value,
        plannedMealId = plannedMealId,
    )
