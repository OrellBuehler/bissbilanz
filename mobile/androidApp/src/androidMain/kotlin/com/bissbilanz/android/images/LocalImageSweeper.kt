package com.bissbilanz.android.images

import android.content.Context
import com.bissbilanz.api.generated.model.Food
import com.bissbilanz.api.generated.model.RecipeDetail
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.sync.SyncOperation
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.sync.isWaitingPhotoFile
import com.bissbilanz.userdata.UserDataDatabase
import com.bissbilanz.util.decodeOrNull
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

/**
 * Deletes on-device photos no food, recipe or recipe step points at any more.
 *
 * Signed in, only photos picked without the server are its business: one stays while a
 * change in the sync queue or a cached row names it, and for the grace period after that.
 *
 * An account has the server's hourly sweep for this (`src/lib/server/
 * image-cleanup.ts`): an upload no row references is an orphan once it is old
 * enough. Local mode has no server, and every photo taken for a form the user then
 * abandons — or replaces before saving — leaves its only copy behind, so the app
 * runs the same sweep itself at start-up.
 *
 * The grace period is what keeps a photo that was attached moments ago, and whose
 * row is not saved yet, from being deleted out from under the open form.
 */
class LocalImageSweeper(
    private val context: Context,
    private val db: UserDataDatabase,
    private val json: Json,
    private val appModeManager: AppModeManager,
    private val syncQueue: SyncQueue,
) {
    suspend fun sweep() {
        // Synced mode's other files are a download cache of images the server still owns:
        // nothing there is the only copy, and the server does the real cleanup.
        if (!appModeManager.isLocal) {
            sweepWaiting()
            return
        }
        val queries = db.userDataDatabaseQueries
        val referenced =
            withContext(Dispatchers.IO) {
                buildSet {
                    var afterId = ""
                    while (true) {
                        val page = queries.selectFoodsAfterId(afterId, FOOD_PAGE).executeAsList()
                        page.mapNotNullTo(this) { json.decodeOrNull<Food>(it.jsonData)?.imageUrl }
                        if (page.size < FOOD_PAGE) break
                        afterId = page.last().id
                    }
                    queries.selectAllRecipes().executeAsList().forEach { row ->
                        json.decodeOrNull<RecipeDetail>(row.jsonData)?.let { addAll(it.referencedImageUrls()) }
                    }
                }
            }
        sweepUnreferenced(context, referenced)
    }

    internal suspend fun sweepWaiting(now: Long = System.currentTimeMillis()) {
        withContext(Dispatchers.IO) {
            val old =
                LocalImageStore
                    .directory(context)
                    .listFiles { file -> isWaitingPhotoFile(file.name) && file.lastModified() <= now - GRACE_MS }
                    .orEmpty()
            if (old.isEmpty()) return@withContext
            val queued = syncQueue.all().map { json.encodeToString<SyncOperation>(it.operation) }
            for (file in old) {
                val url = LocalImageStore.fileUri(file)
                val named = queued.any { url in it } || db.userDataDatabaseQueries.countImageUses(url).executeAsOne() > 0
                if (!named) file.delete()
            }
        }
    }
}

/** Every photo a recipe keeps on the device: its cover and each step's photo. */
internal fun RecipeDetail.referencedImageUrls(): List<String> = listOfNotNull(imageUrl) + steps.orEmpty().mapNotNull { it.imageUrl }

/** The file half of [LocalImageSweeper.sweep], with the referenced URLs already gathered. */
internal suspend fun sweepUnreferenced(
    context: Context,
    referenced: Set<String>,
    now: Long = System.currentTimeMillis(),
) {
    withContext(Dispatchers.IO) {
        val keep = referenced.mapNotNull { LocalImageStore.fileFor(context, it)?.name }.toSet()
        val cutoff = now - GRACE_MS
        LocalImageStore.directory(context).walkTopDown().filter { it.isFile }.forEach { file ->
            if (file.name in keep || file.lastModified() > cutoff) return@forEach
            runCatching { file.delete() }
        }
    }
}

private const val GRACE_MS = 24 * 60 * 60 * 1000L

private const val FOOD_PAGE = 500L
