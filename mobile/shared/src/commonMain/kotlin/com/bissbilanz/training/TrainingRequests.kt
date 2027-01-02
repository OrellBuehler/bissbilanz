package com.bissbilanz.training

import com.bissbilanz.api.generated.model.TrainingExercise
import com.bissbilanz.api.generated.model.TrainingExerciseDoc
import com.bissbilanz.api.generated.model.TrainingSession
import com.bissbilanz.api.generated.model.TrainingSessionDoc
import kotlinx.serialization.EncodeDefault
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject

@OptIn(ExperimentalSerializationApi::class)
@Serializable
private data class SessionBody(
    val date: String,
    val startedAt: String,
    @EncodeDefault val endedAt: String? = null,
    @EncodeDefault val netKcal: Int? = null,
    val doc: TrainingSessionDoc,
)

@Serializable
private data class ExerciseBody(
    val name: String,
    val archived: Boolean,
    val doc: TrainingExerciseDoc,
)

/** The body of `PUT /api/training/sessions/{id}`: the row without what the server adds. */
fun Json.requestBody(session: TrainingSession): String =
    encodeToString(SessionBody(session.date, session.startedAt, session.endedAt, session.netKcal, session.doc))

/** The body of `PUT /api/training/exercises/{id}`. */
fun Json.requestBody(exercise: TrainingExercise): String = encodeToString(ExerciseBody(exercise.name, exercise.archived, exercise.doc))

private val SERVER_FIELDS = setOf("id", "createdAt", "updatedAt")

/** The request body of a stored row of any kind, [row] being the row as the server answered it. */
fun trainingRequestBody(row: JsonObject): String = JsonObject(row - SERVER_FIELDS).toString()
