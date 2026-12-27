package com.bissbilanz.android.navigation

import android.content.Intent
import android.net.Uri
import androidx.core.content.IntentCompat
import com.bissbilanz.android.ui.viewmodels.ChatViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * What another app handed to Bissbilanz through the share sheet or an open-with: images for the
 * assistant chat, a food package for the import, or nothing the app takes.
 */
sealed interface IncomingShare {
    data object None : IncomingShare

    data class FoodPackage(
        val uri: Uri,
    ) : IncomingShare

    data class Images(
        val uris: List<Uri>,
    ) : IncomingShare
}

private fun String?.isImageType(): Boolean = this?.startsWith("image/", ignoreCase = true) == true

/**
 * Decides by the type the sender declares: an image type is never a food package, and anything
 * else shared as one file is, until its content says otherwise. Several files of another type
 * are not taken.
 */
fun classifyShare(
    action: String?,
    mimeType: String?,
    streams: List<Uri>,
    data: Uri? = null,
): IncomingShare =
    when (action) {
        Intent.ACTION_SEND_MULTIPLE -> if (mimeType.isImageType()) IncomingShare.Images(streams) else IncomingShare.None
        Intent.ACTION_SEND ->
            when {
                mimeType.isImageType() -> IncomingShare.Images(streams)
                streams.isNotEmpty() -> IncomingShare.FoodPackage(streams.first())
                else -> IncomingShare.None
            }
        Intent.ACTION_VIEW ->
            data
                ?.takeIf { !mimeType.isImageType() && (it.scheme == "content" || it.scheme == "file") }
                ?.let { IncomingShare.FoodPackage(it) }
                ?: IncomingShare.None
        else -> IncomingShare.None
    }

/** The files of a share: the stream extras, or the clip data when the sender only filled that. */
fun Intent.sharedStreams(): List<Uri> {
    val extras =
        when (action) {
            Intent.ACTION_SEND_MULTIPLE ->
                IntentCompat.getParcelableArrayListExtra(this, Intent.EXTRA_STREAM, Uri::class.java).orEmpty()
            Intent.ACTION_SEND -> listOfNotNull(IntentCompat.getParcelableExtra(this, Intent.EXTRA_STREAM, Uri::class.java))
            else -> emptyList()
        }
    if (extras.isNotEmpty()) return extras.distinct()
    val clip = clipData ?: return emptyList()
    return (0 until clip.itemCount).mapNotNull { clip.getItemAt(it).uri }.distinct()
}

fun Intent.incomingShare(): IncomingShare = classifyShare(action, type, sharedStreams(), data)

/** A text another screen wants to start a new chat with; the chat takes it once. */
object PendingChatDraft {
    private val _text = MutableStateFlow<String?>(null)
    val text: StateFlow<String?> = _text.asStateFlow()

    fun request(text: String) {
        _text.value = text
    }

    fun consume(text: String) {
        _text.compareAndSet(text, null)
    }
}

/**
 * Images shared to the assistant chat, decoded and waiting for the chat screen to claim them as
 * the attachments of a new conversation.
 *
 * Like [PendingNavigation], the request outlives the trip through the UI: the intent is read
 * before anything is composed, and the chat only exists once the app is past sign-in.
 */

object PendingChatShare {
    data class Request(
        val photos: List<ByteArray>,
        val unreadable: Int = 0,
        val leftOut: Boolean = false,
    )

    private val _request = MutableStateFlow<Request?>(null)
    val request: StateFlow<Request?> = _request.asStateFlow()

    fun request(request: Request) {
        _request.value = request
    }

    /** Clears the request, unless a newer one already replaced it. */
    fun consume(request: Request) {
        _request.compareAndSet(request, null)
    }

    /**
     * Reads the first [limit] images that can be read through [read] (blocking: call off the main
     * thread). A file that cannot be read is reported and counted, not fatal for the others.
     */
    fun readPhotos(
        uris: List<Uri>,
        read: (Uri) -> ByteArray,
        report: (Exception) -> Unit,
        limit: Int = ChatViewModel.MAX_PHOTOS_PER_MESSAGE,
    ): Request {
        val photos = mutableListOf<ByteArray>()
        var unreadable = 0
        var next = 0
        while (next < uris.size && photos.size < limit) {
            try {
                photos += read(uris[next])
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                report(e)
                unreadable++
            }
            next++
        }
        return Request(photos, unreadable, leftOut = next < uris.size)
    }
}
