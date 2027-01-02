package com.bissbilanz.repository

import com.bissbilanz.api.ApiException
import com.bissbilanz.api.ChatApi
import com.bissbilanz.api.ChatEventPage
import com.bissbilanz.api.ChatStreamItem
import com.bissbilanz.api.chatError
import com.bissbilanz.api.generated.model.ChatActionDecisionResponse
import com.bissbilanz.api.generated.model.ChatConversation
import com.bissbilanz.api.generated.model.ChatConversationDetailResponse
import com.bissbilanz.api.generated.model.ChatConversationListItem
import com.bissbilanz.api.generated.model.ChatMessage
import com.bissbilanz.api.generated.model.ChatMessageCreate
import com.bissbilanz.api.generated.model.ChatMessageQueuedResponse
import com.bissbilanz.api.generated.model.ChatQueuedMessage
import com.bissbilanz.api.generated.model.ChatRun
import com.bissbilanz.cache.NoSnapshots
import com.bissbilanz.cache.SnapshotStore
import com.bissbilanz.chat.ChatEventFollower
import com.bissbilanz.chat.ChatEventSource
import com.bissbilanz.chat.ChatEventType
import com.bissbilanz.chat.ChatFeedItem
import com.bissbilanz.chat.ChatPartType
import com.bissbilanz.chat.ChatRole
import com.bissbilanz.chat.ChatStatus
import com.bissbilanz.chat.ChatThread
import com.bissbilanz.util.decodeOrNull
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.flow.update
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * The assistant chat. It lives on the server (`docs/ai-chat.md` §4); [snapshots] keeps the list
 * and the chats read last for showing them without it. Every capability a chat response carries
 * is handed to [PreferencesRepository.chatCapability].
 */
class ChatRepository(
    private val api: ChatApi,
    private val prefsRepo: PreferencesRepository,
    private val snapshots: SnapshotStore = NoSnapshots,
) : ChatEventSource {
    private val follower = ChatEventFollower(this)

    private val _conversations = MutableStateFlow<List<ChatConversationListItem>?>(null)

    /** Most recently active first; null until the first load. */
    val conversations: StateFlow<List<ChatConversationListItem>?> = _conversations.asStateFlow()

    /**
     * Changes with every sign-out and account switch: an answer that lands after one belongs
     * to the previous account and must not be written anywhere.
     */
    val accountGeneration: Int get() = prefsRepo.accountGeneration

    suspend fun refreshConversations() {
        val generation = accountGeneration
        val conversations = api.listChatConversations(limit = LIST_LIMIT).conversations
        if (generation != accountGeneration) return
        _conversations.value = conversations
        keepList()
    }

    /** Shows the list of the last time until the server answers, or while it cannot be reached. */
    suspend fun showSavedConversations() {
        if (_conversations.value != null) return
        val generation = accountGeneration
        val saved = snapshots.read(LIST_COPY)?.let { copyJson.decodeOrNull<List<ChatConversationListItem>>(it) } ?: return
        if (generation == accountGeneration) _conversations.compareAndSet(null, saved.map { it.copy(activeRun = null) })
    }

    private suspend fun keepList() {
        snapshots.write(LIST_COPY) { _conversations.value?.let(copyJson::encodeToString) }
    }

    /** The chat as it was when it was last on screen, without a run or a confirmation to answer. */
    suspend fun savedThread(id: String): ChatThread? {
        val saved = snapshots.read(CHAT_COPY + id)?.let { copyJson.decodeOrNull<SavedChat>(it) } ?: return null
        return ChatThread(
            conversationId = id,
            messages = saved.messages,
            lastSeq = saved.lastSeq,
            queued = saved.queued,
            finishedRunIds = saved.messages.filter { it.role != ChatRole.USER }.mapNotNullTo(mutableSetOf()) { it.runId },
        )
    }

    suspend fun keepThread(thread: ChatThread) {
        val generation = accountGeneration
        snapshots.write(CHAT_COPY + thread.conversationId) {
            if (generation == accountGeneration) copyJson.encodeToString(SavedChat.of(thread)) else null
        }
        snapshots.keepNewest(CHAT_COPY, CHAT_COPIES)
    }

    /** Creating an id that already exists returns it again, so this is safe to retry. */
    suspend fun createConversation(id: String): ChatConversation {
        val generation = accountGeneration
        val conversation = api.createChatConversation(id)
        if (generation != accountGeneration) return conversation
        _conversations.update { list ->
            val item =
                ChatConversationListItem(
                    id = conversation.id,
                    title = conversation.title,
                    createdAt = conversation.createdAt,
                    updatedAt = conversation.updatedAt,
                    lastMessageAt = conversation.lastMessageAt,
                    lastSeq = conversation.lastSeq,
                    activeRun = null,
                )
            listOf(item) + list.orEmpty().filter { it.id != id }
        }
        keepList()
        return conversation
    }

    suspend fun conversation(id: String): ChatConversationDetailResponse {
        val generation = prefsRepo.accountGeneration
        val detail = api.getChatConversation(id)
        if (generation != accountGeneration) return detail
        prefsRepo.updateChatCapability(detail.capability, generation)
        _conversations.update { list ->
            list?.map { item ->
                if (item.id == id) {
                    item.copy(title = detail.conversation.title, lastSeq = detail.lastSeq, activeRun = detail.activeRun)
                } else {
                    item
                }
            }
        }
        return detail
    }

    suspend fun rename(
        id: String,
        title: String?,
    ) {
        val conversation = api.renameChatConversation(id, title)
        _conversations.update { list -> list?.map { if (it.id == id) it.copy(title = conversation.title) else it } }
        keepList()
    }

    /** A conversation that is already gone (deleted on another device) counts as deleted. */
    suspend fun delete(id: String) {
        try {
            api.deleteChatConversation(id)
        } catch (e: ApiException) {
            if (e.statusCode != 404) throw e
        }
        _conversations.update { list -> list?.filter { it.id != id } }
        keepList()
        snapshots.remove(CHAT_COPY + id)
    }

    /**
     * Sends a new message: to the queue when the server takes messages while the assistant
     * answers (`docs/ai-chat.md` §4.1), else to the messages route of older servers.
     */
    suspend fun send(
        conversationId: String,
        message: ChatMessageCreate,
    ): ChatMessageQueuedResponse {
        if (prefsRepo.chatCapability.value == null) prefsRepo.refresh()
        if (prefsRepo.chatCapability.value?.queue == true) return queue(conversationId, message)
        val accepted = applyingRefusal { api.sendChatMessage(conversationId, message) }
        return ChatMessageQueuedResponse(queued = null, message = accepted.message, run = accepted.run, seq = accepted.seq)
    }

    /** The queue route itself: also how a held message is sent again, with its own id. */
    suspend fun queue(
        conversationId: String,
        message: ChatMessageCreate,
    ): ChatMessageQueuedResponse = applyingRefusal { api.queueChatMessage(conversationId, message) }

    /** A message that no longer waits (removed on another device) counts as removed. */
    suspend fun removeQueued(
        conversationId: String,
        messageId: String,
    ) {
        try {
            api.removeQueuedChatMessage(conversationId, messageId)
        } catch (e: ApiException) {
            if (e.chatError()?.code != "queued_message_not_found") throw e
        }
    }

    /** A refusal that carries the capability (403) updates it before the error is rethrown. */
    private suspend fun <T> applyingRefusal(request: suspend () -> T): T {
        val generation = prefsRepo.accountGeneration
        return try {
            request()
        } catch (e: ApiException) {
            if (e.statusCode == 403) e.chatError()?.capability?.let { prefsRepo.updateChatCapability(it, generation) }
            throw e
        }
    }

    suspend fun cancel(runId: String): ChatRun = api.cancelChatRun(runId)

    suspend fun decide(
        actionId: String,
        approve: Boolean,
    ): ChatActionDecisionResponse = api.decideChatAction(actionId, approve)

    /** The events of a conversation; the capability each `run_finished` carries is applied on the way. */
    fun follow(
        conversationId: String,
        after: () -> Int,
        queueWaits: () -> Boolean,
    ): Flow<ChatFeedItem> =
        flow {
            val generation = prefsRepo.accountGeneration
            emitAll(
                follower.follow(conversationId, after, queueWaits).onEach { item ->
                    val event = (item as? ChatFeedItem.Event)?.event
                    if (event?.type == ChatEventType.RUN_FINISHED) event.capability?.let { prefsRepo.updateChatCapability(it, generation) }
                },
            )
        }

    /**
     * One page of events of a run nothing streams (the chat screen was left mid-answer); the
     * capability its `run_finished` carries is applied like on the stream.
     */
    suspend fun pollRun(
        conversationId: String,
        after: Int,
    ): ChatEventPage {
        val generation = accountGeneration
        val page = api.getChatEventsPage(conversationId, after)
        page.events.forEach { item ->
            val event = (item as? ChatStreamItem.Event)?.event
            if (event?.type == ChatEventType.RUN_FINISHED) event.capability?.let { prefsRepo.updateChatCapability(it, generation) }
        }
        return page
    }

    /** Run state seen while a conversation is open, so the list shows it without a reload. */
    fun noteActiveRun(
        conversationId: String,
        run: ChatRun?,
    ) {
        _conversations.update { list -> list?.map { if (it.id == conversationId) it.copy(activeRun = run) else it } }
    }

    /** Sign-out and account switches: one account's conversations never show for the next. */
    fun clear() {
        _conversations.value = null
    }

    override fun stream(
        conversationId: String,
        after: Int,
    ): Flow<ChatStreamItem> = api.chatEventStream(conversationId, after)

    override suspend fun poll(
        conversationId: String,
        after: Int,
    ): ChatEventPage = api.getChatEventsPage(conversationId, after)

    companion object {
        const val LIST_LIMIT = 100
        private const val LIST_COPY = "chats"
        private const val CHAT_COPY = "chat-"
        private const val CHAT_COPIES = 30
        private val copyJson = Json { ignoreUnknownKeys = true }
    }
}

/** What is kept of a chat: a confirmation is only answered with the server, and a run goes on without this copy. */
@Serializable
private data class SavedChat(
    val messages: List<ChatMessage>,
    val lastSeq: Int,
    val queued: List<ChatQueuedMessage> = emptyList(),
) {
    companion object {
        fun of(thread: ChatThread) =
            SavedChat(
                messages =
                    thread.messages
                        .filter { it.role == ChatRole.USER || it.status != ChatStatus.IN_PROGRESS }
                        .map { message ->
                            message.copy(
                                parts =
                                    message.parts.filterNot {
                                        it.type == ChatPartType.ACTION && it.status == ChatStatus.ACTION_PENDING
                                    },
                            )
                        },
                lastSeq = thread.lastSeq,
                queued = thread.queued,
            )
    }
}
