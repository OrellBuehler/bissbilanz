package com.bissbilanz.api

import com.bissbilanz.api.generated.model.TrainingExercise
import com.bissbilanz.api.generated.model.TrainingExercisesResponse
import com.bissbilanz.api.generated.model.TrainingSession
import com.bissbilanz.api.generated.model.TrainingSessionsResponse
import com.bissbilanz.training.TrainingKind
import io.ktor.client.request.*
import io.ktor.http.ContentType
import io.ktor.http.content.TextContent
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlin.time.Clock
import kotlin.uuid.ExperimentalUuidApi
import kotlin.uuid.Uuid

private const val SESSIONS_PAGE = 100

/** The documents of the training module. Each is written as a whole under the id the client chose. */
interface TrainingApi : ApiTransport {
    /** Every workout from [from] on (all without it), newest first, a running one included. */
    suspend fun getTrainingSessions(from: String? = null): List<TrainingSession> =
        pages { before ->
            val page: TrainingSessionsResponse = get("/api/training/sessions") { page(from, before) }
            page.sessions to page.nextBefore
        }

    suspend fun getTrainingExercises(): List<TrainingExercise> {
        val response: TrainingExercisesResponse = get("/api/training/exercises")
        return response.exercises
    }

    /** Every row of [kind] as the server sends it, for storing it unchanged. */
    suspend fun getTrainingRows(kind: TrainingKind): List<JsonObject> {
        if (kind == TrainingKind.SESSION) {
            return pages { before ->
                val page: JsonObject = get("/api/training/${kind.path}") { page(null, before) }
                page.rows(kind) to json.decodeFromJsonElement(TrainingSessionsResponse.serializer(), page).nextBefore
            }
        }
        val response: JsonObject = get("/api/training/${kind.path}")
        return response.rows(kind)
    }

    /** Creates the document or replaces it; [body] is its request body as JSON text. */
    @OptIn(ExperimentalUuidApi::class)
    suspend fun putTraining(
        kind: TrainingKind,
        id: String,
        body: String,
        idempotencyKey: String? = null,
        clientEditedAt: String? = null,
    ) {
        val key = idempotencyKey ?: Uuid.random().toString()
        val editedAt = clientEditedAt ?: Clock.System.now().toString()
        put<JsonObject>("/api/training/${kind.path}/$id", TextContent(body, ContentType.Application.Json), key, editedAt)
    }

    @OptIn(ExperimentalUuidApi::class)
    suspend fun deleteTraining(
        kind: TrainingKind,
        id: String,
        idempotencyKey: String? = null,
        clientEditedAt: String? = null,
    ) {
        val key = idempotencyKey ?: Uuid.random().toString()
        val editedAt = clientEditedAt ?: Clock.System.now().toString()
        delete("/api/training/${kind.path}/$id", key, editedAt)
    }
}

private fun JsonObject.rows(kind: TrainingKind): List<JsonObject> = getValue(kind.path).jsonArray.map { it.jsonObject }

private fun HttpRequestBuilder.page(
    from: String?,
    before: String?,
) {
    from?.let { parameter("from", it) }
    before?.let { parameter("before", it) }
    parameter("limit", SESSIONS_PAGE)
}

private suspend fun <T> pages(load: suspend (before: String?) -> Pair<List<T>, String?>): List<T> {
    val rows = mutableListOf<T>()
    var before: String? = null
    do {
        val (page, next) = load(before)
        rows += page
        before = next
    } while (before != null)
    return rows
}
