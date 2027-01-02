package com.bissbilanz.android.outbox

import kotlinx.coroutines.test.runTest
import java.io.File
import java.nio.file.Files
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class FileSnapshotStoreTest {
    private val folder = Files.createTempDirectory("snapshots").toFile()
    private val store = FileSnapshotStore(folder)

    @AfterTest
    fun tearDown() {
        folder.deleteRecursively()
    }

    @Test
    fun aCopyIsReadBackReplacedAndRemoved() =
        runTest {
            assertNull(store.read("chats"))
            store.write("chats") { "one" }
            store.write("chats") { "two" }
            store.write("chats") { null }
            assertEquals("two", store.read("chats"))

            store.remove("chats")
            assertNull(store.read("chats"))
        }

    @Test
    fun onlyTheNewestCopiesOfAKindAreKept() =
        runTest {
            store.write("chats") { "list" }
            (1..4).forEach { number ->
                store.write("chat-$number") { "$number" }
                File(folder, "chat-$number.json").setLastModified(number * 10_000L)
            }

            store.keepNewest("chat-", 2)

            assertEquals(setOf("chats.json", "chat-3.json", "chat-4.json"), folder.list()!!.toSet())
            store.clear()
            assertNull(store.read("chat-4"))
        }
}
