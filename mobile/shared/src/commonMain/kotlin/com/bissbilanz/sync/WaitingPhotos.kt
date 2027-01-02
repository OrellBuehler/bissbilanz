package com.bissbilanz.sync

import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.ApiException
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.HTTP_STATUS_UPDATE_REQUIRED
import com.bissbilanz.api.generated.model.FoodCreate
import com.bissbilanz.api.generated.model.FoodUpdate
import com.bissbilanz.api.generated.model.RecipeCreate
import com.bissbilanz.api.generated.model.RecipeStepInput
import com.bissbilanz.api.generated.model.RecipeUpdate
import com.bissbilanz.foodpackage.PackageImageStore
import com.bissbilanz.foodpackage.imageContentType
import com.bissbilanz.userdata.UserDataDatabase
import com.bissbilanz.util.decodeOrNull
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlin.time.Clock
import kotlin.uuid.ExperimentalUuidApi
import kotlin.uuid.Uuid

private const val LOCAL_SCHEME = "file://"
private const val WAITING_PREFIX = "waiting-"
private const val STEP_PURPOSE = "recipe_step"

/** The file a photo waits under while the server cannot be reached. */
@OptIn(ExperimentalUuidApi::class)
fun waitingPhotoFileName(extension: String): String = "$WAITING_PREFIX${Uuid.random()}.$extension"

fun isWaitingPhotoFile(fileName: String): Boolean = fileName.startsWith(WAITING_PREFIX)

/**
 * Photos of foods, recipes and steps picked while the server could not be reached. Rows and
 * queued operations name them by their `file://` URL; the drain uploads one right before the
 * operation that names it and sends the operation with the hosted URL.
 */
internal class WaitingPhotos(
    private val api: BissbilanzApi,
    private val db: UserDataDatabase,
    private val json: Json,
    private val errorReporter: ErrorReporter,
) {
    /** [operation] is null when nothing is left to send: its only content was a photo that is gone or refused. */
    data class Prepared(
        val operation: SyncOperation?,
        val hosted: Map<String, String> = emptyMap(),
        val refused: Boolean = false,
    )

    private data class Upload(
        val url: String,
        /** When it was uploaded, or null once a row on the server uses it. */
        val unusedSince: Long?,
    )

    private val uploads = mutableMapOf<String, Upload>()

    suspend fun prepare(
        operation: SyncOperation,
        store: PackageImageStore?,
    ): Prepared {
        val photos = photos(operation)
        if (photos.isEmpty()) return Prepared(operation)
        val hosted = mutableMapOf<String, String>()
        var refused = false
        for ((local, purpose) in photos) {
            try {
                upload(local, purpose, store)?.let { hosted[local] = it }
            } catch (e: ApiException) {
                if (!e.refusesPhoto()) throw e
                errorReporter.captureException(e)
                refused = true
            }
        }
        return Prepared(withUrls(operation, hosted), hosted, refused)
    }

    private suspend fun upload(
        local: String,
        purpose: String?,
        store: PackageImageStore?,
    ): String? {
        uploads[local]
            ?.takeIf { it.unusedSince == null || now() - it.unusedSince < REUSE_MS }
            ?.let { return it.url }
        val bytes = store?.read(local) ?: return null
        val url =
            api.uploadImage(
                fileName = local.substringAfterLast('/'),
                fileBytes = bytes,
                contentType = imageContentType(bytes),
                purpose = purpose,
            )
        uploads[local] = Upload(url, unusedSince = now())
        return url
    }

    /** The operation is through: local rows get the hosted URLs, and the files become their cached copies. */
    suspend fun settle(
        prepared: Prepared,
        store: PackageImageStore?,
    ) {
        for ((local, url) in prepared.hosted) {
            uploads[local] = Upload(url, unusedSince = null)
            db.transaction {
                db.userDataDatabaseQueries.swapFoodImage(local, url)
                db.userDataDatabaseQueries.swapRecipeImage(local, url)
                db.userDataDatabaseQueries.swapEntryImage(local, url)
            }
            store?.adoptUploaded(local, url)
        }
    }

    /** The `file://` photos an operation names, each with what the server is told it is for. */
    private fun photos(operation: SyncOperation): Map<String, String?> =
        when (operation) {
            is SyncOperation.SetFoodImage -> photos(operation.imageUrl)
            is SyncOperation.SetRecipeImage -> photos(operation.imageUrl)
            is SyncOperation.CreateFood -> photos(decode<FoodCreate>(operation.body)?.imageUrl)
            is SyncOperation.UpdateFood -> photos(decode<FoodCreate>(operation.body)?.imageUrl)
            is SyncOperation.PatchFood -> photos(decode<FoodUpdate>(operation.body)?.imageUrl)
            is SyncOperation.CreateRecipe -> decode<RecipeCreate>(operation.body).let { photos(it?.imageUrl, it?.steps) }
            is SyncOperation.UpdateRecipe -> decode<RecipeUpdate>(operation.body).let { photos(it?.imageUrl, it?.steps) }
            else -> emptyMap()
        }

    private fun photos(
        cover: String?,
        steps: List<RecipeStepInput>? = null,
    ): Map<String, String?> =
        buildMap {
            cover?.let { put(it, null) }
            steps?.forEach { step -> step.imageUrl?.let { put(it, STEP_PURPOSE) } }
        }.filterKeys { it.startsWith(LOCAL_SCHEME) }

    private fun withUrls(
        operation: SyncOperation,
        hosted: Map<String, String>,
    ): SyncOperation? {
        fun swap(url: String?): String? = if (url?.startsWith(LOCAL_SCHEME) == true) hosted[url] else url

        fun List<RecipeStepInput>.swapped() = map { it.copy(imageUrl = swap(it.imageUrl)) }
        return when (operation) {
            is SyncOperation.SetFoodImage -> swap(operation.imageUrl)?.let { operation.copy(imageUrl = it) }
            is SyncOperation.SetRecipeImage -> swap(operation.imageUrl)?.let { operation.copy(imageUrl = it) }
            is SyncOperation.CreateFood ->
                operation.copy(body = edit<FoodCreate>(operation.body) { it.copy(imageUrl = swap(it.imageUrl)) })
            is SyncOperation.UpdateFood ->
                operation.copy(body = edit<FoodCreate>(operation.body) { it.copy(imageUrl = swap(it.imageUrl)) })
            is SyncOperation.PatchFood ->
                operation.copy(body = edit<FoodUpdate>(operation.body) { it.copy(imageUrl = swap(it.imageUrl)) })
            is SyncOperation.CreateRecipe ->
                operation.copy(
                    body =
                        edit<RecipeCreate>(operation.body) {
                            it.copy(imageUrl = swap(it.imageUrl), steps = it.steps?.swapped())
                        },
                )
            is SyncOperation.UpdateRecipe ->
                operation.copy(
                    body =
                        edit<RecipeUpdate>(operation.body) {
                            it.copy(imageUrl = swap(it.imageUrl), steps = it.steps?.swapped())
                        },
                )
            else -> operation
        }
    }

    private inline fun <reified T> decode(body: String): T? = json.decodeOrNull<T>(body)

    private inline fun <reified T> edit(
        body: String,
        change: (T) -> T,
    ): String = decode<T>(body)?.let { json.encodeToString(change(it)) } ?: body

    private fun ApiException.refusesPhoto() = statusCode in 400..499 && statusCode !in WAITING_STATUSES

    private fun now() = Clock.System.now().toEpochMilliseconds()

    private companion object {
        /** An upload nothing refers to is deleted on the server after a day. */
        const val REUSE_MS = 60 * 60_000L

        /** The photo can still go through: later, after signing in again or after an app update. */
        val WAITING_STATUSES = setOf(401, 408, 425, HTTP_STATUS_UPDATE_REQUIRED, 429)
    }
}
