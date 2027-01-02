package com.bissbilanz.repository

import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.ApiException
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.generated.model.AiTask
import com.bissbilanz.api.generated.model.AiTaskCreate
import com.bissbilanz.api.generated.model.AiTaskUpdate
import com.bissbilanz.api.isReplyBlocked
import com.bissbilanz.cache.NoSnapshots
import com.bissbilanz.cache.SnapshotStore
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.util.AI_TASK_ACKNOWLEDGE_MAX_IDS
import com.bissbilanz.util.TaskReply
import com.bissbilanz.util.changedReplies
import com.bissbilanz.util.decodeOrNull
import com.bissbilanz.util.threadMessageIds
import com.bissbilanz.util.unreadReplies
import com.bissbilanz.util.unreadTaskReplies
import com.bissbilanz.util.withRepliesRead
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.Json
import kotlin.concurrent.Volatile

/**
 * AI tasks, held in memory rather than in SQLDelight: a task is only ever resolved elsewhere
 * (the MCP assistant, Claude on the server, or the user's iPhone), so a local mirror could never
 * be authoritative. [snapshots] keeps the list of the last time for showing it without the
 * server; what the user sends meanwhile waits in the app's outbox. In Local mode there are none.
 */
class AiTaskRepository(
    private val api: BissbilanzApi,
    private val errorReporter: ErrorReporter,
    private val appModeManager: AppModeManager,
    private val snapshots: SnapshotStore = NoSnapshots,
) {
    /**
     * Bumped whenever a local accept or edit lands, so a list read that started earlier
     * (and may predate it) is dropped instead of undoing the change.
     */
    @Volatile
    private var mutationGeneration = 0

    private val _tasks = MutableStateFlow<List<AiTask>>(emptyList())
    val tasks: StateFlow<List<AiTask>> = _tasks.asStateFlow()

    /**
     * Fired after a refresh with the dismissals the user has not acknowledged yet.
     * Android turns these into local notifications; suppressing repeats is the
     * caller's job, since acknowledgement only happens when the list is opened.
     */
    var onUnreadDismissals: ((unread: List<AiTask>, knownIds: Set<String>) -> Unit)? = null

    var onUnreadReplies: ((unread: List<TaskReply>) -> Unit)? = null

    var onChangedReplies: (suspend (changed: List<TaskReply>) -> Unit)? = null

    @Volatile
    private var loaded = false

    private val replyAckMutex = Mutex()
    private val acknowledgedReplyIds = mutableSetOf<String>()

    /**
     * Rethrows after reporting so callers can react — the list screen shows a failure
     * instead of an empty "you're all caught up", and the poll worker can retry.
     * Fan-out callers wrap this in their own catch.
     */
    suspend fun refresh() {
        if (appModeManager.isLocal) return
        val changed =
            try {
                read()
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                throw e
            }
        handleChangedReplies(changed)
    }

    private suspend fun read(): List<TaskReply> {
        val generation = mutationGeneration
        val response = api.listAiTasks(limit = 100)
        if (generation != mutationGeneration) return emptyList()
        val previous = if (loaded) _tasks.value else null
        _tasks.value = response.tasks
        loaded = true
        keepList()
        val unread = response.tasks.filter { it.isUnreadDismissal() }
        if (unread.isNotEmpty()) {
            onUnreadDismissals?.invoke(unread, response.tasks.mapTo(mutableSetOf()) { it.id })
        }
        val replies = response.tasks.flatMap { it.unreadTaskReplies() }
        if (replies.isNotEmpty()) onUnreadReplies?.invoke(replies)
        return changedReplies(previous, response.tasks)
    }

    /** Shows the list of the last time until the server answers, or while it cannot be reached. */
    suspend fun showSaved() {
        if (loaded || appModeManager.isLocal) return
        val generation = mutationGeneration
        val saved = snapshots.read(LIST_COPY)?.let { copyJson.decodeOrNull<List<AiTask>>(it) } ?: return
        if (!loaded && generation == mutationGeneration) _tasks.compareAndSet(emptyList(), saved)
    }

    private suspend fun keepList() {
        snapshots.write(LIST_COPY) { if (loaded) copyJson.encodeToString(_tasks.value) else null }
    }

    /** Sign-out and account switches: one account's tasks never show for the next. */
    fun clear() {
        mutationGeneration++
        loaded = false
        _tasks.value = emptyList()
    }

    private suspend fun handleChangedReplies(changed: List<TaskReply>) {
        try {
            onChangedReplies?.invoke(changed)
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
        }
    }

    suspend fun reply(
        id: String,
        text: String,
        idempotencyKey: String,
    ): AiTask {
        val result =
            try {
                api.replyToAiTask(id, text, idempotencyKey)
            } catch (e: ApiException) {
                if (e.isReplyBlocked() || e.statusCode == 404) {
                    try {
                        refresh()
                    } catch (refreshError: Exception) {
                        if (refreshError is kotlinx.coroutines.CancellationException) throw refreshError
                        e.addSuppressed(refreshError)
                    }
                }
                throw e
            }
        mutationGeneration++
        if (!result.replayed) {
            _tasks.update { tasks -> tasks.map { if (it.id == id) result.task else it } }
            keepList()
            return result.task
        }
        val changed =
            try {
                read()
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.addBreadcrumb("List read after a replayed reply failed: ${e.message.orEmpty().take(120)}", "ai-task")
                val snapshotIds = result.task.threadMessageIds()
                _tasks.update { tasks ->
                    tasks.map { if (it.id == id && !it.threadMessageIds().containsAll(snapshotIds)) result.task else it }
                }
                emptyList()
            }
        handleChangedReplies(changed)
        return result.task
    }

    suspend fun markRepliesRead(
        ids: Collection<String>,
        quiet: Boolean = false,
    ): Boolean {
        if (appModeManager.isLocal) return true
        replyAckMutex.withLock {
            val unread = _tasks.value.flatMapTo(mutableSetOf()) { task -> task.unreadReplies().map { it.id } }
            val pending = ids.distinct().filter { it in unread && it !in acknowledgedReplyIds }
            try {
                for (chunk in pending.chunked(AI_TASK_ACKNOWLEDGE_MAX_IDS)) {
                    api.acknowledgeAiTaskReplies(chunk)
                    acknowledgedReplyIds += chunk
                    val read = chunk.toSet()
                    _tasks.update { tasks -> tasks.map { it.withRepliesRead(read) } }
                }
                return true
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                if (!quiet) errorReporter.captureException(e)
                return false
            }
        }
    }

    /**
     * Clears the unread badge for every resolved task. Called when the user opens the
     * list — posting a notification does not count as reading it, which is what lets
     * each device announce the same dismissal once. [quiet] skips the report, for the poll
     * loop that retries on its next tick.
     */
    suspend fun acknowledgeAll(quiet: Boolean = false) {
        if (appModeManager.isLocal) return
        if (_tasks.value.none { it.isUnreadDismissal() }) return
        try {
            api.acknowledgeAiTasks()
            refresh()
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            if (!quiet) errorReporter.captureException(e)
        }
    }

    /** A task that is already gone (deleted on another device) counts as deleted. */
    suspend fun delete(
        id: String,
        idempotencyKey: String? = null,
    ) {
        if (appModeManager.isLocal) return
        try {
            api.deleteAiTask(id, idempotencyKey)
        } catch (e: ApiException) {
            if (e.statusCode != 404) throw e
        }
        mutationGeneration++
        _tasks.value = _tasks.value.filterNot { it.id == id }
        keepList()
    }

    /**
     * Edits a still-open task. [clearedKeys] names the fields (from [com.bissbilanz.util.AiTaskField])
     * the caller is deliberately emptying, e.g. removing the meal type — see
     * [BissbilanzApi.updateAiTask] for why an omitted field cannot do that on its own.
     */
    suspend fun update(
        id: String,
        update: AiTaskUpdate,
        clearedKeys: Collection<String> = emptyList(),
        idempotencyKey: String? = null,
    ): AiTask {
        val updated = api.updateAiTask(id, update, idempotencyKey, clearedKeys = clearedKeys)
        mutationGeneration++
        _tasks.value = _tasks.value.map { if (it.id == id) updated else it }
        keepList()
        return updated
    }

    /** Gives up on a still-open task, the same status change the web list's dismiss button makes. */
    suspend fun dismiss(
        id: String,
        idempotencyKey: String? = null,
    ): AiTask = update(id, AiTaskUpdate(status = AiTaskUpdate.Status.dismissed), idempotencyKey = idempotencyKey)

    /**
     * Logs a Claude proposal and swaps in the resolved task. A 409, 404 or 400 means the proposal is
     * gone (accepted elsewhere, processor switched, or a proposed food was deleted): the
     * list is re-read so the card disappears, then the exception is rethrown for the
     * caller to explain. Any other failure leaves the list untouched.
     */
    suspend fun acceptProposal(
        id: String,
        itemIds: List<String>,
        idempotencyKey: String? = null,
    ): AiTask {
        try {
            val accepted = api.acceptAiTaskProposal(id, itemIds, idempotencyKey)
            mutationGeneration++
            _tasks.value = _tasks.value.map { if (it.id == id) accepted else it }
            keepList()
            return accepted
        } catch (e: ApiException) {
            if (e.statusCode == 409 || e.statusCode == 404 || e.statusCode == 400) {
                try {
                    refresh()
                } catch (refreshError: Exception) {
                    if (refreshError is kotlinx.coroutines.CancellationException) throw refreshError
                    e.addSuppressed(refreshError)
                }
            }
            throw e
        }
    }

    /** Hands a meal over; the same [idempotencyKey] returns the task it already made. */
    suspend fun create(
        task: AiTaskCreate,
        idempotencyKey: String,
    ): AiTask {
        val created = api.createAiTask(task, idempotencyKey)
        mutationGeneration++
        _tasks.update { tasks -> listOf(created) + tasks.filter { it.id != created.id } }
        keepList()
        return created
    }

    /** Uploads new photos for an edit, ahead of [update] — mirrors how a new task's photos go up first. */
    suspend fun uploadPhotos(photos: List<Pair<String, ByteArray>>): List<String> = api.uploadAiTaskPhotos(photos)

    fun unreadCount(): Int = _tasks.value.count { it.isUnreadDismissal() }

    fun unreadReplyCount(): Int = _tasks.value.sumOf { it.unreadReplies().size }

    private companion object {
        const val LIST_COPY = "ai-tasks"
        val copyJson = Json { ignoreUnknownKeys = true }
    }
}

fun AiTask.isUnreadDismissal(): Boolean = status == AiTask.Status.dismissed && acknowledgedAt == null
