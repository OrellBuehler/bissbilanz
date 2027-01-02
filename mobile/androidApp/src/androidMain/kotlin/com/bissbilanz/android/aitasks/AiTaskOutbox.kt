package com.bissbilanz.android.aitasks

import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.outbox.AiMealPayload
import com.bissbilanz.android.outbox.AiReplyPayload
import com.bissbilanz.android.outbox.AiTaskChange
import com.bissbilanz.android.outbox.AiTaskChangePayload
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
import com.bissbilanz.api.errorCode
import com.bissbilanz.api.generated.model.AiTask
import com.bissbilanz.api.generated.model.AiTaskCreate
import com.bissbilanz.api.generated.model.AiTaskUpdate
import com.bissbilanz.api.isReplyBlocked
import com.bissbilanz.repository.AiTaskRepository
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.util.AiTaskField
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.datetime.TimeZone
import kotlinx.datetime.toLocalDateTime
import java.util.UUID
import kotlin.time.Instant

/** A meal for the assistant the server does not have yet. */
data class WaitingMeal(
    val id: String,
    val description: String?,
    val photos: List<DevicePhoto>,
    val phase: OutboxPhase,
)

/** A reply to Claude the server does not have yet. */
data class WaitingReply(
    val id: String,
    val text: String,
    val phase: OutboxPhase,
    /** Why it was refused, as one of [AiTaskOutbox]'s codes or the server's. */
    val refusal: String? = null,
)

/**
 * Meals, replies and changes to tasks on their way to the server, through the app's [Outbox]:
 * without the server they wait on the device, photos included, and go out by themselves later.
 */
class AiTaskOutbox(
    private val outbox: Outbox,
    private val repo: AiTaskRepository,
    private val entryRepo: EntryRepository,
    private val replyAlerts: AiTaskReplyAlerts,
    private val alerts: OutboxAlerts,
    private val errorReporter: ErrorReporter,
    private val scope: CoroutineScope,
    private val now: () -> Long = System::currentTimeMillis,
) : OutboxSender {
    init {
        outbox.handle(this)
    }

    val meals: Flow<List<WaitingMeal>> =
        outbox.items
            .map { items ->
                items.mapNotNull { item ->
                    (item.payload as? AiMealPayload)?.let { WaitingMeal(item.id, it.description, outbox.photosOf(it), item.phase) }
                }
            }.distinctUntilChanged()

    /** By task; there is one at a time, as the server takes them. */
    val replies: Flow<Map<String, WaitingReply>> =
        outbox.items
            .map { items ->
                items
                    .filterNot { it.awaited }
                    .mapNotNull { item ->
                        (item.payload as? AiReplyPayload)?.let {
                            it.taskId to WaitingReply(item.id, it.text, item.phase, item.refusal?.code)
                        }
                    }.toMap()
            }.distinctUntilChanged()

    /** The tasks as they will be once the changes made here are through, which the user already sees. */
    val tasks: Flow<List<AiTask>> = combine(repo.tasks, outbox.items, ::withChanges).distinctUntilChanged()

    /** Tasks with a change that waits for the server. */
    val changed: Flow<Set<String>> =
        outbox.items
            .map { items ->
                items.mapNotNullTo(mutableSetOf()) { item ->
                    (item.payload as? AiTaskChangePayload)?.taskId?.takeIf { !item.awaited && item.refusal == null }
                }
            }.distinctUntilChanged()

    /** Whether it is on its way; otherwise it waits until the server can be reached. */
    fun sendMeal(
        date: String,
        description: String?,
        mealType: String?,
        eatenAt: String?,
        photos: List<ByteArray>,
    ): Boolean {
        val id = UUID.randomUUID().toString()
        val kept = photos.map { DevicePhoto(UUID.randomUUID().toString(), it) }
        outbox.submit(LANE, AiMealPayload(date, description, mealType, eatenAt, kept.map { it.id }), kept, id)
        return outbox.find(id)?.phase != OutboxPhase.WAITING
    }

    suspend fun reply(
        taskId: String,
        text: String,
    ): Pair<OutboxResult, OutboxRefusal?> = outbox.submitAndAwait(LANE, AiReplyPayload(taskId, text))

    suspend fun accept(
        taskId: String,
        itemIds: List<String>,
    ) = change(taskId, AiTaskChange.Accept(itemIds))

    suspend fun dismiss(taskId: String) = change(taskId, AiTaskChange.Dismiss)

    suspend fun delete(taskId: String) = change(taskId, AiTaskChange.Delete)

    /** [update] is compared with the task as shown here, so it comes on top of an edit that still waits. */
    suspend fun edit(
        taskId: String,
        update: AiTaskUpdate,
        clearedKeys: List<String>,
        keptPhotoUrls: List<String>,
        photos: List<ByteArray>,
    ): Pair<OutboxResult, OutboxRefusal?> {
        // The photos of an edit that waits exist nowhere else yet: a new list of photos keeps them.
        val earlier = if (photos.isEmpty() && update.photoUrls == null) emptyList() else photosOfWaitingEdits(taskId)
        val added = (earlier + photos).map { DevicePhoto(UUID.randomUUID().toString(), it) }
        return change(taskId, AiTaskChange.Edit(update, clearedKeys, keptPhotoUrls), added)
    }

    private fun photosOfWaitingEdits(taskId: String): List<ByteArray> =
        outbox.items.value
            .mapNotNull { it.payload as? AiTaskChangePayload }
            .filter { it.taskId == taskId }
            .lastOrNull { it.photos.isNotEmpty() }
            ?.let(outbox::photosOf)
            .orEmpty()
            .map { it.jpeg }

    private suspend fun change(
        taskId: String,
        change: AiTaskChange,
        photos: List<DevicePhoto> = emptyList(),
    ): Pair<OutboxResult, OutboxRefusal?> {
        val answer = outbox.submitAndAwait(LANE, AiTaskChangePayload(taskId, change, photos.map { it.id }), photos)
        if (answer.second?.code == CONFLICT) refreshTasks()
        return answer
    }

    fun retry(id: String) = outbox.retry(id)

    fun discard(id: String) = outbox.remove(listOf(id))

    /** [discard], unless it is on its way right now. */
    fun takeBack(id: String): Boolean {
        if (outbox.find(id)?.phase.let { it == null || it == OutboxPhase.SENDING }) return false
        discard(id)
        return true
    }

    override fun sends(payload: OutboxPayload): Boolean =
        payload is AiMealPayload || payload is AiReplyPayload || payload is AiTaskChangePayload

    override suspend fun send(
        item: OutboxItem,
        photos: List<DevicePhoto>,
        keep: suspend (OutboxPayload) -> Unit,
    ): () -> Unit {
        when (val payload = item.payload) {
            is AiMealPayload -> {
                val urls = repo.photoNames(photos, payload.uploaded, now()) { keep(payload.copy(uploaded = it)) }
                repo.create(
                    AiTaskCreate(
                        date = payload.date,
                        description = payload.description,
                        photoUrls = urls.ifEmpty { null },
                        mealType = payload.mealType,
                        eatenAt = payload.eatenAt ?: capturedAt(item, payload),
                        source = AiTaskCreate.Source.android,
                    ),
                    item.key,
                )
                return {}
            }
            is AiReplyPayload -> {
                repo.reply(payload.taskId, payload.text, item.key)
                return { replyAlerts.scheduleCheck() }
            }
            is AiTaskChangePayload -> return send(item.key, payload, photos, keep)
            else -> error("Not for the assistant's tasks: $payload")
        }
    }

    private suspend fun send(
        key: String,
        payload: AiTaskChangePayload,
        photos: List<DevicePhoto>,
        keep: suspend (OutboxPayload) -> Unit,
    ): () -> Unit {
        when (val change = payload.change) {
            AiTaskChange.Delete -> repo.delete(payload.taskId, key)
            AiTaskChange.Dismiss -> repo.dismiss(payload.taskId, key)
            is AiTaskChange.Accept -> {
                val date = repo.acceptProposal(payload.taskId, change.itemIds, key).date
                return { inBackground { entryRepo.refresh(date) } }
            }
            is AiTaskChange.Edit -> {
                val urls = repo.photoNames(photos, payload.uploaded, now()) { keep(payload.copy(uploaded = it)) }
                val update = if (urls.isEmpty()) change.update else change.update.copy(photoUrls = change.keptPhotoUrls + urls)
                repo.update(payload.taskId, update, change.clearedKeys, key)
            }
        }
        return {}
    }

    /** Without a time the server takes the moment a meal of today arrives, which is wrong for one that waited. */
    private fun capturedAt(
        item: OutboxItem,
        payload: AiMealPayload,
    ): String? {
        if (now() - item.createdAt <= LATE_MS) return null
        val captured = Instant.fromEpochMilliseconds(item.createdAt)
        val day = captured.toLocalDateTime(TimeZone.currentSystemDefault()).date
        return captured.toString().takeIf { payload.date == day.toString() }
    }

    override fun refusalOf(
        payload: OutboxPayload,
        error: Exception,
        last: Boolean,
    ): OutboxRefusal? {
        val answer = error as? ApiException
        // A reply limit is a 429 with a code of its own, and it does not lift in a minute.
        if (payload is AiReplyPayload && answer?.isReplyBlocked() == true) answer.errorCode()?.let { return OutboxRefusal(it) }
        if (error.isOutage()) return null
        val status = answer?.statusCode?.takeIf { it in 400..499 }
        return when {
            status == null -> OutboxRefusal(FAILED).takeIf { last }
            payload is AiReplyPayload && status == 404 -> OutboxRefusal(GONE)
            payload is AiTaskChangePayload && (status == 409 || status == 404) -> OutboxRefusal(CONFLICT)
            payload is AiTaskChangePayload && payload.change is AiTaskChange.Accept && status == 400 ->
                OutboxRefusal(CONFLICT, expected = true)
            status == 400 -> OutboxRefusal(INVALID)
            else -> OutboxRefusal(FAILED)
        }
    }

    override fun refusedLate(item: OutboxItem) {
        when (val payload = item.payload) {
            is AiMealPayload -> alerts.mealRefused(payload.description)
            is AiReplyPayload -> alerts.replyRefused(payload.text)
            // The task changed elsewhere meanwhile: that stands, as for an edit of the diary.
            else -> {
                outbox.remove(listOf(item.id))
                inBackground { repo.refresh() }
                alerts.taskChangeRefused()
            }
        }
    }

    private fun inBackground(block: suspend () -> Unit) {
        scope.launch {
            try {
                block()
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                if (!e.isOutage()) errorReporter.captureException(e)
            }
        }
    }

    private suspend fun refreshTasks() {
        try {
            repo.refresh()
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            errorReporter.addBreadcrumb("Task list read after a conflict failed: ${e.message.orEmpty().take(120)}", "ai-task")
        }
    }

    companion object {
        /** The task is not what it was when the change was made. */
        const val CONFLICT = "conflict"
        const val GONE = "gone"
        const val INVALID = "invalid"
        const val FAILED = "failed"
        const val LANE = "ai-tasks"
        private const val LATE_MS = 10 * 60_000L

        internal fun withChanges(
            tasks: List<AiTask>,
            items: List<OutboxItem>,
        ): List<AiTask> {
            val changes =
                items
                    .filter { it.refusal == null && !it.awaited }
                    .mapNotNull { it.payload as? AiTaskChangePayload }
                    .groupBy({ it.taskId }, { it.change })
            if (changes.isEmpty()) return tasks
            return tasks.mapNotNull { task ->
                changes[task.id].orEmpty().fold(task as AiTask?) { current, change -> current?.with(change) }
            }
        }

        private fun AiTask.with(change: AiTaskChange): AiTask? =
            when (change) {
                AiTaskChange.Delete -> null
                AiTaskChange.Dismiss -> copy(status = AiTask.Status.dismissed, acknowledgedAt = updatedAt ?: date)
                is AiTaskChange.Accept -> copy(status = AiTask.Status.completed, claudeProcessing = null)
                is AiTaskChange.Edit ->
                    copy(
                        description = change.pick(AiTaskField.DESCRIPTION, change.update.description, description),
                        date = change.update.date ?: date,
                        mealType = change.pick(AiTaskField.MEAL_TYPE, change.update.mealType, mealType),
                        eatenAt = change.pick(AiTaskField.EATEN_AT, change.update.eatenAt, eatenAt),
                        photoUrls = change.update.photoUrls ?: photoUrls,
                    )
            }

        private fun AiTaskChange.Edit.pick(
            field: AiTaskField,
            changed: String?,
            current: String?,
        ): String? = if (field.jsonKey in clearedKeys) null else changed ?: current
    }
}
