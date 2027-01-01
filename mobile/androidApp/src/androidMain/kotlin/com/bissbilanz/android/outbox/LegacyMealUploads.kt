package com.bissbilanz.android.outbox

import com.bissbilanz.util.Failures
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File

/** A meal as versions of the app before the outbox kept it. */
@Serializable
private data class LegacyMealUpload(
    val id: String,
    val date: String,
    val description: String? = null,
    val mealType: String? = null,
    val eatenAt: String? = null,
    val photoPaths: List<String> = emptyList(),
    val idempotencyKey: String,
    val queuedAtEpochMs: Long,
)

private val legacyJson = Json { ignoreUnknownKeys = true }

/**
 * Takes over the meals an earlier version of the app queued in [folder], the failed ones too:
 * they are sent again with the key they had, so none is created twice.
 */
fun OutboxStore.adoptLegacyMeals(
    folder: File,
    lane: String,
) {
    val index = File(folder, "queue.json")
    if (!index.exists()) return
    val meals =
        try {
            legacyJson.decodeFromString<List<LegacyMealUpload>>(index.readText())
        } catch (e: IllegalArgumentException) {
            Failures.report(IllegalStateException("AI task upload queue index unreadable: ${e::class.simpleName}"))
            emptyList()
        }
    meals.forEach { meal ->
        val photos = meal.photoPaths.map(::File).filter { it.exists() }
        val ids = photos.indices.map { "${meal.id}-$it" }
        photos.zip(ids) { file, id -> writePhoto(id, file.readBytes()) }
        write(
            OutboxItem(
                id = meal.idempotencyKey,
                lane = lane,
                createdAt = meal.queuedAtEpochMs,
                payload = AiMealPayload(meal.date, meal.description, meal.mealType, meal.eatenAt, ids),
            ),
        )
    }
    folder.deleteRecursively()
}
