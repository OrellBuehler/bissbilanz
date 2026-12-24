package com.bissbilanz.android.recap

import com.bissbilanz.recap.StoredRecap
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import kotlin.test.assertEquals
import kotlin.test.assertNull

class FileRecapArchiveTest {
    @get:Rule
    val folder = TemporaryFolder()

    private val archive by lazy { FileRecapArchive(File(folder.root, "recaps"), Json) }
    private val stored = StoredRecap(JsonObject(mapOf("version" to JsonPrimitive(1))), listOf("days"), settled = true)

    @Test
    fun aReviewIsReadBackAsStored() {
        assertEquals(emptyList(), archive.years())
        archive.write(2026, stored.copy(settled = false))
        archive.write(2026, stored)

        assertEquals(stored, archive.read(2026))
        assertEquals(listOf(2026), archive.years())
        assertNull(archive.read(2027))
    }

    @Test
    fun clearRemovesEverything() {
        archive.write(2026, stored)
        archive.clear()

        assertNull(archive.read(2026))
        assertEquals(emptyList(), archive.years())
    }
}
