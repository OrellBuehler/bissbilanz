package com.bissbilanz.api

import com.bissbilanz.api.generated.model.MealPlanResponse
import com.bissbilanz.api.generated.model.PlannedMeal
import com.bissbilanz.api.generated.model.PlannedMealResponse
import com.bissbilanz.api.generated.model.PlannedMealUpdate
import com.bissbilanz.api.generated.model.PlannedMealUpsert
import com.bissbilanz.util.encodePartialUpdate
import io.ktor.client.request.*
import kotlin.time.Clock
import kotlin.uuid.ExperimentalUuidApi
import kotlin.uuid.Uuid

interface MealPlanApi : ApiTransport {
    suspend fun getMealPlan(
        from: String,
        to: String,
    ): List<PlannedMeal> {
        val response: MealPlanResponse =
            get("/api/meal-plan") {
                parameter("from", from)
                parameter("to", to)
            }
        return response.meals
    }

    @OptIn(ExperimentalUuidApi::class)
    suspend fun upsertPlannedMeal(
        meal: PlannedMealUpsert,
        idempotencyKey: String? = null,
        clientEditedAt: String? = null,
    ): PlannedMeal {
        val key = idempotencyKey ?: Uuid.random().toString()
        val editedAt = clientEditedAt ?: Clock.System.now().toString()
        val response: PlannedMealResponse = post("/api/meal-plan", meal, key, editedAt)
        return response.meal
    }

    @OptIn(ExperimentalUuidApi::class)
    suspend fun updatePlannedMeal(
        id: String,
        update: PlannedMealUpdate,
        idempotencyKey: String? = null,
        clientEditedAt: String? = null,
        clearedKeys: Collection<String> = emptyList(),
    ): PlannedMeal {
        val key = idempotencyKey ?: Uuid.random().toString()
        val editedAt = clientEditedAt ?: Clock.System.now().toString()
        val response: PlannedMealResponse =
            patchRawJson("/api/meal-plan/$id", json.encodePartialUpdate(update, clearedKeys).toString(), key, editedAt)
        return response.meal
    }

    @OptIn(ExperimentalUuidApi::class)
    suspend fun deletePlannedMeal(
        id: String,
        idempotencyKey: String? = null,
        clientEditedAt: String? = null,
    ) {
        val key = idempotencyKey ?: Uuid.random().toString()
        val editedAt = clientEditedAt ?: Clock.System.now().toString()
        delete("/api/meal-plan/$id", key, editedAt)
    }
}
