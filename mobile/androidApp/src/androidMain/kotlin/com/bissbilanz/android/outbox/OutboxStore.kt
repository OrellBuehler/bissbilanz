package com.bissbilanz.android.outbox

import com.bissbilanz.util.Failures
import kotlinx.serialization.json.Json
import java.io.File

/**
 * The outbox on disk: one JSON file per item and one JPEG per photo, in `filesDir` and never in
 * `cacheDir`, which Android may empty. Blocking, so not for the main thread.
 */
class OutboxStore(
    private val root: File,
    private val json: Json = Json { ignoreUnknownKeys = true },
    /** Takes over what earlier versions of the app kept elsewhere. */
    private val adopt: OutboxStore.() -> Unit = {},
) {
    fun readAll(): List<OutboxItem> {
        adopt()
        return root
            .listFiles { file -> file.extension == ITEM }
            .orEmpty()
            .mapNotNull(::read)
            .sortedBy { it.createdAt }
    }

    private fun read(file: File): OutboxItem? =
        try {
            json.decodeFromString<OutboxItem>(file.readText())
        } catch (e: Exception) {
            Failures.report(IllegalStateException("Outbox item unreadable: ${e::class.simpleName}"))
            null
        }

    /** Writes to a second file first, so a crash never leaves half an item behind. */
    fun write(item: OutboxItem) {
        root.mkdirs()
        replace(File(root, "${item.id}.$ITEM"), json.encodeToString(item).encodeToByteArray())
    }

    fun photo(id: String): File = File(root, "$id.jpg")

    fun writePhoto(
        id: String,
        jpeg: ByteArray,
    ) {
        root.mkdirs()
        replace(photo(id), jpeg)
    }

    fun delete(
        id: String,
        photos: List<String>,
    ) {
        File(root, "$id.$ITEM").delete()
        photos.forEach { photo(it).delete() }
    }

    fun clear() {
        root.deleteRecursively()
    }

    private fun replace(
        target: File,
        bytes: ByteArray,
    ) {
        val fresh = File(root, "${target.name}.tmp")
        fresh.writeBytes(bytes)
        check(fresh.renameTo(target)) { "Could not store ${target.extension} in the outbox" }
    }

    private companion object {
        const val ITEM = "json"
    }
}
