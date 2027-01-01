package com.bissbilanz.android.outbox

import com.bissbilanz.cache.SnapshotStore
import com.bissbilanz.util.Failures
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException

/** One file per copy in the app's own storage. A copy that cannot be read or written is done without. */
class FileSnapshotStore(
    private val directory: File,
    private val io: CoroutineDispatcher = Dispatchers.IO,
) : SnapshotStore {
    private val turn = Mutex()

    override suspend fun read(name: String): String? = onDisk { file(name).takeIf { it.exists() }?.readText() }

    override suspend fun write(
        name: String,
        content: () -> String?,
    ) {
        onDisk {
            val text = content() ?: return@onDisk
            directory.mkdirs()
            val pending = File(directory, "${file(name).name}.tmp")
            pending.writeText(text)
            if (!pending.renameTo(file(name))) throw IOException("A copy could not be stored")
        }
    }

    override suspend fun remove(name: String) {
        onDisk { file(name).delete() }
    }

    override suspend fun keepNewest(
        prefix: String,
        count: Int,
    ) {
        onDisk {
            directory
                .listFiles { file -> file.name.startsWith(prefix) }
                .orEmpty()
                .sortedByDescending { it.lastModified() }
                .drop(count)
                .forEach { it.delete() }
        }
    }

    override suspend fun clear() {
        onDisk { directory.deleteRecursively() }
    }

    private suspend fun <T> onDisk(block: () -> T): T? =
        turn.withLock {
            withContext(io) {
                try {
                    block()
                } catch (e: IOException) {
                    Failures.report(e)
                    null
                }
            }
        }

    private fun file(name: String) = File(directory, name.filter { it.isLetterOrDigit() || it == '-' } + ".json")
}
