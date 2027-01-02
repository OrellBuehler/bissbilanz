package com.bissbilanz.android.outbox

import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.ApiException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.joinAll
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

enum class OutboxResult {
    SENT,

    /** Kept on the device; it goes out by itself. */
    WAITING,
    REFUSED,
}

/**
 * What the user sent to the assistant and the server does not have yet: chat messages, meals,
 * replies and changes to tasks. Every item is stored on the device before it goes out and stays
 * until the server took it, through an outage of any length and the end of the app. The sync
 * queue goes first, so the assistant sees the diary the user wrote about.
 */
class Outbox(
    private val store: OutboxStore,
    private val isOnline: StateFlow<Boolean>,
    /** Uploads what waits in the sync queue, for at most the given milliseconds. */
    private val syncFirst: suspend (Long) -> Unit,
    /** Whether the server is up, so that a request it keeps failing is to blame itself. */
    private val serverAnswers: suspend () -> Boolean,
    private val errorReporter: ErrorReporter,
    private val scope: CoroutineScope,
    private val io: CoroutineDispatcher = Dispatchers.IO,
    private val now: () -> Long = System::currentTimeMillis,
    /** Something has to go out, perhaps after the app was closed. */
    private val onPending: () -> Unit = {},
) {
    private val _items = MutableStateFlow<List<OutboxItem>>(emptyList())

    /** Oldest first. */
    val items: StateFlow<List<OutboxItem>> = _items.asStateFlow()

    private val senders = mutableListOf<OutboxSender>()
    private val photos = ConcurrentHashMap<String, DevicePhoto>()
    private val loaded = CompletableDeferred<Unit>()
    private val storing = Mutex()
    private val lanes = mutableMapOf<String, Job>()
    private var timer: Job? = null

    fun handle(sender: OutboxSender) {
        senders += sender
    }

    /** Loads what earlier runs of the app left and sends it, now and whenever the connection is back. */
    fun start() {
        scope.launch {
            val stored = load()
            update { list -> stored + list.filter { item -> stored.none { it.id == item.id } } }
            loaded.complete(Unit)
            if (stored.any { it.refusal == null }) onPending()
            isOnline.collect { online ->
                update { it }
                if (online) retryNow()
            }
        }
    }

    private suspend fun load(): List<OutboxItem> =
        try {
            withContext(io) {
                store.readAll().onEach { item ->
                    item.payload.photos.forEach { id ->
                        store.photo(id).takeIf { it.exists() }?.let { photos.putIfAbsent(id, DevicePhoto(id, it)) }
                    }
                }
            }
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            errorReporter.captureException(e)
            emptyList()
        }

    fun find(id: String): OutboxItem? = _items.value.firstOrNull { it.id == id }

    fun photosOf(payload: OutboxPayload): List<DevicePhoto> = payload.photos.mapNotNull { photos[it] }

    /** Keeps [payload] on the device and sends it behind the items already in its [lane]. */
    fun submit(
        lane: String,
        payload: OutboxPayload,
        photos: List<DevicePhoto> = emptyList(),
        id: String = UUID.randomUUID().toString(),
        createdAt: Long = now(),
        awaited: Boolean = false,
    ) {
        photos.forEach { this.photos[it.id] = it }
        update { it + OutboxItem(id, lane, createdAt, payload, awaited = awaited) }
        scope.launch { persist(id, payload) }
        onPending()
        drainLane(lane)
    }

    /**
     * Like [submit], for a caller that shows the outcome itself: it gets the answer, or
     * [OutboxResult.WAITING] when there is none within [limitMs].
     */
    suspend fun submitAndAwait(
        lane: String,
        payload: OutboxPayload,
        photos: List<DevicePhoto> = emptyList(),
        limitMs: Long = ANSWER_LIMIT_MS,
    ): Pair<OutboxResult, OutboxRefusal?> {
        val id = UUID.randomUUID().toString()
        try {
            submit(lane, payload, photos, id, awaited = true)
            withTimeoutOrNull(limitMs) { _items.first { find(id)?.phase != OutboxPhase.SENDING } }
            val item = find(id) ?: return OutboxResult.SENT to null
            val refusal = item.refusal ?: return OutboxResult.WAITING to null
            remove(listOf(id))
            return OutboxResult.REFUSED to refusal
        } finally {
            change(id) { copy(awaited = false) }
        }
    }

    /** Sends a refused item again, in its old place. The server repeats its answer for a known key, so it gets a new one. */
    fun retry(id: String) {
        val item = find(id)?.takeIf { it.refusal != null } ?: return
        change(id) { copy(key = UUID.randomUUID().toString(), refusal = null, attempts = 0, serverErrors = 0) }
        scope.launch { persist(id, item.payload) }
        onPending()
        drainLane(item.lane)
    }

    /** Takes items back. One that is on its way may still arrive; its answer is ignored. */
    fun remove(ids: Collection<String>) {
        val gone = _items.value.filter { it.id in ids }
        if (gone.isEmpty()) return
        update { list -> list.filter { it.id !in ids } }
        scope.launch { gone.forEach { persist(it.id, it.payload) } }
        gone.map { it.lane }.distinct().forEach(::drainLane)
    }

    /** Tries everything that waits now: the connection is back, or the user is looking. */
    fun retryNow() {
        update { list -> list.map { if (it.nextAttemptAt > 0) it.copy(nextAttemptAt = 0) else it } }
        drain()
    }

    /** [retryNow], and returns once everything was tried: true when nothing is left to send. */
    suspend fun sendEverything(): Boolean {
        loaded.await()
        retryNow()
        synchronized(lanes) { lanes.values.toList() }.joinAll()
        return _items.value.none { it.refusal == null }
    }

    /** Sign-out and account switches: nothing of one account is sent under the next. */
    suspend fun clear() {
        _items.value = emptyList()
        photos.clear()
        synchronized(lanes) {
            timer?.cancel()
            lanes.values.toList().also { lanes.clear() }
        }.forEach { it.cancel() }
        storing.withLock { withContext(io) { store.clear() } }
    }

    private fun update(transform: (List<OutboxItem>) -> List<OutboxItem>) {
        _items.update { withPhases(transform(it)) }
    }

    /** An item not tried yet that follows one on its way is as good as on its way. */
    private fun withPhases(list: List<OutboxItem>): List<OutboxItem> {
        val blocked = mutableSetOf<String>()
        return list.map { item ->
            val phase =
                when {
                    item.refusal != null -> OutboxPhase.REFUSED
                    item.inFlight -> OutboxPhase.SENDING
                    item.attempts == 0 && item.lane !in blocked && isOnline.value -> OutboxPhase.SENDING
                    else -> OutboxPhase.WAITING
                }
            if (phase == OutboxPhase.WAITING || (phase == OutboxPhase.REFUSED && item.payload.holdsLane)) blocked += item.lane
            if (phase == item.phase) item else item.copy(phase = phase)
        }
    }

    private fun change(
        id: String,
        transform: OutboxItem.() -> OutboxItem,
    ) = update { list -> list.map { if (it.id == id) it.transform() else it } }

    /** Brings the disk in line with what is in memory. An item there is no room for still goes out now. */
    private suspend fun persist(
        id: String,
        payload: OutboxPayload,
    ) {
        try {
            storing.withLock {
                withContext(io) {
                    val item = find(id)
                    if (item == null) {
                        store.delete(id, payload.photos)
                        return@withContext
                    }
                    photosOf(item.payload).forEach { if (!store.photo(it.id).exists()) store.writePhoto(it.id, it.jpeg) }
                    store.write(item)
                }
            }
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            errorReporter.captureException(e)
        }
    }

    private fun drain() =
        _items.value
            .map { it.lane }
            .distinct()
            .forEach(::drainLane)

    private fun drainLane(lane: String) {
        synchronized(lanes) {
            lanes[lane]?.takeIf { it.isActive }
                ?: scope.launch(start = CoroutineStart.LAZY) { runLane(lane) }.also { lanes[lane] = it }
        }.start()
    }

    private suspend fun runLane(lane: String) {
        loaded.await()
        while (true) {
            val item = synchronized(lanes) { claim(lane) ?: null.also { lanes.remove(lane) } } ?: break
            attempt(item)
        }
        scheduleNext()
    }

    /** The item of [lane] that goes next, marked as on its way; null while the lane waits or is empty. */
    private fun claim(lane: String): OutboxItem? {
        if (!isOnline.value) return null
        val next =
            _items.value
                .filter { it.lane == lane }
                .firstOrNull { it.refusal == null || it.payload.holdsLane }
                ?.takeIf { it.refusal == null && it.nextAttemptAt <= now() }
                ?: return null
        change(next.id) { copy(inFlight = true, attempts = attempts + 1) }
        return find(next.id)
    }

    private suspend fun attempt(claimed: OutboxItem) {
        val sender = senders.first { it.sends(claimed.payload) }
        try {
            persist(claimed.id, claimed.payload)
            syncFirst(if (now() - claimed.createdAt > LATE_AFTER_MS) SYNC_FIRST_LATE_MS else SYNC_FIRST_MS)
            val item = find(claimed.id) ?: return
            val takeAnswer =
                sender.send(item, photosOf(item.payload)) { payload ->
                    change(item.id) { copy(payload = payload) }
                    persist(item.id, payload)
                }
            val sent = find(item.id) ?: return
            takeAnswer()
            update { list -> list.filter { it.id != sent.id } }
            persist(sent.id, sent.payload)
            sent.payload.photos.forEach { photos.remove(it) }
        } catch (e: Exception) {
            currentCoroutineContext().ensureActive()
            failed(claimed.id, sender, e)
        }
    }

    private suspend fun failed(
        id: String,
        sender: OutboxSender,
        e: Exception,
    ) {
        val item = find(id) ?: return
        val outage = e.isOutage()
        val status = (e as? ApiException)?.statusCode
        val serverErrors = item.serverErrors + if (outage) 0 else 1
        val refusal =
            sender.refusalOf(item.payload, e, last = false)
                ?: if (serverErrors >= MAX_SERVER_ERRORS && serverAnswers()) sender.refusalOf(item.payload, e, last = true) else null
        val kind = item.payload::class.simpleName
        errorReporter.addBreadcrumb("$kind ${if (refusal == null) "waits" else "was refused"}: HTTP $status", "outbox")
        // Refusals the user is told about are expected; a request the server cannot read is not.
        if (!outage && serverErrors == 1 && status !in EXPECTED_REFUSALS && refusal?.expected != true) errorReporter.captureException(e)
        val wait = (e as? ApiException)?.retryAfterSeconds?.times(1000) ?: backoffMs(item.attempts)
        change(id) {
            copy(
                inFlight = false,
                refusal = refusal,
                serverErrors = serverErrors,
                nextAttemptAt = if (refusal == null) now() + wait.coerceAtMost(MAX_WAIT_MS) else 0,
            )
        }
        persist(id, item.payload)
        if (refusal != null && !item.awaited) find(id)?.let(sender::refusedLate)
    }

    private fun scheduleNext() {
        if (!isOnline.value) return
        val at = now()
        val due = _items.value.filter { it.refusal == null && it.nextAttemptAt > at }.minOfOrNull { it.nextAttemptAt } ?: return
        synchronized(lanes) {
            timer?.cancel()
            timer =
                scope.launch {
                    delay(due - at)
                    drain()
                }
        }
    }

    companion object {
        const val ANSWER_LIMIT_MS = 8_000L
        const val LATE_AFTER_MS = 60_000L
        private const val SYNC_FIRST_MS = 5_000L
        private const val SYNC_FIRST_LATE_MS = 60_000L
        private const val MAX_SERVER_ERRORS = 5
        private const val MAX_WAIT_MS = 3_600_000L
        private val EXPECTED_REFUSALS = setOf(403, 404, 409, 429)

        fun backoffMs(attempts: Int): Long = (5_000L shl (attempts - 1).coerceIn(0, 4)).coerceAtMost(60_000L)
    }
}
