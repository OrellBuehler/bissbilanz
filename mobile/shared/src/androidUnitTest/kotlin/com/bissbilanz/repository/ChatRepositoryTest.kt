package com.bissbilanz.repository

import com.bissbilanz.api.ApiException
import com.bissbilanz.api.ChatApi
import com.bissbilanz.api.ChatEventPage
import com.bissbilanz.api.ChatStreamItem
import com.bissbilanz.api.generated.model.ChatCapability
import com.bissbilanz.api.generated.model.ChatConversationListItem
import com.bissbilanz.api.generated.model.ChatConversationsResponse
import com.bissbilanz.api.generated.model.ChatEvent
import com.bissbilanz.api.generated.model.ChatMessage
import com.bissbilanz.api.generated.model.ChatMessageAcceptedResponse
import com.bissbilanz.api.generated.model.ChatMessageCreate
import com.bissbilanz.api.generated.model.ChatMessageQueuedResponse
import com.bissbilanz.api.generated.model.ChatRun
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull

class ChatRepositoryTest {
    private var generation = 0
    private val api: ChatApi = mockk()
    private val prefsRepo: PreferencesRepository =
        mockk(relaxed = true) {
            every { accountGeneration } answers { generation }
        }
    private val repository = ChatRepository(api, prefsRepo)

    private fun item(id: String) =
        ChatConversationListItem(
            id = id,
            title = null,
            createdAt = "x",
            updatedAt = "x",
            lastMessageAt = "x",
            lastSeq = 0,
            activeRun = null,
        )

    @Test
    fun aListThatArrivesAfterASignOutIsDropped() =
        runTest {
            coEvery { api.listChatConversations(any(), any()) } answers {
                generation++
                ChatConversationsResponse(listOf(item("c1")), 1)
            }

            repository.refreshConversations()

            assertNull(repository.conversations.value)
        }

    @Test
    fun aListOfTheSameAccountIsKept() =
        runTest {
            coEvery { api.listChatConversations(any(), any()) } returns ChatConversationsResponse(listOf(item("c1")), 1)

            repository.refreshConversations()

            assertEquals(listOf("c1"), repository.conversations.value?.map { it.id })
        }

    @Test
    fun aPolledRunEndAppliesItsCapabilityForTheAccountItWasAskedFor() =
        runTest {
            val capability = ChatCapability(false, "user_budget_exhausted")
            val end = ChatEvent(seq = 3, type = "run_finished", createdAt = "x", capability = capability)
            coEvery { api.getChatEventsPage("c1", 2, any()) } returns
                ChatEventPage(listOf(ChatStreamItem.Event(end)), nextAfter = 3, lastSeq = 3, hasMore = false, activeRun = null)

            repository.pollRun("c1", 2)

            verify { prefsRepo.updateChatCapability(capability, 0) }
        }

    private val hello = ChatMessageCreate(id = "m1", text = "Hi")

    private fun serverQueues(queue: Boolean?) {
        every { prefsRepo.chatCapability } returns MutableStateFlow(ChatCapability(available = true, queue = queue))
    }

    @Test
    fun aServerWithTheQueueGetsEveryMessageThere() =
        runTest {
            serverQueues(true)
            val answer = ChatMessageQueuedResponse(queued = null, message = null, run = null, seq = null)
            coEvery { api.queueChatMessage("c1", hello) } returns answer

            assertEquals(answer, repository.send("c1", hello))

            coVerify(exactly = 0) { api.sendChatMessage(any(), any()) }
        }

    @Test
    fun anOlderServerKeepsItsMessagesRoute() =
        runTest {
            serverQueues(null)
            val message = mockk<ChatMessage>()
            val run = mockk<ChatRun>()
            coEvery { api.sendChatMessage("c1", hello) } returns ChatMessageAcceptedResponse(message, run, 4)

            assertEquals(ChatMessageQueuedResponse(queued = null, message = message, run = run, seq = 4), repository.send("c1", hello))

            coVerify(exactly = 0) { api.queueChatMessage(any(), any()) }
        }

    @Test
    fun aRefusedQueueAppliesTheCapabilityItCarries() =
        runTest {
            val body = """{"error":"Off","code":"chat_unavailable","capability":{"available":false}}"""
            coEvery { api.queueChatMessage("c1", hello) } throws ApiException("off", 403, responseBody = body)

            assertFailsWith<ApiException> { repository.queue("c1", hello) }

            verify { prefsRepo.updateChatCapability(ChatCapability(available = false), 0) }
        }

    @Test
    fun removingAMessageThatNoLongerWaitsCountsAsDone() =
        runTest {
            val body = """{"error":"Not found","code":"queued_message_not_found"}"""
            coEvery { api.removeQueuedChatMessage("c1", "m1") } throws ApiException("gone", 404, responseBody = body)

            repository.removeQueued("c1", "m1")

            coVerify { api.removeQueuedChatMessage("c1", "m1") }
        }

    @Test
    fun otherRefusalsToRemoveAreReported() =
        runTest {
            val body = """{"error":"Started","code":"message_started"}"""
            coEvery { api.removeQueuedChatMessage("c1", "m1") } throws ApiException("started", 409, responseBody = body)

            assertFailsWith<ApiException> { repository.removeQueued("c1", "m1") }
        }
}
