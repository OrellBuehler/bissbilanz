package com.bissbilanz.repository

import com.bissbilanz.api.generated.model.PlannedMeal
import com.bissbilanz.userdata.UserDataDatabaseQueries
import com.bissbilanz.util.decodeOrNull
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

/** Moves the cached planned meals of a food or recipe whose id changed along with it. */
internal fun UserDataDatabaseQueries.remapPlannedMealSources(
    oldId: String,
    newId: String,
    json: Json,
) {
    for (row in selectAllPlannedMeals().executeAsList()) {
        val meal = json.decodeOrNull<PlannedMeal>(row.jsonData) ?: continue
        if (meal.foodId != oldId && meal.recipeId != oldId) continue
        val updated =
            meal.copy(
                foodId = if (meal.foodId == oldId) newId else meal.foodId,
                recipeId = if (meal.recipeId == oldId) newId else meal.recipeId,
            )
        insertPlannedMeal(row.id, row.date, json.encodeToString(updated))
    }
}
