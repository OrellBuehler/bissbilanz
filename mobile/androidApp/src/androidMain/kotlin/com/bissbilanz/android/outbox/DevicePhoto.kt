package com.bissbilanz.android.outbox

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

/** A photo that is only on this device so far, as the JPEG that gets uploaded: in memory, or in the outbox's folder. */
class DevicePhoto private constructor(
    val id: String,
    @Volatile private var bytes: ByteArray?,
    private val file: File?,
) {
    constructor(id: String, jpeg: ByteArray) : this(id, jpeg, null)

    constructor(id: String, file: File) : this(id, null, file)

    /** Reads the file when the photo was stored by an earlier run of the app, so not for the main thread. */
    val jpeg: ByteArray get() = bytes ?: checkNotNull(file).readBytes()

    /** What an image view shows. */
    val model: Any get() = bytes ?: checkNotNull(file)

    /** Reads the file, so that the photo outlives the item it was stored with. */
    suspend fun detach() {
        if (bytes == null) bytes = withContext(Dispatchers.IO) { jpeg }
    }
}
