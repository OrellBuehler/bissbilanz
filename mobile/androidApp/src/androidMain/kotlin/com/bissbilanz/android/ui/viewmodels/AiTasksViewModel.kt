package com.bissbilanz.android.ui.viewmodels

import androidx.annotation.StringRes
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.aitasks.AiTaskOutbox
import com.bissbilanz.android.aitasks.AiTaskReplyAlerts
import com.bissbilanz.android.aitasks.WaitingMeal
import com.bissbilanz.android.aitasks.WaitingReply
import com.bissbilanz.android.outbox.OutboxRefusal
import com.bissbilanz.android.outbox.OutboxResult
import com.bissbilanz.android.outbox.isOutage
import com.bissbilanz.android.outbox.retryThroughOutage
import com.bissbilanz.api.generated.model.AiTask
import com.bissbilanz.repository.AiTaskRepository
import com.bissbilanz.sync.ConnectivityProvider
import com.bissbilanz.util.AI_TASK_REPLY_MAX_CHARS
import com.bissbilanz.util.ReplyBlock
import com.bissbilanz.util.hasActiveClaudeWork
import com.bissbilanz.util.unreadReplies
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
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
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex

enum class ReplyFailure(
    @StringRes val message: Int,
) {
    INVALID(R.string.ai_tasks_reply_invalid),
    UNKNOWN(R.string.ai_tasks_reply_error),
}

@StringRes
fun ReplyBlock.message(): Int =
    when (this) {
        ReplyBlock.NOT_PROCESSED_BY_SERVER -> R.string.ai_tasks_reply_blocked_not_server
        ReplyBlock.NOT_COMPLETED -> R.string.ai_tasks_reply_blocked_not_completed
        ReplyBlock.CORRECTION_IN_FLIGHT -> R.string.ai_tasks_reply_blocked_in_flight
        ReplyBlock.REPLY_LIMIT_REACHED -> R.string.ai_tasks_reply_blocked_limit
        ReplyBlock.FAILED_TOO_OFTEN -> R.string.ai_tasks_reply_blocked_failing
        ReplyBlock.PROCESSOR_UNAVAILABLE -> R.string.ai_tasks_reply_blocked_unavailable
        ReplyBlock.BUDGET_EXHAUSTED -> R.string.ai_tasks_reply_blocked_budget
        ReplyBlock.RATE_LIMITED -> R.string.ai_tasks_reply_blocked_rate
        ReplyBlock.OTHER -> R.string.ai_tasks_reply_blocked_other
    }

/** Why a reply that waits here was refused. */
@StringRes
fun WaitingReply.refusalMessage(): Int? =
    when (refusal) {
        null -> null
        AiTaskOutbox.INVALID -> R.string.ai_tasks_reply_invalid
        AiTaskOutbox.GONE -> R.string.ai_tasks_reply_task_gone
        AiTaskOutbox.FAILED -> R.string.ai_tasks_reply_error
        else -> ReplyBlock.of(refusal).message()
    }

data class ReplyDraft(
    val text: String = "",
    val sending: Boolean = false,
    val failure: ReplyFailure? = null,
) {
    val canSend: Boolean
        get() {
            val trimmed = text.trim()
            return !sending && trimmed.isNotEmpty() && trimmed.length <= AI_TASK_REPLY_MAX_CHARS
        }
}

class AiTasksViewModel(
    private val aiTaskRepo: AiTaskRepository,
    private val outbox: AiTaskOutbox,
    private val errorReporter: ErrorReporter,
    private val connectivity: ConnectivityProvider,
    private val replyAlerts: AiTaskReplyAlerts,
    private val savedStateHandle: SavedStateHandle,
) : ViewModel() {
    enum class Filter(
        @StringRes val emptyMessage: Int,
    ) {
        OPEN(R.string.ai_tasks_empty_open),
        COMPLETED(R.string.ai_tasks_empty_completed),
        DISMISSED(R.string.ai_tasks_empty_dismissed),
        ;

        fun matches(task: AiTask): Boolean =
            when (this) {
                OPEN -> task.status == AiTask.Status.pending
                COMPLETED -> task.status == AiTask.Status.completed
                DISMISSED -> task.status == AiTask.Status.dismissed
            }
    }

    // Backed by SavedStateHandle so the chosen tab survives process death.
    val filter: StateFlow<Filter> =
        savedStateHandle
            .getStateFlow(KEY_FILTER, Filter.OPEN.name)
            .map { runCatching { Filter.valueOf(it) }.getOrDefault(Filter.OPEN) }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), Filter.OPEN)

    val visibleTasks: StateFlow<List<AiTask>> =
        combine(outbox.tasks, filter) { tasks, active -> tasks.filter { active.matches(it) } }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    /** Meals the server does not have yet, shown only on the Open tab like their iOS counterpart. */
    val waitingMeals: StateFlow<List<WaitingMeal>> =
        combine(outbox.meals, filter) { meals, active -> if (active == Filter.OPEN) meals else emptyList() }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    /** Replies the server does not have yet, by task. */
    val waitingReplies: StateFlow<Map<String, WaitingReply>> =
        outbox.replies.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyMap())

    /** Tasks shown with a change the server does not have yet. */
    val changedTaskIds: StateFlow<Set<String>> =
        outbox.changed.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptySet())

    fun retryMeal(id: String) = outbox.retry(id)

    fun discardMeal(id: String) = outbox.discard(id)

    private val _isLoading = MutableStateFlow(true)
    val isLoading: StateFlow<Boolean> = _isLoading.asStateFlow()

    fun selectFilter(value: Filter) {
        savedStateHandle[KEY_FILTER] = value.name
        savedStateHandle[KEY_FILTER_CHOSEN] = true
    }

    private val _loadFailed = MutableStateFlow(false)
    val loadFailed: StateFlow<Boolean> = _loadFailed.asStateFlow()

    private val _showsCopy = MutableStateFlow(false)

    /** The server cannot be reached, and the list is the one of the last time. */
    val showsCopy: StateFlow<Boolean> = _showsCopy.asStateFlow()

    // As a bottom bar tab the list keeps this ViewModel while the user is on other tabs,
    // so what opening it does has to run per visit, not once per ViewModel.
    private var away = true

    /**
     * The list came on screen: pull, pick the filter, then clear the unread badge because the
     * user is looking at it. A configuration change is not a new visit (the screen does not
     * call [onHidden] for one), so it keeps the list, its scroll and the composer. Only the
     * first visit shows the spinner.
     */
    fun onShown() {
        if (!away) return
        away = false
        viewModelScope.launch {
            _loadFailed.value = false
            aiTaskRepo.showSaved()
            if (aiTaskRepo.tasks.value.isNotEmpty()) _isLoading.value = false
            try {
                aiTaskRepo.refresh()
                _showsCopy.value = false
                // Show the filter holding what the user came here for. Opening from a
                // dismissal notification would otherwise land on Open, which by
                // definition cannot contain the task they just tapped. A filter the user
                // picked during this visit wins; a separate key marks it, because
                // getStateFlow already stored the default under KEY_FILTER.
                if (savedStateHandle.get<Boolean>(KEY_FILTER_CHOSEN) != true) {
                    savedStateHandle[KEY_FILTER] =
                        when {
                            aiTaskRepo.unreadCount() > 0 -> Filter.DISMISSED.name
                            aiTaskRepo.unreadReplyCount() > 0 -> Filter.COMPLETED.name
                            else -> Filter.OPEN.name
                        }
                }
                aiTaskRepo.acknowledgeAll()
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                onLoadFailed(e)
            }
            _isLoading.value = false
        }
    }

    private fun onLoadFailed(e: Exception) {
        if (!e.isOutage()) errorReporter.captureException(e)
        if (e.isOutage() && aiTaskRepo.tasks.value.isNotEmpty()) _showsCopy.value = true else _loadFailed.value = true
    }

    /**
     * The user left the list: another tab, another screen, or the app went to the background.
     * The next [onShown] is a new visit, which starts from what is unread (or Open) again; a
     * filter picked during this one, by the user or for them, does not carry over.
     */
    fun onHidden() {
        away = true
        savedStateHandle[KEY_FILTER_CHOSEN] = false
    }

    /** Suspends so pull-to-refresh keeps its spinner up until the pull actually ends. */
    suspend fun refresh() {
        _loadFailed.value = false
        try {
            aiTaskRepo.refresh()
            _showsCopy.value = false
            aiTaskRepo.acknowledgeAll()
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            onLoadFailed(e)
        }
    }

    /**
     * While any pending task is queued, running or retrying on Claude's side, or a correction
     * of a completed one is, re-reads the list every [POLL_INTERVAL_MS] as long as the device
     * is online. Runs until cancelled; the screen launches it only while visible, and a second
     * call while one runs returns at once. A failed read is already reported by the repository;
     * the next tick retries.
     */
    suspend fun pollWhileClaudeWorks() {
        if (!pollLock.tryLock()) return
        try {
            combine(aiTaskRepo.tasks.map { it.hasActiveClaudeWork() }, connectivity.isOnline) { active, online ->
                active && online
            }.distinctUntilChanged()
                .collectLatest { active ->
                    while (active) {
                        delay(POLL_INTERVAL_MS)
                        try {
                            aiTaskRepo.refresh()
                            aiTaskRepo.acknowledgeAll(quiet = true)
                        } catch (e: Exception) {
                            if (e is kotlinx.coroutines.CancellationException) throw e
                            // The repository already reported the failure; the next tick retries.
                        }
                    }
                }
        } finally {
            pollLock.unlock()
        }
    }

    private val pollLock = Mutex()

    suspend fun whileScreenVisible() =
        replyAlerts.whileListVisible {
            coroutineScope {
                launch {
                    _showsCopy.collectLatest { copy ->
                        if (copy) retryThroughOutage(connectivity.isOnline, _showsCopy::value) { refresh() }
                    }
                }
                launch { pollWhileClaudeWorks() }
                awaitCancellation()
            }
        }

    private val _newReplyIds = MutableStateFlow<Set<String>>(emptySet())

    val newReplyIds: StateFlow<Set<String>> = _newReplyIds.asStateFlow()

    private val shownReplyIds = mutableSetOf<String>()

    suspend fun markDisplayedRepliesRead(displayedMessageIds: Flow<Set<String>>) =
        coroutineScope {
            launch {
                displayedMessageIds.collect { ids ->
                    val fresh = ids - shownReplyIds
                    if (fresh.isNotEmpty()) {
                        shownReplyIds += fresh
                        replyAlerts.shown(fresh)
                    }
                }
            }
            combine(displayedMessageIds, aiTaskRepo.tasks) { displayed, tasks ->
                tasks.flatMapTo(mutableSetOf()) { task -> task.unreadReplies().map { it.id }.filter { it in displayed } }
            }.distinctUntilChanged()
                .collectLatest { ids ->
                    if (ids.isEmpty()) return@collectLatest
                    _newReplyIds.update { it + ids }
                    var quiet = false
                    while (true) {
                        connectivity.isOnline.first { it }
                        if (aiTaskRepo.markRepliesRead(ids, quiet)) break
                        quiet = true
                        delay(POLL_INTERVAL_MS)
                    }
                }
        }

    private val _replyDrafts = MutableStateFlow<Map<String, ReplyDraft>>(emptyMap())

    val replyDrafts: StateFlow<Map<String, ReplyDraft>> = _replyDrafts.asStateFlow()

    fun updateReplyText(
        taskId: String,
        text: String,
    ) {
        updateDraft(taskId) { if (sending) this else copy(text = text, failure = null) }
    }

    /** Without the server the reply waits on the device, shown in the thread; a refused one stays in the field. */
    fun sendReply(taskId: String) {
        val draft = _replyDrafts.value[taskId]?.takeIf { it.canSend } ?: return
        updateDraft(taskId) { copy(sending = true, failure = null) }
        viewModelScope.launch {
            val (result, refusal) = outbox.reply(taskId, draft.text.trim())
            if (result != OutboxResult.REFUSED || refusal?.code == AiTaskOutbox.GONE) {
                _replyDrafts.update { it - taskId }
                if (refusal != null) _messages.emit(R.string.ai_tasks_reply_task_gone)
                return@launch
            }
            val failure =
                when (refusal?.code) {
                    AiTaskOutbox.INVALID -> ReplyFailure.INVALID
                    AiTaskOutbox.FAILED -> ReplyFailure.UNKNOWN
                    else -> null
                }
            updateDraft(taskId) { copy(sending = false, failure = failure) }
            if (failure == null) _messages.emit(ReplyBlock.of(refusal?.code).message())
        }
    }

    /** Takes a reply that waits back into the field, before what is written there. */
    fun editReply(taskId: String) {
        val reply = waitingReplies.value[taskId] ?: return
        if (!outbox.takeBack(reply.id)) return
        updateDraft(taskId) { copy(text = listOf(reply.text, text).filter { it.isNotBlank() }.joinToString("\n")) }
    }

    private fun updateDraft(
        taskId: String,
        transform: ReplyDraft.() -> ReplyDraft,
    ) {
        _replyDrafts.update { drafts -> drafts + (taskId to (drafts[taskId] ?: ReplyDraft()).transform()) }
    }

    fun delete(id: String) {
        viewModelScope.launch {
            announce(outbox.delete(id), sent = null, conflict = R.string.ai_task_change_conflict, failed = R.string.ai_task_save_failed)
        }
    }

    private suspend fun announce(
        answer: Pair<OutboxResult, OutboxRefusal?>,
        @StringRes sent: Int?,
        @StringRes conflict: Int,
        @StringRes failed: Int,
    ) {
        val message =
            when (answer.first) {
                OutboxResult.SENT -> sent
                OutboxResult.WAITING -> R.string.outbox_change_kept
                OutboxResult.REFUSED -> if (answer.second?.code == AiTaskOutbox.CONFLICT) conflict else failed
            }
        message?.let { _messages.emit(it) }
    }

    private val _busyTaskId = MutableStateFlow<String?>(null)

    /** The task whose proposal is being logged or discarded; its buttons are disabled meanwhile. */
    val busyTaskId: StateFlow<String?> = _busyTaskId.asStateFlow()

    private val _messages = MutableSharedFlow<Int>(extraBufferCapacity = 1)

    /** One-shot snackbar messages as string resource ids, resolved by the screen. */
    val messages: SharedFlow<Int> = _messages.asSharedFlow()

    /**
     * Logs exactly the given [itemIds] of a Claude proposal. A refusal keeps the card and the
     * caller's selection; a conflict means the proposal is gone, and the list has been re-read.
     */
    fun acceptProposal(
        taskId: String,
        itemIds: List<String>,
    ) = resolveProposal(taskId, sent = R.string.ai_tasks_proposal_logged, failed = R.string.ai_tasks_proposal_accept_failed) {
        outbox.accept(taskId, itemIds)
    }

    fun discardProposal(taskId: String) =
        resolveProposal(taskId, sent = null, failed = R.string.ai_task_save_failed) { outbox.dismiss(taskId) }

    private fun resolveProposal(
        taskId: String,
        @StringRes sent: Int?,
        @StringRes failed: Int,
        resolve: suspend () -> Pair<OutboxResult, OutboxRefusal?>,
    ) {
        if (_busyTaskId.value != null) return
        _busyTaskId.value = taskId
        viewModelScope.launch {
            try {
                announce(resolve(), sent, conflict = R.string.ai_tasks_proposal_accept_conflict, failed = failed)
            } finally {
                _busyTaskId.value = null
            }
        }
    }

    companion object {
        private const val KEY_FILTER = "ai_tasks_filter"
        private const val KEY_FILTER_CHOSEN = "ai_tasks_filter_chosen"
        const val POLL_INTERVAL_MS = 10_000L
    }
}
