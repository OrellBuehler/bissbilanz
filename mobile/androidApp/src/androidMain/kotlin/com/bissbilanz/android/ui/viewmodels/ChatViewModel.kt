package com.bissbilanz.android.ui.viewmodels

import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.chat.ChatDataRefresher
import com.bissbilanz.android.chat.ChatOutbox
import com.bissbilanz.android.chat.ChatRunWatcher
import com.bissbilanz.android.chat.OutgoingChatMessage
import com.bissbilanz.android.chat.ViewedDiaryDay
import com.bissbilanz.android.outbox.DevicePhoto
import com.bissbilanz.android.outbox.OutboxPhase
import com.bissbilanz.android.outbox.OutboxResult
import com.bissbilanz.android.outbox.isOutage
import com.bissbilanz.android.outbox.retryThroughOutage
import com.bissbilanz.android.ui.components.message
import com.bissbilanz.api.ApiException
import com.bissbilanz.api.UnauthorizedException
import com.bissbilanz.api.chatError
import com.bissbilanz.api.generated.model.ChatCapability
import com.bissbilanz.api.generated.model.ChatConversationDetailResponse
import com.bissbilanz.api.generated.model.ChatConversationListItem
import com.bissbilanz.api.generated.model.ChatEvent
import com.bissbilanz.api.generated.model.ChatMessageContext
import com.bissbilanz.api.generated.model.ChatMessageCreate
import com.bissbilanz.api.generated.model.ChatMessageQueuedResponse
import com.bissbilanz.chat.ChatApproval
import com.bissbilanz.chat.ChatApprovals
import com.bissbilanz.chat.ChatConnection
import com.bissbilanz.chat.ChatEventType
import com.bissbilanz.chat.ChatFeedItem
import com.bissbilanz.chat.ChatFolder
import com.bissbilanz.chat.ChatPartType
import com.bissbilanz.chat.ChatProblems
import com.bissbilanz.chat.ChatRefreshPlan
import com.bissbilanz.chat.ChatRetry
import com.bissbilanz.chat.ChatRole
import com.bissbilanz.chat.ChatSendProblem
import com.bissbilanz.chat.ChatStatus
import com.bissbilanz.chat.ChatThread
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.model.Preferences
import com.bissbilanz.repository.ChatRepository
import com.bissbilanz.repository.PreferencesRepository
import com.bissbilanz.sync.ConnectivityProvider
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.datetime.TimeZone
import kotlin.uuid.ExperimentalUuidApi
import kotlin.uuid.Uuid

data class ChatUiState(
    val openId: String? = null,
    val isNew: Boolean = false,
    val thread: ChatThread? = null,
    val loadingThread: Boolean = false,
    val threadFailed: Boolean = false,
    val listFailed: Boolean = false,
    val connection: ChatConnection? = null,
    val followFailed: Boolean = false,
    val deciding: Set<String> = emptySet(),
    val stopping: Boolean = false,
    /** Held messages whose "Send again" is on its way. */
    val resending: Set<String> = emptySet(),
    /** What is shown instead of the server's own version, which has not answered yet. */
    val stale: StaleThread? = null,
) {
    val activeRunWorking: Boolean get() = ChatStatus.isWorking(thread?.activeRun?.status)
}

enum class StaleThread {
    /** The chat as it was when it was last on screen. */
    COPY,

    /** Nothing of it is on this device; the user can write all the same. */
    NO_COPY,
}

/** Images shared from another app; [unreadable] and [leftOut] say what did not make it. */
data class SharedChatPhotos(
    val photos: List<ByteArray>,
    val unreadable: Int = 0,
    val leftOut: Boolean = false,
)

/**
 * The assistant chat (`docs/ai-chat.md`): the conversation list and one open conversation,
 * folded from the server's events while the screen is started ([whileVisible]). Messages are
 * sent through the app-wide [ChatOutbox], so a send outlives the screen and waits on the device
 * without the server; on a server with the message queue they can be sent while the assistant
 * answers and wait there. Without the server a chat shows the copy of the last time.
 */
@OptIn(ExperimentalUuidApi::class)
class ChatViewModel(
    private val chatRepo: ChatRepository,
    private val prefsRepo: PreferencesRepository,
    private val outbox: ChatOutbox,
    private val watcher: ChatRunWatcher,
    private val refresher: ChatDataRefresher,
    private val viewedDay: ViewedDiaryDay,
    private val connectivity: ConnectivityProvider,
    private val appModeManager: AppModeManager,
    private val errorReporter: ErrorReporter,
    private val savedStateHandle: SavedStateHandle,
) : ViewModel() {
    val conversations: StateFlow<List<ChatConversationListItem>?> = outbox.conversations

    /** Null while unknown (offline, not loaded yet): the composer then stays usable. */
    val capability: StateFlow<ChatCapability?> = prefsRepo.chatCapability

    val prefs: StateFlow<Preferences?> =
        prefsRepo
            .preferences()
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    private val _state =
        MutableStateFlow(
            savedStateHandle.get<String>(KEY_OPEN).let { id ->
                val isNew = savedStateHandle.get<Boolean>(KEY_OPEN_NEW) == true
                ChatUiState(openId = id, isNew = isNew, thread = if (id != null && isNew) ChatThread(id) else null)
            },
        )
    val state: StateFlow<ChatUiState> = _state.asStateFlow()

    /** Messages not accepted yet, of every conversation; the screen shows those of the open one. */
    val pending: StateFlow<List<OutgoingChatMessage>> = outbox.messages

    private val _draftRevision = MutableStateFlow(0)

    /**
     * Bumped whenever the draft is set from here (sent, a suggestion, a discarded message put
     * back). The field holds its own text while the user types and only re-reads [draftFor] then.
     */
    val draftRevision: StateFlow<Int> = _draftRevision.asStateFlow()

    private val _attachments = MutableStateFlow<List<DevicePhoto>>(emptyList())
    val attachments: StateFlow<List<DevicePhoto>> = _attachments.asStateFlow()

    /** How many more photos the next message can take: 5 per message, 20 per conversation. */
    val photoRoom: StateFlow<Int> =
        combine(_state, _attachments, outbox.messages) { state, attached, outgoing ->
            minOf(MAX_PHOTOS_PER_MESSAGE, conversationRoom(state, outgoing)).minus(attached.size).coerceAtLeast(0)
        }.stateIn(viewModelScope, SharingStarted.Eagerly, MAX_PHOTOS_PER_MESSAGE)

    private fun conversationRoom(
        state: ChatUiState,
        outgoing: List<OutgoingChatMessage>,
    ): Int {
        val inConversation =
            state.thread
                ?.messages
                .orEmpty()
                .filter { it.role == ChatRole.USER }
                .sumOf { message -> message.parts.count { it.type == ChatPartType.IMAGE } } +
                outgoing.filter { it.conversationId == state.openId && it.accepted == null }.sumOf { it.photos.size } +
                state.thread
                    ?.queued
                    .orEmpty()
                    .sumOf { it.imageUrls.size }
        return (MAX_PHOTOS_PER_CONVERSATION - inConversation).coerceAtLeast(0)
    }

    private val _sharedPhotos = MutableStateFlow<SharedChatPhotos?>(null)

    /** Shared images waiting for the user to pick the chat they go to. */
    val sharedPhotos: StateFlow<SharedChatPhotos?> = _sharedPhotos.asStateFlow()

    /** Shared images on their way to an existing chat that is still loading, by its id. */
    private var arriving: Pair<String, SharedChatPhotos>? = null

    private val _messages = MutableSharedFlow<Int>(extraBufferCapacity = 4)

    /** One-shot snackbar messages as string resource ids. */
    val messages: SharedFlow<Int> = _messages.asSharedFlow()

    /** The app's language as a BCP 47 tag; the assistant answers in it. Set by the screen. */
    var clientLocale: String? = null

    private val followGeneration = MutableStateFlow(0)
    private var startedNewForEmptyList = false
    private var visible = false

    init {
        viewModelScope.launch {
            combine(outbox.messages, _state.map { it.openId }.distinctUntilChanged()) { outgoing, id -> outgoing to id }
                .collect { (outgoing, id) -> if (id != null) takeAccepted(id, outgoing) }
        }
        viewModelScope.launch { outbox.problems.collect { (id, problem) -> onSendFailed(id, problem) } }
        // With no chat to pick from, shared images go straight to a new one.
        viewModelScope.launch {
            combine(_sharedPhotos, conversations) { shared, list -> shared.takeIf { list != null && list.isEmpty() } }
                .collect { if (it != null) addSharedPhotosTo(null) }
        }
    }

    /**
     * Runs while the screen is started: loads the list, the open conversation, and follows
     * its events for as long as a run is active or a queued message waits for one. Cancelled
     * when the screen stops; the next start reloads the conversation and continues from its
     * last seq.
     */
    suspend fun whileVisible() {
        if (appModeManager.isLocal) return
        visible = true
        try {
            follow()
        } finally {
            visible = false
            outbox.onScreen = null
            // The answer goes on without the screen; the diary should not wait for it.
            handOffActiveRun()
        }
    }

    private suspend fun follow() {
        coroutineScope {
            launch {
                chatRepo.showSavedConversations()
                loadConversations()
                retryThroughOutage(connectivity.isOnline, { _state.value.listFailed }) { loadConversations() }
            }
            launch {
                _state.map { state -> state.openId.takeIf { state.stale != null } }.distinctUntilChanged().collectLatest { id ->
                    if (id != null) retryThroughOutage(connectivity.isOnline, { true }) { reload(id) }
                }
            }
            // Today need not announce a chat the user has opened.
            launch { capability.collect { if (it?.available == true) prefsRepo.settleAiUnlock() } }
            _state.map { it.openId }.distinctUntilChanged().collectLatest { id ->
                outbox.onScreen = id
                if (id == null) return@collectLatest
                watcher.stop(id)
                if (!_state.value.isNew) load(id)
                combine(
                    _state
                        .map { state ->
                            state.stale == null && state.thread?.takeIf { it.conversationId == id }?.let(ChatFolder::isFollowed) == true
                        }.distinctUntilChanged(),
                    followGeneration,
                ) { followed, _ -> followed }.collectLatest { followed -> if (followed) follow(id) }
            }
        }
    }

    private fun handOffActiveRun() {
        val thread = _state.value.thread ?: return
        if (!ChatFolder.isFollowed(thread)) return
        watcher.watch(thread.conversationId, thread.lastSeq, thread.waiting.mapTo(mutableSetOf()) { it.id })
    }

    suspend fun refreshConversations() = loadConversations()

    private suspend fun loadConversations() {
        try {
            chatRepo.refreshConversations()
            _state.update { it.copy(listFailed = false) }
            if (!startedNewForEmptyList && _state.value.openId == null && hasNoChats()) {
                startedNewForEmptyList = true
                startNew()
            }
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            _state.update { it.copy(listFailed = true) }
            report(e)
        }
    }

    private fun hasNoChats() = chatRepo.conversations.value.isNullOrEmpty() && outbox.current().isEmpty()

    private suspend fun refreshConversationsQuietly() {
        try {
            chatRepo.refreshConversations()
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            report(e)
        }
    }

    fun open(id: String) {
        if (id == _state.value.openId) return
        val unsent = outbox.isUnsent(id)
        setOpen(id, isNew = unsent, thread = if (unsent) ChatThread(id) else null)
    }

    /** A new chat, optionally starting with [text] and [photos] in the composer. */
    fun startNew(
        text: String = "",
        photos: List<DevicePhoto> = emptyList(),
    ) {
        val id = Uuid.random().toString()
        savedStateHandle[draftKey(id)] = text
        setOpen(id, isNew = true, thread = ChatThread(id))
        _attachments.value = photos
        _draftRevision.update { it + 1 }
    }

    /** Images shared from another app: the user picks the chat, unless there is none yet. */
    fun receiveSharedPhotos(shared: SharedChatPhotos) {
        _sharedPhotos.value = shared
    }

    fun dismissSharedPhotos() {
        _sharedPhotos.value = null
    }

    /**
     * Puts the shared images into the composer of the chat [id], or of a new one, nothing sent.
     * An existing chat takes them once it is loaded: only then is its photo room known.
     */
    fun addSharedPhotosTo(id: String?) {
        val shared = _sharedPhotos.value ?: return
        _sharedPhotos.value = null
        if (id == null) startNew() else open(id)
        val target = _state.value.openId ?: return
        arriving = target to shared
        takeArriving(target)
    }

    /** Keeps what the composer already holds and adds what still fits, saying what did not. */
    private fun takeArriving(id: String) {
        val shared = arriving?.takeIf { it.first == id }?.second ?: return
        if (currentThread(id) == null) return
        arriving = null
        val chatRoom = conversationRoom(_state.value, outbox.current())
        val room = (minOf(MAX_PHOTOS_PER_MESSAGE, chatRoom) - _attachments.value.size).coerceAtLeast(0)
        val taken = shared.photos.take(room)
        _attachments.update { it + taken.map { bytes -> DevicePhoto(Uuid.random().toString(), bytes) } }
        if (chatRoom == 0) {
            _messages.tryEmit(R.string.chat_share_chat_full)
        } else if (shared.leftOut || shared.photos.size > taken.size) {
            _messages.tryEmit(R.string.chat_share_too_many)
        }
        if (shared.unreadable > 0) _messages.tryEmit(R.string.chat_share_some_unreadable)
    }

    /** "New chat" on a message the full chat refused: the message moves along with it. */
    fun startNewWith(messageId: String) {
        val message = outbox.find(messageId) ?: return
        if (message.sending) return
        viewModelScope.launch {
            if (!takeBack(message)) return@launch
            startNew(ChatRetry.newChatText(message.text, currentThread(message.conversationId)?.messages.orEmpty()), message.photos)
        }
    }

    /** "New chat" under an answer the chat was too long for: the question moves along. */
    fun startNewFromRun(runId: String?) {
        startNew(
            ChatRetry.newChatText(
                _state.value.thread
                    ?.messages
                    .orEmpty(),
                runId,
            ),
        )
    }

    fun close() {
        setOpen(null, isNew = false, thread = null)
        viewModelScope.launch { refreshConversationsQuietly() }
    }

    fun setApproval(
        approval: ChatApproval,
        on: Boolean,
    ) {
        viewModelScope.launch {
            try {
                prefsRepo.updatePreferences(ChatApprovals.update(approval, on))
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                errorReporter.captureException(e)
                _messages.tryEmit(R.string.settings_preference_update_failed)
            }
        }
    }

    /** One state update, so whatever follows the open conversation never sees a half switch. */
    private fun setOpen(
        id: String?,
        isNew: Boolean,
        thread: ChatThread?,
    ) {
        if (_state.value.thread?.conversationId != id) handOffActiveRun()
        savedStateHandle[KEY_OPEN] = id
        savedStateHandle[KEY_OPEN_NEW] = isNew
        _attachments.value = emptyList()
        arriving = null
        _state.update {
            it.copy(
                openId = id,
                isNew = isNew,
                thread = thread,
                loadingThread = false,
                threadFailed = false,
                stopping = false,
                followFailed = false,
                connection = null,
                stale = null,
            )
        }
    }

    private fun markCreated(id: String) {
        if (_state.value.openId != id || !_state.value.isNew) return
        savedStateHandle[KEY_OPEN_NEW] = false
        _state.update { it.copy(isNew = false) }
    }

    fun rename(
        id: String,
        title: String,
    ) {
        viewModelScope.launch {
            val result = outbox.rename(id, title.trim().take(MAX_TITLE_CHARS).ifEmpty { null })
            if (result == OutboxResult.REFUSED) _messages.emit(R.string.chat_rename_failed)
        }
    }

    fun delete(id: String) {
        viewModelScope.launch {
            if (outbox.delete(id) == OutboxResult.REFUSED) {
                _messages.emit(R.string.chat_delete_failed)
                return@launch
            }
            savedStateHandle.remove<String>(draftKey(id))
            if (_state.value.openId == id) close()
        }
    }

    /** Re-reads the open conversation, and starts following again after following failed. */
    fun retryLoad() {
        val id = _state.value.openId ?: return
        viewModelScope.launch {
            load(id)
            followGeneration.update { it + 1 }
        }
    }

    fun draftFor(id: String?): String = id?.let { savedStateHandle.get<String>(draftKey(it)) }.orEmpty()

    /** What the user typed; the field keeps its own state, so nothing is sent back. */
    fun updateDraft(text: String) {
        val id = _state.value.openId ?: return
        savedStateHandle[draftKey(id)] = text
    }

    /** Puts [text] into the composer, e.g. a suggestion. */
    fun setDraft(text: String) {
        updateDraft(text)
        _draftRevision.update { it + 1 }
    }

    fun attach(photos: List<ByteArray>) {
        val room = photoRoom.value
        if (room <= 0) return
        _attachments.update { it + photos.take(room).map { bytes -> DevicePhoto(Uuid.random().toString(), bytes) } }
    }

    fun removeAttachment(id: String) {
        _attachments.update { list -> list.filter { it.id != id } }
    }

    fun canSend(text: String): Boolean {
        val trimmed = text.trim()
        val state = _state.value
        // A conversation still loading (or that failed to) has no thread yet: what it holds, and
        // whether a run is busy in it, is not known.
        return state.openId != null &&
            state.thread?.conversationId == state.openId &&
            trimmed.isNotEmpty() &&
            trimmed.length <= MAX_TEXT_CHARS &&
            (capability.value?.queue == true || !state.activeRunWorking) &&
            !queueFull(state) &&
            ChatProblems.block(capability.value) == null
    }

    /** The server takes so many messages in a row per chat, those still on this device included. */
    private fun queueFull(state: ChatUiState): Boolean {
        val queued = state.thread?.queued.orEmpty()
        val waiting = outbox.current().count { it.conversationId == state.openId && it.accepted == null }
        return queued.size + waiting >= MAX_QUEUED_MESSAGES
    }

    fun send() {
        val state = _state.value
        val conversationId = state.openId ?: return
        val text = draftFor(conversationId).trim()
        if (!canSend(text)) return
        val message =
            OutgoingChatMessage(
                id = Uuid.random().toString(),
                conversationId = conversationId,
                text = text,
                photos = _attachments.value,
                context = messageContext(),
                createsConversation = state.isNew,
            )
        savedStateHandle[draftKey(conversationId)] = ""
        _draftRevision.update { it + 1 }
        _attachments.value = emptyList()
        outbox.send(message)
    }

    fun retry(messageId: String) = outbox.retry(messageId)

    fun retryFailedTurn(prompt: String) {
        val conversationId = _state.value.openId ?: return
        val thread = currentThread(conversationId) ?: return
        val pending = outbox.current().any { it.conversationId == conversationId }
        ChatRetry.target(thread, pending, blocked = ChatProblems.block(capability.value) != null) ?: return
        outbox.send(
            OutgoingChatMessage(
                id = Uuid.random().toString(),
                conversationId = conversationId,
                text = prompt,
                photos = emptyList(),
                context = messageContext(),
                createsConversation = false,
            ),
        )
    }

    /**
     * Drops a message that could not be sent and puts its text and photos back into an empty
     * composer. After a network failure the server may have it anyway (the answer was lost):
     * then it is only dropped, since sending the text again would do everything twice.
     */
    fun discard(messageId: String) {
        val message = outbox.find(messageId) ?: return
        if (message.sending) return
        val outcomeUnknown = message.problem == ChatSendProblem.NETWORK || message.problem == ChatSendProblem.UNKNOWN
        viewModelScope.launch {
            if (outcomeUnknown) {
                when (arrived(message)) {
                    true -> {
                        outbox.remove(listOf(messageId))
                        return@launch
                    }
                    false -> {}
                    null -> {
                        _messages.emit(R.string.chat_discard_unverified)
                        return@launch
                    }
                }
            }
            if (takeBack(message) && draftFor(message.conversationId).isBlank()) putBack(message)
        }
    }

    /** Puts a message that still waits back into the composer, before what is written there. */
    fun editWaiting(messageId: String) = withdraw(messageId) { putBack(it) }

    fun removeWaiting(messageId: String) = withdraw(messageId) {}

    /** One that was tried may have arrived after all: then it stays where the server has it. */
    private fun withdraw(
        messageId: String,
        then: (OutgoingChatMessage) -> Unit,
    ) {
        val message = outbox.find(messageId)?.takeIf { it.phase == OutboxPhase.WAITING } ?: return
        viewModelScope.launch {
            if (message.tried && connectivity.isOnline.value && withTimeoutOrNull(ARRIVED_LIMIT_MS) { arrived(message) } == true) {
                outbox.remove(listOf(messageId))
            } else if (takeBack(message)) {
                then(message)
            }
        }
    }

    private suspend fun takeBack(message: OutgoingChatMessage): Boolean {
        message.photos.forEach { it.detach() }
        if (outbox.find(message.id)?.sending != false) return false
        outbox.remove(listOf(message.id))
        return true
    }

    /** Whether the server has the message; null when it cannot say. */
    private suspend fun arrived(message: OutgoingChatMessage): Boolean? {
        val detail =
            try {
                chatRepo.conversation(message.conversationId)
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                if (e.isGone()) return false
                report(e)
                return null
            }
        if (_state.value.openId == message.conversationId) applyDetail(message.conversationId, detail)
        return detail.messages.any { it.id == message.id } || detail.queuedMessages.orEmpty().any { it.id == message.id }
    }

    private fun putBack(message: OutgoingChatMessage) {
        if (_state.value.openId != message.conversationId) return
        if (ChatRetry.isPrompt(message.text) && message.photos.isEmpty()) return
        setDraft(listOf(message.text, draftFor(message.conversationId)).filter { it.isNotBlank() }.joinToString("\n"))
        _attachments.update { (message.photos + it).take(MAX_PHOTOS_PER_MESSAGE) }
    }

    private fun messageContext() =
        ChatMessageContext(
            date = viewedDay.current(),
            timezone = TimeZone.currentSystemDefault().id,
            locale = clientLocale,
        )

    /** Shows what the outbox delivered to the open conversation. */
    private fun takeAccepted(
        id: String,
        outgoing: List<OutgoingChatMessage>,
    ) {
        val mine = outgoing.filter { it.conversationId == id }
        if (mine.any { !it.createsConversation }) markCreated(id)
        val accepted = mine.filter { it.accepted != null }
        if (accepted.isEmpty()) return
        if (visible) watcher.stop(id)
        if (currentThread(id) == null) return
        accepted.forEach { message -> message.accepted?.let { onAccepted(id, it) } }
        outbox.remove(accepted.map { it.id })
        // The server answers again: what is shown is replaced by its own version.
        if (_state.value.stale != null) viewModelScope.launch { reload(id) }
    }

    private fun onAccepted(
        id: String,
        accepted: ChatMessageQueuedResponse,
    ) {
        updateThread(id) { ChatFolder.acceptQueued(it, accepted) }
        val thread = currentThread(id) ?: return
        // Answered after the screen stopped: nothing follows this until it comes back.
        if (!visible) handOffActiveRun()
        val run = accepted.run
        if (run != null) {
            chatRepo.noteActiveRun(id, thread.activeRun)
            if (thread.activeRun?.id != run.id) {
                // A retried send can come back with a run that already ended (its first answer
                // was lost): nothing will be followed, so the answer is read and its changes
                // refreshed.
                refresh(ChatRefreshPlan.of(run.changed, run.changes))
                viewModelScope.launch { reload(id) }
                return
            }
        }
        if (ChatFolder.isFollowed(thread)) reconnectIfPolling()
    }

    /** A held message goes again with its id and text; its photos are on the server. */
    fun resendQueued(messageId: String) {
        val conversationId = _state.value.openId ?: return
        val thread = currentThread(conversationId) ?: return
        val message = thread.queued.firstOrNull { it.id == messageId } ?: return
        if (messageId in _state.value.resending) return
        if (!connectivity.isOnline.value) {
            _messages.tryEmit(R.string.chat_problem_offline)
            return
        }
        _state.update { it.copy(resending = it.resending + messageId) }
        viewModelScope.launch {
            try {
                refresher.flushLocalChanges()
                val accepted = chatRepo.queue(conversationId, ChatMessageCreate(id = message.id, text = message.text))
                if (_state.value.openId == conversationId) {
                    onAccepted(conversationId, accepted)
                } else {
                    watcher.watch(conversationId, thread.lastSeq, thread.waiting.mapTo(mutableSetOf(message.id)) { it.id })
                }
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                onQueueFailed(conversationId, e)
            } finally {
                _state.update { it.copy(resending = it.resending - messageId) }
            }
        }
    }

    fun removeQueued(messageId: String) {
        val conversationId = _state.value.openId ?: return
        if (!connectivity.isOnline.value) {
            _messages.tryEmit(R.string.chat_problem_offline)
            return
        }
        viewModelScope.launch {
            try {
                chatRepo.removeQueued(conversationId, messageId)
                updateThread(conversationId) { ChatFolder.withoutQueued(it, messageId) }
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                onQueueFailed(conversationId, e)
            }
        }
    }

    /** "New chat" on a held message the full chat would refuse again: its text moves along. */
    fun startNewFromQueued(messageId: String) {
        val thread = _state.value.thread ?: return
        val message = thread.queued.firstOrNull { it.id == messageId } ?: return
        startNew(ChatRetry.newChatText(message.text, thread.messages))
    }

    private suspend fun onQueueFailed(
        id: String,
        e: Exception,
    ) {
        val api = e as? ApiException
        // It started meanwhile: the reload shows it as an ordinary message.
        if (api?.chatError()?.code == "message_started") {
            reload(id)
            return
        }
        report(e)
        val problem = ChatProblems.sendProblem(e)
        // A gone conversation is reported by the reload, a full queue shows at the composer.
        if (problem != ChatSendProblem.CONVERSATION_GONE && problem != ChatSendProblem.QUEUE_FULL) {
            _messages.emit(problem.message())
        }
        if (api?.statusCode == 404 || api?.statusCode == 409) reload(id)
    }

    private suspend fun onSendFailed(
        conversationId: String,
        problem: ChatSendProblem,
    ) {
        when (problem) {
            ChatSendProblem.RUN_ACTIVE, ChatSendProblem.QUEUE_FULL ->
                if (_state.value.openId == conversationId) reload(conversationId)
            ChatSendProblem.CONVERSATION_GONE -> refreshConversationsQuietly()
            ChatSendProblem.SIGNED_OUT -> if (_state.value.openId == conversationId) _messages.emit(R.string.chat_signed_out)
            else -> {}
        }
    }

    fun approve(actionId: String) = decide(actionId, approve = true)

    fun reject(actionId: String) = decide(actionId, approve = false)

    private fun decide(
        actionId: String,
        approve: Boolean,
    ) {
        val conversationId = _state.value.openId ?: return
        if (actionId in _state.value.deciding) return
        _state.update { it.copy(deciding = it.deciding + actionId) }
        viewModelScope.launch {
            try {
                val response = chatRepo.decide(actionId, approve)
                updateThread(conversationId) { ChatFolder.withRun(ChatFolder.withAction(it, response.action), response.run) }
                reconnectIfPolling()
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                val api = e as? ApiException
                when (api?.statusCode) {
                    409 -> {
                        api.chatError()?.action?.let { action -> updateThread(conversationId) { ChatFolder.withAction(it, action) } }
                        _messages.emit(
                            if (api.chatError()?.code ==
                                "action_expired"
                            ) {
                                R.string.chat_action_expired
                            } else {
                                R.string.chat_action_already_decided
                            },
                        )
                        reload(conversationId)
                    }
                    404 -> {
                        _messages.emit(R.string.chat_action_already_decided)
                        reload(conversationId)
                    }
                    else -> {
                        report(e)
                        _messages.emit(R.string.chat_action_failed)
                    }
                }
            } finally {
                _state.update { it.copy(deciding = it.deciding - actionId) }
            }
        }
    }

    /**
     * Asks the server to stop the active run. A run still stopping is followed until it reports
     * its end; one the answer already shows as ended is read back, since following stops with it.
     */
    fun stop() {
        val state = _state.value
        val conversationId = state.openId ?: return
        val run = state.thread?.activeRun ?: return
        if (state.stopping) return
        _state.update { it.copy(stopping = true) }
        viewModelScope.launch {
            try {
                val result = chatRepo.cancel(run.id)
                updateThread(conversationId) { ChatFolder.withRun(it, result) }
                if (ChatStatus.isActiveRun(result.status)) {
                    reconnectIfPolling()
                } else {
                    _state.update { it.copy(stopping = false) }
                    refresh(ChatRefreshPlan.of(result.changed, result.changes))
                    reload(conversationId)
                }
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                val status = (e as? ApiException)?.statusCode
                if (status == 409 || status == 404) {
                    reload(conversationId)
                } else {
                    report(e)
                    _state.update { it.copy(stopping = false) }
                    _messages.emit(R.string.chat_stop_failed)
                }
            }
        }
    }

    /** A poll can wait 30 s while a confirmation is open; after a decision the answer should not. */
    private fun reconnectIfPolling() {
        if (_state.value.connection == ChatConnection.POLLING) followGeneration.update { it + 1 }
    }

    private suspend fun follow(id: String) {
        _state.update { it.copy(followFailed = false) }
        try {
            chatRepo
                .follow(id, { currentThread(id)?.lastSeq ?: 0 }) { currentThread(id)?.waiting?.isNotEmpty() == true }
                .collect { onFeed(id, it) }
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            _state.update { if (it.openId == id) it.copy(followFailed = true) else it }
            when {
                e.isGone() -> conversationGone(id)
                e is UnauthorizedException || (e as? ApiException)?.statusCode == 401 -> _messages.emit(R.string.chat_signed_out)
                else -> report(e)
            }
        } finally {
            _state.update { if (it.openId == id) it.copy(connection = null) else it }
        }
    }

    private fun onFeed(
        id: String,
        item: ChatFeedItem,
    ) {
        when (item) {
            is ChatFeedItem.Event -> applyEvent(id, item.event)
            is ChatFeedItem.Malformed -> {
                errorReporter.captureException(item.cause)
                updateThread(id) { ChatFolder.skip(it, item.seq) }
                viewModelScope.launch { reload(id) }
            }
            is ChatFeedItem.Polled -> updateThread(id) { ChatFolder.polled(it, item.activeRun) }
            is ChatFeedItem.Connection -> _state.update { if (it.openId == id) it.copy(connection = item.state) else it }
        }
    }

    private fun applyEvent(
        id: String,
        event: ChatEvent,
    ) {
        val before = currentThread(id) ?: return
        val after = ChatFolder.apply(before, event)
        if (after === before) return
        updateThread(id) { after }
        when (event.type) {
            ChatEventType.MESSAGE_CREATED -> {
                event.message?.id?.let { outbox.remove(listOf(it)) }
                // A queued message starts with its run.
                if (event.run != null) chatRepo.noteActiveRun(id, after.activeRun)
            }
            ChatEventType.MESSAGE_QUEUED -> event.queued?.let { outbox.remove(listOf(it.id)) }
            ChatEventType.RUN_STARTED, ChatEventType.RUN_RESUMED -> chatRepo.noteActiveRun(id, after.activeRun)
            ChatEventType.TOOL_FINISHED -> refresh(ChatRefreshPlan.of(event.changed, event.changes))
            ChatEventType.RUN_FINISHED -> {
                // Everything the run changed, even what its tool calls refreshed already: a
                // later write can have touched the same day again.
                refresh(ChatRefreshPlan.of(event.changed ?: event.run?.changed, event.changes ?: event.run?.changes))
                _state.update { it.copy(stopping = false) }
                chatRepo.noteActiveRun(id, after.activeRun)
                viewModelScope.launch { chatRepo.keepThread(after) }
                // Written while the assistant answered, for a server that takes one at a time.
                if (outbox.current().any { it.conversationId == id && it.phase == OutboxPhase.WAITING }) outbox.retryNow()
                viewModelScope.launch { refreshConversationsQuietly() }
            }
        }
    }

    private fun refresh(plan: ChatRefreshPlan) = refresher.request(plan, viewedDay.current())

    /** Reads the chat; the copy of the last time is shown when the answer takes long or does not come. */
    private suspend fun load(id: String) =
        coroutineScope {
            val slow =
                launch {
                    delay(COPY_AFTER_MS)
                    showSaved(id)
                }
            reload(id)
            slow.cancel()
        }

    private suspend fun showSaved(id: String) {
        val saved = if (currentThread(id) == null) chatRepo.savedThread(id) else null
        _state.update { state ->
            if (state.openId != id || state.isNew || state.stale != null) return@update state
            state.copy(
                thread = state.thread ?: saved ?: ChatThread(id),
                loadingThread = false,
                stale = if (state.thread == null && saved == null) StaleThread.NO_COPY else StaleThread.COPY,
            )
        }
        takeArriving(id)
    }

    private suspend fun reload(id: String) {
        if (currentThread(id) == null) _state.update { it.copy(loadingThread = true, threadFailed = false) }
        try {
            val detail = chatRepo.conversation(id)
            applyDetail(id, detail)
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            if (e.isOutage()) showSaved(id)
            _state.update { it.copy(loadingThread = false, threadFailed = currentThread(id) == null) }
            if (e.isGone()) conversationGone(id) else report(e)
        }
    }

    private fun applyDetail(
        id: String,
        detail: ChatConversationDetailResponse,
    ) {
        if (_state.value.openId != id) return
        val old = currentThread(id)
        val known = _state.value.stale != StaleThread.NO_COPY
        val fresh = ChatFolder.reseed(old, detail)
        // Runs that ended while nothing followed them (the app was in the background) never
        // delivered their run_finished here; what they changed is in their tool parts.
        if (old != null && known && fresh !== old) {
            (fresh.finishedRunIds - old.finishedRunIds).forEach { refresh(ChatRefreshPlan.ofRun(fresh.messages, it)) }
        }
        _state.update { state ->
            state.copy(
                thread = fresh,
                loadingThread = false,
                threadFailed = false,
                stale = null,
                stopping = state.stopping && fresh.activeRun != null && fresh.activeRun?.id == old?.activeRun?.id,
            )
        }
        viewModelScope.launch { chatRepo.keepThread(fresh) }
        val onServer = fresh.messages.mapTo(mutableSetOf()) { it.id }.apply { fresh.queued.forEach { add(it.id) } }
        outbox.remove(
            outbox
                .current()
                .map { it.id }
                .filter { it in onServer },
        )
        takeArriving(id)
    }

    private suspend fun conversationGone(id: String) {
        // Deleted elsewhere while messages wait for it here: they start it again.
        if (outbox.current().any { it.conversationId == id && it.accepted == null }) {
            _state.update { if (it.openId == id) it.copy(thread = ChatThread(id), threadFailed = false, stale = null) else it }
            return
        }
        savedStateHandle.remove<String>(draftKey(id))
        if (_state.value.openId == id) {
            close()
            _messages.emit(R.string.chat_conversation_gone)
        }
    }

    private fun currentThread(id: String): ChatThread? = _state.value.thread?.takeIf { it.conversationId == id }

    private fun updateThread(
        id: String,
        transform: (ChatThread) -> ChatThread,
    ) {
        _state.update { state ->
            val thread = state.thread?.takeIf { it.conversationId == id } ?: return@update state
            state.copy(thread = transform(thread))
        }
    }

    private fun Exception.isGone(): Boolean = this is ApiException && statusCode == 404

    /** Network trouble and refusals the user is told about are expected and only leave a breadcrumb. */
    private fun report(e: Exception) {
        val expected =
            e is UnauthorizedException ||
                (e is ApiException && e.statusCode in 400..499) ||
                (e !is ApiException && generateSequence<Throwable>(e) { it.cause }.any { it is java.io.IOException })
        if (expected) {
            errorReporter.addBreadcrumb("Assistant chat request failed: ${e.message.orEmpty().take(120)}", CATEGORY)
        } else {
            errorReporter.captureException(e)
        }
    }

    private fun draftKey(id: String) = "$KEY_DRAFT_PREFIX$id"

    companion object {
        const val MAX_TEXT_CHARS = 4000
        const val MAX_TITLE_CHARS = 120
        const val MAX_PHOTOS_PER_MESSAGE = 5
        const val MAX_PHOTOS_PER_CONVERSATION = 20
        const val MAX_QUEUED_MESSAGES = 10

        /** A copy is better than a spinner, but the real chat mostly arrives sooner. */
        private const val COPY_AFTER_MS = 3_000L
        private const val ARRIVED_LIMIT_MS = 5_000L
        private const val KEY_OPEN = "chat_open_conversation"
        private const val KEY_OPEN_NEW = "chat_open_is_new"
        private const val KEY_DRAFT_PREFIX = "chat_draft_"
        private const val CATEGORY = "assistant-chat"
    }
}
