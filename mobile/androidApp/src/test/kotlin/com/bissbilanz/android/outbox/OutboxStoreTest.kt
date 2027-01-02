package com.bissbilanz.android.outbox

import com.bissbilanz.api.generated.model.AiTaskUpdate
import com.bissbilanz.api.generated.model.ChatMessageContext
import java.io.File
import java.nio.file.Files
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse

class OutboxStoreTest {
    private val root = Files.createTempDirectory("outbox-store").toFile()
    private val folder = File(root, "outbox")
    private val store = OutboxStore(folder)

    @AfterTest
    fun tearDown() {
        root.deleteRecursively()
    }

    @Test
    fun everyKindOfItemComesBackAsItWas() {
        val payloads =
            listOf(
                ChatMessagePayload(
                    "m1",
                    "c1",
                    "Hi",
                    ChatMessageContext(date = "2026-11-19", timezone = "Europe/Zurich"),
                    createsConversation = true,
                    photos = listOf("p1"),
                    uploaded = UploadedPhotos(listOf("/uploads/a.webp"), 5),
                ),
                ChatRenamePayload("c1", null),
                ChatDeletePayload("c1"),
                AiMealPayload("2026-11-19", null, "Lunch", "2026-11-19T12:00:00Z", listOf("p2")),
                AiReplyPayload("t1", "It was 3 eggs"),
                AiTaskChangePayload("t1", AiTaskChange.Dismiss),
                AiTaskChangePayload("t1", AiTaskChange.Delete),
                AiTaskChangePayload("t1", AiTaskChange.Accept(listOf("i1"))),
                AiTaskChangePayload(
                    "t1",
                    AiTaskChange.Edit(AiTaskUpdate(description = "3 eggs"), listOf("mealType"), listOf("/uploads/b.webp")),
                ),
            )
        val items =
            payloads.mapIndexed { index, payload ->
                OutboxItem("i$index", "lane", createdAt = index.toLong(), payload = payload, attempts = index, nextAttemptAt = 9)
            }
        items.reversed().forEach(store::write)

        assertEquals(items, store.readAll())
    }

    @Test
    fun anItemFromANewerAppIsReadWithoutWhatThisOneDoesNotKnow() {
        folder.mkdirs()
        File(folder, "a.json").writeText(
            """{"id":"a","lane":"l","createdAt":1,"later":true,"payload":{"type":"ai_reply","taskId":"t1","text":"Hi","tone":"kind"}}""",
        )
        File(folder, "b.json").writeText("""{"id":"b","lane":"l","createdAt":1,"payload":{"type":"from_the_future"}}""")

        assertEquals(listOf(OutboxItem("a", "l", 1, AiReplyPayload("t1", "Hi"))), store.readAll())
    }

    @Test
    fun mealsQueuedByAnEarlierVersionAreTakenOverOnceWithTheirKeyAndPhotos() {
        val old = File(root, "ai_task_uploads").apply { mkdirs() }
        val photo = File(old, "x-0.jpg").apply { writeBytes(byteArrayOf(1, 2)) }
        File(old, "queue.json").writeText(
            """
            [{"id":"x","date":"2026-11-18","description":"Soup","mealType":"Dinner","photoPaths":["${photo.path}","${old.path}/gone.jpg"],
              "idempotencyKey":"k1","status":"FAILED","queuedAtEpochMs":7},
             {"id":"y","date":"2026-11-19","eatenAt":"2026-11-19T07:00:00Z","idempotencyKey":"k2","queuedAtEpochMs":8}]
            """.trimIndent(),
        )
        val adopting = OutboxStore(folder, adopt = { adoptLegacyMeals(old, "ai-tasks") })

        val items = adopting.readAll()

        assertEquals(
            listOf(
                OutboxItem("k1", "ai-tasks", 7, AiMealPayload("2026-11-18", "Soup", "Dinner", null, listOf("x-0"))),
                OutboxItem("k2", "ai-tasks", 8, AiMealPayload("2026-11-19", null, null, "2026-11-19T07:00:00Z")),
            ),
            items,
        )
        assertContentEquals(byteArrayOf(1, 2), adopting.photo("x-0").readBytes())
        assertFalse(old.exists())
        assertEquals(items, adopting.readAll())
    }

    @Test
    fun anUnreadableOldQueueIsLeftBehindWithoutStoppingTheNewOne() {
        val old = File(root, "ai_task_uploads").apply { mkdirs() }
        File(old, "queue.json").writeText("not json")
        store.write(OutboxItem("a", "l", 1, AiReplyPayload("t1", "Hi")))

        val items = OutboxStore(folder, adopt = { adoptLegacyMeals(old, "ai-tasks") }).readAll()

        assertEquals(listOf("a"), items.map { it.id })
        assertFalse(old.exists())
    }
}
