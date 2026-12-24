package com.bissbilanz.android.recap

import com.bissbilanz.recap.RecapArchive
import com.bissbilanz.recap.StoredRecap
import com.bissbilanz.util.decodeOrNull
import kotlinx.serialization.json.Json
import java.io.File

/** One JSON file per year in the app's own storage, which Android's backup keeps. */
class FileRecapArchive(
    private val directory: File,
    private val json: Json,
) : RecapArchive {
    override fun years(): List<Int> = directory.listFiles().orEmpty().mapNotNull { it.name.removeSuffix(".json").toIntOrNull() }

    override fun read(year: Int): StoredRecap? = file(year).takeIf(File::exists)?.readText()?.let { json.decodeOrNull<StoredRecap>(it) }

    override fun write(
        year: Int,
        recap: StoredRecap,
    ) {
        directory.mkdirs()
        val pending = File(directory, "$year.tmp")
        pending.writeText(json.encodeToString(recap))
        check(pending.renameTo(file(year))) { "The review could not be stored" }
    }

    override fun clear() {
        directory.deleteRecursively()
    }

    private fun file(year: Int) = File(directory, "$year.json")
}
