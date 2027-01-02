package com.bissbilanz.android.chat

import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.outbox.ChatDeletePayload
import com.bissbilanz.android.outbox.ChatMessagePayload
import com.bissbilanz.android.outbox.ChatRenamePayload
import com.bissbilanz.android.outbox.DevicePhoto
import com.bissbilanz.android.outbox.Outbox
import com.bissbilanz.android.outbox.OutboxAlerts
import com.bissbilanz.android.outbox.OutboxItem
import com.bissbilanz.android.outbox.OutboxPayload
import com.bissbilanz.android.outbox.OutboxPhase
import com.bissbilanz.android.outbox.OutboxRefusal
import com.bissbilanz.android.outbox.OutboxResult
import com.bissbilanz.android.outbox.OutboxSender
import com.bissbilanz.android.outbox.isOutage
import com.bissbilanz.android.outbox.photoNames
import com.bissbilanz.api.ApiException
import com.bissbilanz.api.generated.model.ChatConversationListItem
import com.bissbilanz.api.generated.model.ChatMessageContext
import com.bissbilanz.api.generated.model.ChatMessageCreate
import com.bissbilanz.api.generated.model.ChatMessageQueuedResponse
import com.bissbilanz.chat.ChatProblems
import com.bissbilanz.chat.ChatSendProblem
import com.bissbilanz.repository.AiTaskRepository
import com.bissbilanz.repository.ChatRepository
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.util.UUID
import kotlin.time.Instant

/**
 * A message on its way to the server. Its [id] is the idempotency key: every retry sends the
 * same id, so a send whose answer was lost never creates a second message. [accepted] holds
 * the 202 (the message started, or waits on the server) until the chat screen has shown it.
 */
data class OutgoingChatMessage(
    val id: String,
    val conversationId: String,
    val text: String,
    val photos: List<DevicePhoto>,
    val context: ChatMessageContext,
    val createsConversation: Boolean,
    val phase: OutboxPhase = OutboxPhase.SENDING,
    /** The server may have it already: the answer to an earlier attempt can have been lost. */
    val tried: Boolean = false,
    val problem: ChatSendProblem? = null,
    val retryAfterSeconds: Long? = null,
    val accepted: ChatMessageQueuedResponse? = null,
) {
    val sending: Boolean get() = phase == OutboxPhase.SENDING && accepted == null
}

/**
 * Messages to the assistant, and renamed or deleted chats, on their way to the server through the
 * app's [Outbox]: those of one chat in order, each kept on the device with its photos until the
 * server took it or the user takes it back.
 */
class ChatOutbox(
    private val outbox: Outbox,
    private val chatRepo: ChatRepository,
    private val aiTaskRepo: AiTaskRepository,
    private val watcher: ChatRunWatcher,
    private val alerts: OutboxAlerts,
    private val errorReporter: ErrorReporter,
    private val scope: CoroutineScope,
    private val now: () -> Long = System::currentTimeMillis,
) : OutboxSender {
    private val accepted = MutableStateFlow<List<OutgoingChatMessage>>(emptyList())

    init {
        outbox.handle(this)
    }

    /** Messages of every chat the screen has not shown as accepted yet, oldest first. */
    val messages: StateFlow<List<OutgoingChatMessage>> =
        combine(accepted, outbox.items, ::outgoing).stateIn(scope, SharingStarted.Eagerly, emptyList())

    /** The chats as they will be once what waits here is through; null until the list is known. */
    val conversations: StateFlow<List<ChatConversationListItem>?> =
        combine(chatRepo.conversations, outbox.items, ::withWaiting).stateIn(scope, SharingStarted.Eagerly, null)

    private val _problems = MutableSharedFlow<Pair<String, ChatSendProblem>>(extraBufferCapacity = 8)

    /** Every failed attempt by its chat, for the open one to react to. */
    val problems: SharedFlow<Pair<String, ChatSendProblem>> = _problems.asSharedFlow()

    /** The chat on screen, which shows by itself what was refused. */
    @Volatile
    var onScreen: String? = null

    /** [messages] as of now: a flow collector sees a change a moment later. */
    fun current(): List<OutgoingChatMessage> = outgoing(accepted.value, outbox.items.value)

    fun send(message: OutgoingChatMessage) {
        val payload =
            ChatMessagePayload(
                messageId = message.id,
                conversationId = message.conversationId,
                text = message.text,
                context = message.context,
                createsConversation = message.createsConversation,
                photos = message.photos.map { it.id },
            )
        outbox.submit(laneOf(message.conversationId), payload, message.photos, id = message.id)
    }

    fun retry(id: String) {
        itemOf(id)?.let { outbox.retry(it.id) }
    }

    /** Tries what waits now, e.g. once the run it waited for has ended. */
    fun retryNow() = outbox.retryNow()

    fun find(id: String): OutgoingChatMessage? = current().firstOrNull { it.id == id }

    /** Whether [conversationId] exists on this device only so far. */
    fun isUnsent(conversationId: String): Boolean =
        current().any { it.conversationId == conversationId && it.createsConversation } &&
            chatRepo.conversations.value
                .orEmpty()
                .none { it.id == conversationId }

    fun remove(ids: Collection<String>) {
        if (ids.isEmpty()) return
        accepted.update { list -> list.filter { it.id !in ids } }
        outbox.remove(ids.mapNotNull { itemOf(it)?.id })
    }

    suspend fun rename(
        conversationId: String,
        title: String?,
    ): OutboxResult {
        val result = outbox.submitAndAwait(laneOf(conversationId), ChatRenamePayload(conversationId, title)).first
        if (result == OutboxResult.REFUSED) refreshList()
        return result
    }

    /** Deletes a chat with everything that waits for it; one the server never saw is simply forgotten. */
    suspend fun delete(conversationId: String): OutboxResult {
        val waiting = outbox.items.value.filter { it.lane == laneOf(conversationId) }
        val unsent = isUnsent(conversationId) && waiting.none { it.attempts > 0 }
        outbox.remove(waiting.map { it.id })
        accepted.update { list -> list.filter { it.conversationId != conversationId } }
        if (unsent) return OutboxResult.SENT
        return outbox.submitAndAwait(laneOf(conversationId), ChatDeletePayload(conversationId)).first
    }

    /** Sign-out and account switches; the waiting items go with [Outbox.clear]. */
    fun clear() {
        accepted.value = emptyList()
    }

    private fun itemOf(messageId: String): OutboxItem? =
        outbox.items.value.firstOrNull { (it.payload as? ChatMessagePayload)?.messageId == messageId }

    private fun outgoing(
        accepted: List<OutgoingChatMessage>,
        items: List<OutboxItem>,
    ): List<OutgoingChatMessage> = accepted + items.mapNotNull(::messageOf).filter { item -> accepted.none { it.id == item.id } }

    private fun messageOf(item: OutboxItem): OutgoingChatMessage? {
        val payload = item.payload as? ChatMessagePayload ?: return null
        return OutgoingChatMessage(
            id = payload.messageId,
            conversationId = payload.conversationId,
            text = payload.text,
            photos = outbox.photosOf(payload),
            context = payload.context,
            createsConversation = payload.createsConversation,
            phase = item.phase,
            tried = item.attempts > 0,
            problem =
                item.refusal?.let { refusal ->
                    ChatSendProblem.entries.firstOrNull { it.name == refusal.code }
                        ?: ChatSendProblem.UNKNOWN
                },
            retryAfterSeconds = item.refusal?.retryAfterSeconds,
        )
    }

    private fun withWaiting(
        known: List<ChatConversationListItem>?,
        items: List<OutboxItem>,
    ): List<ChatConversationListItem>? {
        val deleted = items.mapNotNull { (it.payload as? ChatDeletePayload)?.conversationId }.toSet()
        val titles = items.mapNotNull { it.payload as? ChatRenamePayload }.associate { it.conversationId to it.title }
        val unsent =
            items
                .filter { item -> (item.payload as? ChatMessagePayload)?.createsConversation == true }
                .distinctBy { it.lane }
                .mapNotNull { item ->
                    val payload = item.payload as ChatMessagePayload
                    if (known.orEmpty().any { it.id == payload.conversationId }) return@mapNotNull null
                    val written = Instant.fromEpochMilliseconds(item.createdAt).toString()
                    ChatConversationListItem(
                        id = payload.conversationId,
                        title = payload.text.take(UNSENT_TITLE_LENGTH),
                        createdAt = written,
                        updatedAt = written,
                        lastMessageAt = written,
                        lastSeq = 0,
                        activeRun = null,
                    )
                }
        if (known == null && unsent.isEmpty()) return null
        return (unsent.asReversed() + known.orEmpty())
            .filter { it.id !in deleted }
            .map { if (it.id in titles) it.copy(title = titles[it.id]) else it }
    }

    override fun sends(payload: OutboxPayload): Boolean =
        payload is ChatMessagePayload || payload is ChatRenamePayload || payload is ChatDeletePayload

    override suspend fun send(
        item: OutboxItem,
        photos: List<DevicePhoto>,
        keep: suspend (OutboxPayload) -> Unit,
    ): () -> Unit {
        when (val payload = item.payload) {
            is ChatRenamePayload -> chatRepo.rename(payload.conversationId, payload.title)
            is ChatDeletePayload -> chatRepo.delete(payload.conversationId)
            is ChatMessagePayload ->
                try {
                    return deliver(item, payload, photos, keep)
                } catch (e: Exception) {
                    if (e !is CancellationException) _problems.tryEmit(payload.conversationId to ChatProblems.sendProblem(e))
                    throw e
                }
            else -> error("Not for the chat: $payload")
        }
        return {}
    }

    private suspend fun deliver(
        item: OutboxItem,
        waiting: ChatMessagePayload,
        photos: List<DevicePhoto>,
        keep: suspend (OutboxPayload) -> Unit,
    ): () -> Unit {
        var message = waiting
        val late = now() - item.createdAt > Outbox.LATE_AFTER_MS

        suspend fun change(transform: ChatMessagePayload.() -> ChatMessagePayload) {
            message = message.transform()
            keep(message)
        }

        if (message.createsConversation) {
            // An earlier message of a chat started offline has created it.
            if (chatRepo.conversations.value
                    .orEmpty()
                    .none { it.id == message.conversationId }
            ) {
                chatRepo.createConversation(message.conversationId)
            }
            change { copy(createsConversation = false) }
        }
        val names = aiTaskRepo.photoNames(photos, message.uploaded, now()) { change { copy(uploaded = it) } }

        suspend fun post(): ChatMessageQueuedResponse {
            val context =
                if (late) message.context.copy(writtenAt = Instant.fromEpochMilliseconds(item.createdAt).toString()) else message.context
            return chatRepo.send(
                message.conversationId,
                ChatMessageCreate(message.messageId, message.text, names.ifEmpty { null }, context),
            )
        }

        val answer =
            try {
                post()
            } catch (e: ApiException) {
                when (ChatProblems.sendProblem(e)) {
                    ChatSendProblem.MESSAGE_ID_CONFLICT -> change { copy(messageId = UUID.randomUUID().toString()) }
                    // Deleted elsewhere while the message waited: what the user wrote still counts.
                    ChatSendProblem.CONVERSATION_GONE ->
                        if (late ||
                            item.attempts > 1
                        ) {
                            chatRepo.createConversation(message.conversationId)
                        } else {
                            throw e
                        }
                    else -> throw e
                }
                post()
            }
        return {
            // First, because the screen stops it again when it takes the accepted message over.
            watcher.watch(message.conversationId, answer.seq ?: 0, setOfNotNull(answer.queued?.id))
            messageOf(item.copy(payload = message))?.let { sent -> accepted.update { it + sent.copy(accepted = answer) } }
        }
    }

    override fun refusalOf(
        payload: OutboxPayload,
        error: Exception,
        last: Boolean,
    ): OutboxRefusal? {
        val problem = ChatProblems.sendProblem(error)
        val answered = (error as? ApiException)?.statusCode in 400..499
        val waits =
            when (problem) {
                ChatSendProblem.RUN_ACTIVE, ChatSendProblem.QUEUE_FULL -> true
                ChatSendProblem.DAILY_LIMIT -> false
                else -> error.isOutage() || !(answered || last)
            }
        return if (waits) null else OutboxRefusal(problem.name, (error as? ApiException)?.retryAfterSeconds)
    }

    override fun refusedLate(item: OutboxItem) {
        val payload = item.payload
        if (payload is ChatMessagePayload) {
            if (onScreen != payload.conversationId) alerts.chatMessageRefused(payload.text)
            return
        }
        // The chat was deleted elsewhere, or the title is not one: nothing for the user to do.
        outbox.remove(listOf(item.id))
        scope.launch { refreshList() }
    }

    private suspend fun refreshList() {
        try {
            chatRepo.refreshConversations()
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            errorReporter.addBreadcrumb("Chat list read after a refusal failed: ${e.message.orEmpty().take(120)}", "assistant-chat")
        }
    }

    private fun laneOf(conversationId: String) = "chat:$conversationId"

    private companion object {
        const val UNSENT_TITLE_LENGTH = 80
    }
}
