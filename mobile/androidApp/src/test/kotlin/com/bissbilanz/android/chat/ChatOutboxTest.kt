package com.bissbilanz.android.chat

import com.bissbilanz.android.outbox.DevicePhoto
import com.bissbilanz.android.outbox.OutboxAlerts
import com.bissbilanz.android.outbox.OutboxPhase
import com.bissbilanz.android.outbox.OutboxResult
import com.bissbilanz.android.outbox.TestOutbox
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.accepted
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.listItem
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.waiting
import com.bissbilanz.api.ApiException
import com.bissbilanz.api.generated.model.ChatConversationListItem
import com.bissbilanz.api.generated.model.ChatMessageContext
import com.bissbilanz.api.generated.model.ChatMessageCreate
import com.bissbilanz.chat.ChatSendProblem
import com.bissbilanz.repository.AiTaskRepository
import com.bissbilanz.repository.ChatRepository
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

@OptIn(ExperimentalCoroutinesApi::class)
class ChatOutboxTest {
    private val dispatcher = UnconfinedTestDispatcher()
    private val kit = TestOutbox(dispatcher)
    private val list = MutableStateFlow<List<ChatConversationListItem>?>(listOf(listItem("c1")))
    private val chatRepo: ChatRepository = mockk(relaxed = true) { every { conversations } returns list }
    private val aiTaskRepo: AiTaskRepository = mockk(relaxed = true)
    private val watcher: ChatRunWatcher = mockk(relaxed = true)
    private val alerts: OutboxAlerts = mockk(relaxed = true)
    private val outbox = ChatOutbox(kit.outbox, chatRepo, aiTaskRepo, watcher, alerts, kit.errorReporter, kit.scope, kit::now)
    private val sent = mutableListOf<ChatMessageCreate>()

    init {
        coEvery { aiTaskRepo.uploadPhotos(any()) } returns listOf("/uploads/p1.webp")
        answer { conversation, message -> accepted(conversation, message) }
        kit.outbox.start()
    }

    @AfterTest
    fun tearDown() = kit.close()

    private fun answer(respond: (String, ChatMessageCreate) -> com.bissbilanz.api.generated.model.ChatMessageQueuedResponse) {
        coEvery { chatRepo.send(any(), any()) } answers {
            val message = secondArg<ChatMessageCreate>()
            sent += message
            respond(firstArg(), message)
        }
    }

    private fun refused(
        status: Int,
        code: String,
    ) = ApiException(code, status, responseBody = """{"error":"x","code":"$code"}""")

    private fun message(
        id: String,
        conversationId: String = "c1",
        photos: List<DevicePhoto> = emptyList(),
        isNew: Boolean = false,
    ) = OutgoingChatMessage(id, conversationId, "Text of $id", photos, ChatMessageContext(date = "2026-11-19"), isNew)

    @Test
    fun anAcceptedMessageIsWatchedAndKeptUntilTheScreenTookItOver() =
        kit.test {
            answer { conversation, message -> waiting(conversation, message) }
            outbox.send(message("m1"))

            verify { watcher.watch("c1", any(), setOf("m1")) }
            assertEquals(listOf("m1"), outbox.current().filter { it.accepted != null }.map { it.id })
            assertEquals(emptyList(), kit.outbox.items.value)

            outbox.remove(listOf("m1"))
            assertEquals(emptyList(), outbox.current())
        }

    @Test
    fun aMessageThatWaitedSaysWhenItWasWritten() =
        kit.test {
            kit.online.value = false
            outbox.send(message("m1"))
            advanceTimeBy(2 * 3_600_000L)
            kit.online.value = true
            outbox.send(message("m2"))

            assertEquals(listOf("2026-11-19T12:00:00Z", null), sent.map { it.context?.writtenAt })
            assertEquals("2026-11-19", sent.first().context?.date)
        }

    @Test
    fun photosAreUploadedOnceWithinTheHourAndAgainAfterIt() =
        kit.test {
            answer { _, _ -> throw ApiException("down", 503) }
            outbox.send(message("m1", photos = listOf(DevicePhoto("p1", byteArrayOf(1)))))
            advanceTimeBy(30 * 60_000L)
            coVerify(exactly = 1) { aiTaskRepo.uploadPhotos(any()) }

            advanceTimeBy(40 * 60_000L)
            coVerify(exactly = 2) { aiTaskRepo.uploadPhotos(any()) }
            assertTrue(sent.all { it.imageFilenames == listOf("/uploads/p1.webp") })
        }

    @Test
    fun aChatDeletedElsewhereIsCreatedAgainForAMessageThatWaitedButNotForOneJustWritten() =
        kit.test {
            answer { _, _ -> throw refused(404, "not_found") }
            outbox.send(message("m1"))
            assertEquals(ChatSendProblem.CONVERSATION_GONE, outbox.find("m1")?.problem)
            coVerify(exactly = 0) { chatRepo.createConversation(any()) }
            outbox.remove(listOf("m1"))

            kit.online.value = false
            outbox.send(message("m2"))
            advanceTimeBy(120_000)
            var tries = 0
            answer { conversation, message -> if (tries++ == 0) throw refused(404, "not_found") else accepted(conversation, message) }
            kit.online.value = true

            coVerify(exactly = 1) { chatRepo.createConversation("c1") }
            assertEquals(listOf("m2"), outbox.current().filter { it.accepted != null }.map { it.id })
        }

    @Test
    fun anIdTheServerHasForSomethingElseIsReplacedEvenAcrossAnOutage() =
        kit.test {
            var tries = 0
            answer { conversation, message ->
                when (tries++) {
                    0 -> throw refused(409, "message_id_conflict")
                    1 -> throw ApiException("down", 503)
                    else -> accepted(conversation, message)
                }
            }
            outbox.send(message("m1"))
            advanceTimeBy(5_001)

            assertEquals(3, sent.size)
            assertNotEquals("m1", sent[1].id)
            assertEquals(sent[1].id, sent[2].id)
            assertEquals(sent[2].id, outbox.current().single().id)
        }

    @Test
    fun aRefusedMessageHoldsTheOnesWrittenAfterItAndIsToldOnlyAwayFromItsChat() =
        kit.test {
            outbox.onScreen = "c1"
            answer { _, _ -> throw refused(403, "budget_exhausted") }
            outbox.send(message("m1"))
            outbox.send(message("m2"))

            assertEquals(1, sent.size)
            assertEquals(listOf(OutboxPhase.REFUSED, OutboxPhase.WAITING), outbox.current().map { it.phase })
            verify(exactly = 0) { alerts.chatMessageRefused(any()) }

            outbox.onScreen = null
            outbox.send(message("m3", conversationId = "c2"))
            verify(exactly = 1) { alerts.chatMessageRefused("Text of m3") }

            answer { conversation, message -> accepted(conversation, message) }
            outbox.retry("m1")
            assertEquals(listOf("m1", "m2"), sent.takeLast(2).map { it.id })
        }

    @Test
    fun aBusyChatMakesTheMessageWait() =
        kit.test {
            val codes = listOf(409 to "run_active", 409 to "queue_full", 429 to "rate_limited")
            codes.forEachIndexed { index, (status, code) ->
                answer { _, _ -> throw refused(status, code) }
                outbox.send(message("m$index", conversationId = "busy$index"))
                assertEquals(OutboxPhase.WAITING, outbox.find("m$index")?.phase, code)
            }
        }

    @Test
    fun aChatTheServerNeverSawIsDeletedWithoutAskingIt() =
        kit.test {
            kit.online.value = false
            outbox.send(message("m1", conversationId = "new", isNew = true))
            assertEquals(listOf("new", "c1"), outbox.conversations.value?.map { it.id })

            assertEquals(OutboxResult.SENT, outbox.delete("new"))

            assertEquals(listOf("c1"), outbox.conversations.value?.map { it.id })
            kit.online.value = true
            coVerify(exactly = 0) { chatRepo.delete(any()) }
            assertEquals(emptyList(), sent)
        }

    @Test
    fun aDeletedChatTakesItsWaitingMessagesAlong() =
        kit.test {
            kit.online.value = false
            outbox.send(message("m1"))

            assertEquals(OutboxResult.WAITING, outbox.delete("c1"))
            assertEquals(emptyList(), outbox.current())
            assertEquals(emptyList(), outbox.conversations.value)
            kit.online.value = true

            coVerify(exactly = 1) { chatRepo.delete("c1") }
            assertEquals(emptyList(), sent)
        }

    @Test
    fun aTitleTheServerRefusesLaterIsDroppedAndTheListReadAgain() =
        kit.test {
            kit.online.value = false
            assertEquals(OutboxResult.WAITING, outbox.rename("c1", "Lunches"))
            assertEquals(
                "Lunches",
                outbox.conversations.value
                    ?.single()
                    ?.title,
            )
            coEvery { chatRepo.rename(any(), any()) } throws ApiException("gone", 404)

            kit.online.value = true

            assertEquals(emptyList(), kit.outbox.items.value)
            coVerify(exactly = 1) { chatRepo.refreshConversations() }
            assertNull(outbox.find("m1"))
        }
}
