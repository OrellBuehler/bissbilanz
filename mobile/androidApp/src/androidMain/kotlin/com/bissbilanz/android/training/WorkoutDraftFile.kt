package com.bissbilanz.android.training

import android.util.AtomicFile
import com.bissbilanz.ErrorReporter
import com.bissbilanz.training.WorkoutState
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File
import java.io.IOException

@Serializable
data class WorkoutDraft(
    val state: WorkoutState,
    /** When it was last sent to the server, in epoch milliseconds. */
    val uploadedAt: Long? = null,
    /** The `rev` of that copy, null until it is stored. Another one there is a change made elsewhere. */
    val uploadedRev: Int? = null,
)

/**
 * The running workout on disk, replaced as a whole on every tap. An unreadable one is put
 * aside under another name, never deleted: it may hold an hour of sets.
 */
class WorkoutDraftFile(
    private val directory: File,
    private val json: Json,
    private val errorReporter: ErrorReporter,
) {
    private val file = AtomicFile(File(directory, FILE_NAME))

    fun read(): WorkoutDraft? {
        // Before Android 11 an interrupted write leaves the last good copy under ".bak".
        if (!file.baseFile.exists() && !File(directory, "$FILE_NAME.bak").exists()) return null
        val bytes = file.readFully()
        return try {
            json.decodeFromString<WorkoutDraft>(bytes.decodeToString())
        } catch (e: IllegalArgumentException) {
            errorReporter.captureException(e)
            File(directory, "$UNREADABLE_PREFIX${System.currentTimeMillis()}.json").writeBytes(bytes)
            file.delete()
            null
        }
    }

    @Throws(IOException::class)
    fun write(draft: WorkoutDraft) {
        directory.mkdirs()
        val stream = file.startWrite()
        try {
            stream.write(json.encodeToString(draft).encodeToByteArray())
            file.finishWrite(stream)
        } catch (e: IOException) {
            file.failWrite(stream)
            throw e
        }
    }

    fun delete() = file.delete()

    /** Unreadable copies included: they belong to whoever just signed out. */
    fun wipe() {
        directory.deleteRecursively()
    }

    private companion object {
        const val FILE_NAME = "workout.json"
        const val UNREADABLE_PREFIX = "unreadable-"
    }
}
