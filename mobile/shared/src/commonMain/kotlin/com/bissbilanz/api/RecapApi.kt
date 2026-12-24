package com.bissbilanz.api

import com.bissbilanz.api.generated.model.RecapUpdateResponse
import com.bissbilanz.api.generated.model.RecapsResponse
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

interface RecapApi : ApiTransport {
    suspend fun getRecaps(): RecapsResponse = get("/api/recaps")

    /** The review is drawn by the web page only, so it stays JSON. */
    suspend fun getRecap(year: Int): JsonObject = get("/api/recaps/$year")

    suspend fun updateRecapShare(
        year: Int,
        shareItems: List<String>,
    ): RecapUpdateResponse {
        val body = buildJsonObject { put("shareItems", buildJsonArray { shareItems.forEach { add(JsonPrimitive(it)) } }) }
        return patchRawJson("/api/recaps/$year", body.toString())
    }
}
