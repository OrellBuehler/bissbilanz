package com.bissbilanz.android.images

import android.content.Context
import com.bissbilanz.android.outbox.isOutage
import com.bissbilanz.android.util.ImageFormat
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.sync.ConnectivityProvider
import com.bissbilanz.sync.waitingPhotoFileName
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.uuid.ExperimentalUuidApi
import kotlin.uuid.Uuid

/**
 * Puts a freshly cropped photo somewhere a food can point at, and returns the
 * URL to store on the row.
 *
 * In Local mode there is no server, so the image is written into
 * [LocalImageStore] and referenced by a `file://` URL — the same shape the
 * account downgrade produces, which is what lets `LocalDataMigrator` re-upload
 * it if the user later signs in.
 *
 * Without the server a signed-in user's photo is kept the same way, under a name of its
 * own ([waitingPhotoFileName]); the sync queue uploads it with the change that names it.
 */
class FoodImageUploader(
    private val context: Context,
    private val api: BissbilanzApi,
    private val appModeManager: AppModeManager,
    private val connectivity: ConnectivityProvider,
) {
    @OptIn(ExperimentalUuidApi::class)
    suspend fun store(
        bytes: ByteArray,
        purpose: String? = null,
        format: ImageFormat = ImageFormat.Jpeg,
    ): String {
        if (appModeManager.isLocal) return keep("local-${Uuid.random()}.${format.extension}", bytes)
        val imageUrl =
            upload(bytes, purpose, format)
                ?: return keep(waitingPhotoFileName(format.extension), bytes)
        // Seed the cache with the bytes we already hold, so the new image renders
        // immediately instead of after a round trip — and offline right away.
        LocalImageStore.cacheKey(imageUrl)?.let { LocalImageStore.write(context, it, bytes) }
        return imageUrl
    }

    /** The hosted URL, or null when the server cannot be reached. */
    private suspend fun upload(
        bytes: ByteArray,
        purpose: String?,
        format: ImageFormat,
    ): String? {
        if (!connectivity.isOnline.value) return null
        return try {
            withTimeoutOrNull(PATIENCE_MS) {
                api.uploadImage("food.${format.extension}", bytes, contentType = format.mimeType, purpose = purpose)
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (!e.isOutage()) throw e
            null
        }
    }

    private fun keep(
        fileName: String,
        bytes: ByteArray,
    ): String = LocalImageStore.fileUri(LocalImageStore.write(context, fileName, bytes))

    private companion object {
        /** How long the form waits for the server before the photo is kept for later. */
        const val PATIENCE_MS = 15_000L
    }
}
