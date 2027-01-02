package com.bissbilanz.sync

import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.ApiException
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.HTTP_STATUS_UPDATE_REQUIRED
import com.bissbilanz.api.UnauthorizedException
import com.bissbilanz.api.generated.model.*
import com.bissbilanz.api.generated.model.FoodUpdate
import com.bissbilanz.foodpackage.PackageImageStore
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.repository.cacheEntryRow
import com.bissbilanz.repository.remapPlannedMealSources
import com.bissbilanz.userdata.UserDataDatabase
import com.bissbilanz.util.clearedFoodKeys
import com.bissbilanz.util.decodeOrNull
import com.bissbilanz.util.isTempId
import com.bissbilanz.util.runHook
import com.bissbilanz.util.serverTotalsToPerServing
import io.ktor.serialization.ContentConvertException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.IO
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.SerializationException
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlin.math.min
import kotlin.time.Clock
import com.bissbilanz.model.Entry as LocalEntry

data class SyncState(
    val isSyncing: Boolean = false,
    val pendingCount: Long = 0,
    /** Changes the server permanently rejected; kept in the queue for the user to retry or discard. */
    val failedCount: Long = 0,
    val lastSyncedAt: Long? = null,
    val errors: List<String> = emptyList(),
    val conflictNotices: List<String> = emptyList(),
)

class SyncManager(
    private val syncQueue: SyncQueue,
    private val connectivityProvider: ConnectivityProvider,
    private val api: BissbilanzApi,
    private val db: UserDataDatabase,
    private val json: Json,
    private val errorReporter: ErrorReporter,
    private val appModeManager: AppModeManager,
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO),
) {
    /** A drained create succeeded: [tempId] now lives on the server as [serverId]. */
    private data class TempIdRemap(
        val tempId: String,
        val serverId: String,
    )

    private val _state = MutableStateFlow(SyncState())
    val state: StateFlow<SyncState> = _state.asStateFlow()

    private val syncMutex = Mutex()
    private var onSynced: (suspend () -> Unit)? = null

    /**
     * Invoked once per drain that resolved at least one conflict, so the app layer can
     * pull the affected entities back down. Without it the row that *lost* keeps showing
     * its superseded value until some unrelated refresh overwrites it. Set by the app
     * (the shared module has no access to the platform refresh manager).
     */
    var onConflictResolved: (suspend () -> Unit)? = null

    /**
     * Uploads foods imported in bulk that a queued entry or recipe depends on, just before
     * that operation is sent. Set by the app once the bulk uploader exists.
     */
    var bulkFoodGate: BulkFoodGate? = null

    /** Where photos picked without the server wait. Set by the app. */
    var photoStore: PackageImageStore? = null

    private val waitingPhotos = WaitingPhotos(api, db, json, errorReporter)

    /** Pending delayed re-drain, armed for when the soonest backoff gate expires. */
    private var retryJob: Job? = null

    /**
     * Whether a drain may arm [retryJob]. Only the running app wants a background
     * timer; unit tests drive [syncPendingQueue] directly and would otherwise leave
     * real delays running against a torn-down database.
     */
    private var autoRetryEnabled = false

    fun startNetworkListener(onSynced: (suspend () -> Unit)? = null) {
        this.onSynced = onSynced
        autoRetryEnabled = true
        scope.launch {
            _state.value =
                _state.value.copy(pendingCount = syncQueue.pendingCount(), failedCount = syncQueue.failedCount())

            connectivityProvider.isOnline.collect { online ->
                if (online) {
                    val count = syncPendingQueue()
                    if (count > 0) errorReporter.runHook { this@SyncManager.onSynced?.invoke() }
                }
            }
        }
        scope.launch {
            syncQueue.enqueueSignal.collect {
                if (connectivityProvider.isOnline.value) {
                    val count = syncPendingQueue()
                    if (count > 0) errorReporter.runHook { this@SyncManager.onSynced?.invoke() }
                } else {
                    val pending = syncQueue.pendingCount()
                    val failed = syncQueue.failedCount()
                    _state.update { it.copy(pendingCount = pending, failedCount = failed) }
                }
            }
        }
    }

    suspend fun syncPendingQueue(): Int {
        // In Local mode nothing is enqueued and nothing may be uploaded. The network
        // listener can keep running; it simply becomes a no-op.
        if (appModeManager.isLocal) return 0
        if (!syncMutex.tryLock()) return 0
        var totalSynced = 0
        var sawConflict = false
        try {
            if (!connectivityProvider.isOnline.value) return 0

            _state.value = _state.value.copy(isSyncing = true, errors = emptyList())

            // A single call drains up to MAX_BATCHES_PER_CALL pages of up to 50 due items
            // each: a backlog left over from a long offline stretch (or any queue past
            // the page limit) drains fully in one call instead of stalling until the next
            // write or connectivity flip picks up the leftovers. Bounded so a
            // pathological queue can't loop forever.
            var batches = 0
            while (batches < MAX_BATCHES_PER_CALL) {
                batches++
                val batch = drainOneBatch()
                totalSynced += batch.synced
                if (batch.sawConflict) sawConflict = true
                if (batch.stoppedEarly) break
                if (batch.drainedCount == 0) break
                if (!connectivityProvider.isOnline.value) break
            }
        } finally {
            val pending = syncQueue.pendingCount()
            val failed = syncQueue.failedCount()
            _state.value =
                _state.value.copy(
                    isSyncing = false,
                    pendingCount = pending,
                    failedCount = failed,
                    lastSyncedAt =
                        if (totalSynced > 0) {
                            Clock.System.now().toEpochMilliseconds()
                        } else {
                            _state.value.lastSyncedAt
                        },
                )
            syncMutex.unlock()
            // An item parked in exponential backoff gets no enqueue or connectivity
            // event to nudge it, so without this the whole queue sits until the user
            // happens to write again. Armed after the unlock so the timer's own drain
            // can take the mutex.
            scheduleRetryDrain()
        }

        // Once per call, not once per conflict: a call that lost several edits across
        // multiple batches needs one refresh, and this runs outside the mutex so it
        // can't deadlock the drain.
        if (sawConflict) {
            try {
                errorReporter.runHook { onConflictResolved?.invoke() }
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
            }
        }

        return totalSynced
    }

    private data class BatchOutcome(
        val synced: Int,
        val sawConflict: Boolean,
        val stoppedEarly: Boolean,
        val drainedCount: Int,
    )

    /**
     * Drains and processes a single page (up to 50) of due queue items. [syncPendingQueue]
     * calls this in a loop, bounded by [MAX_BATCHES_PER_CALL], so a backlog beyond one
     * page still fully drains within a single call. [BatchOutcome.stoppedEarly] mirrors
     * the previous single-batch `break` semantics (session expiry, exhausted backoff
     * retries pending, or a non-payload transport failure) so the caller stops looping
     * for the same reasons the old single-batch drain used to stop for good.
     */
    @Suppress("CyclomaticComplexMethod", "LongMethod")
    private suspend fun drainOneBatch(): BatchOutcome {
        var synced = 0
        var sawConflict = false
        var stoppedEarly = false
        var drained: List<QueuedRequest> = emptyList()
        try {
            val generation = syncQueue.currentGeneration()
            // Temp ids whose creates already uploaded: an operation can still name one, e.g.
            // a food logged from a screen opened before the upload. Writing the remapped
            // operations back keeps them correct even after the map entry is pruned.
            val knownRemaps = syncQueue.tempIdRemaps()
            if (knownRemaps.isNotEmpty()) syncQueue.rewriteAll { remapTempIds(it, knownRemaps, json) }
            drained = syncQueue.drain()
            val pending = syncQueue.pendingCount()
            _state.update { it.copy(pendingCount = pending) }

            // Plus the temp ids whose creates drain in THIS batch. The drained snapshot still
            // carries the original payloads, so operations in the batch are remapped in
            // memory; operations still sitting in the queue (including ones beyond the
            // drain limit) are rewritten in place after each create succeeds.
            val remaps = knownRemaps.toMutableMap()

            for (req in drained) {
                if (isDocumentWrite(req.operation) && !syncQueue.contains(req.id)) continue
                try {
                    val op = remapTempIds(req.operation, remaps, json)

                    // A create can reference a food/recipe that is itself still an
                    // unresolved `temp_` id — the peer create is either still queued
                    // (possibly backed off ahead of this due row, since a batch is a
                    // snapshot of only what's currently due) or was already dropped
                    // without ever resolving. Catch this before spending a network
                    // round trip on a request that would otherwise fail (a temp id is
                    // never valid UUID shape) and get misreported as a remote delete.
                    // An older change to the same record is still waiting (backed off after
                    // a server error): running this one first would apply the edits out of
                    // order, or hit a record that does not exist yet. Wait for it without
                    // charging a retry.
                    val blocker = olderPendingChangeToSameRecord(req, op) ?: pendingPlannedMeal(req, op)
                    if (blocker != null) {
                        syncQueue.setNextAttemptAt(
                            req.id,
                            maxOf(
                                blocker.nextAttemptAt,
                                Clock.System.now().toEpochMilliseconds() + BACKOFF_BASE_MS,
                            ),
                        )
                        syncQueue.releaseForRetry(req.id)
                        continue
                    }

                    val unresolved = unresolvedReference(op)
                    if (unresolved != null) {
                        val (table, id) = unresolved
                        val peers = syncQueue.findByAffected(table, id)
                        if (peers.any { it.failedAt == null }) {
                            // The peer create hasn't drained yet. Wait for it without
                            // treating this as a failure of this operation.
                            val count = syncQueue.incrementAndGetRetryCount(req.id)
                            syncQueue.setNextAttemptAt(
                                req.id,
                                Clock.System.now().toEpochMilliseconds() + backoffMs(count, req.id),
                            )
                            syncQueue.releaseForRetry(req.id)
                            continue
                        }
                        // The peer create was rejected and parked: it will not resolve on
                        // its own, so waiting would loop in backoff forever. Park this one
                        // too; the user sees both and decides.
                        if (peers.isNotEmpty()) {
                            parkFailed(req, DEPENDS_ON_REJECTED_REASON)
                            continue
                        }
                        // Nothing will ever resolve this `temp_` id: the create it
                        // depended on is gone (the user discarded it). A log entry can
                        // still be kept as a quick entry from the cached food or recipe;
                        // anything else is parked rather than deleted — the user's change
                        // stays visible until they decide.
                        val recovered = (op as? SyncOperation.CreateEntry)?.let { recoverAsQuickEntry(req.id, it) }
                        if (recovered != null) {
                            addConflict("\"$recovered\" was never created, so its log entry was saved as a quick entry.")
                            sawConflict = true
                            syncQueue.setNextAttemptAt(req.id, Clock.System.now().toEpochMilliseconds())
                            syncQueue.releaseForRetry(req.id)
                            continue
                        }
                        parkFailed(
                            req,
                            "the food or recipe it depended on was never created",
                        )
                        continue
                    }

                    bulkFoodGate?.let { gate ->
                        val foodIds = referencedFoodIds(op, json)
                        if (foodIds.isNotEmpty()) gate.ensureUploaded(foodIds)
                    }

                    val photos = waitingPhotos.prepare(op, photoStore)
                    val remap = photos.operation?.let { execute(it, req.idempotencyKey, req.clientEditedAt) }
                    waitingPhotos.settle(photos, photoStore)
                    if (photos.refused) {
                        addConflict("A photo could not be saved because the server did not accept it.")
                        sawConflict = true
                    }
                    if (remap != null) {
                        remaps[remap.tempId] = remap.serverId
                        syncQueue.recordTempIdRemap(remap.tempId, remap.serverId, generation)
                        rewriteQueuedReferences(remap.tempId, remap.serverId)
                    }
                    if (remap != null && isCreateOperation(op)) {
                        replayInFlightChange(req.id, generation, op, remap, remaps)
                    } else {
                        syncQueue.remove(req.id)
                    }
                    synced++
                } catch (e: UnauthorizedException) {
                    syncQueue.releaseForRetry(req.id)
                    addError("Session expired. Please log in again to sync pending changes.")
                    stoppedEarly = true
                    break
                } catch (e: ApiException) {
                    val isDelete = isDeleteOperation(req.operation)
                    val isCreate = isCreateOperation(req.operation)
                    val conflictHeader = e.rawResponse?.headers?.get("X-Sync-Conflict")
                    when {
                        // 404/410 on DELETE → idempotent; treat as success
                        e.statusCode in listOf(404, 410) && isDelete -> {
                            syncQueue.remove(req.id)
                            synced++
                        }

                        // A document write creates its row when there is none, so a 404 means
                        // that the server does not know the route (yet), never that the row was
                        // deleted elsewhere. Kept: dropping it would lose the workout.
                        e.statusCode in listOf(404, 410) && req.operation is SyncOperation.UpsertTraining -> {
                            parkFailed(req, ParkReason.NOT_SUPPORTED)
                        }

                        // 404/410 on a create → it has no row of its own that could have
                        // been "deleted on another device"; its only 404 comes from a
                        // foodId/recipeId reference the server rejected as unowned/
                        // missing. The pre-flight check above already ruled out a
                        // still-`temp_` reference, so this is a real server id that
                        // existed when the op was queued and is gone now (e.g. the food
                        // was deleted before the offline create finally drained).
                        e.statusCode in listOf(404, 410) && isCreate -> {
                            parkFailed(req, "the referenced food or recipe no longer exists")
                        }

                        // 404/410 on other (non-create, non-delete) PATCH/PUT/POST →
                        // record deleted elsewhere; surface notice
                        e.statusCode in listOf(404, 410) -> {
                            syncQueue.remove(req.id)
                            synced++
                            addConflict(
                                "Offline change to ${req.operation.description} was lost: the record was deleted on another device.",
                            )
                            sawConflict = true
                        }

                        // 409 with X-Sync-Conflict: server-newer → LWW lost; surface notice
                        e.statusCode == 409 && conflictHeader == "server-newer" -> {
                            syncQueue.remove(req.id)
                            if (isDocumentWrite(req.operation)) syncQueue.forgetTrainingRefresh()
                            synced++
                            addConflict(
                                "Offline change to ${req.operation.description} was superseded by a newer change from another device.",
                            )
                            sawConflict = true
                        }

                        // 409 without header → real duplicate/validation conflict; park
                        e.statusCode == 409 -> {
                            parkFailed(req, ParkReason.forConflict(e.responseBody, json))
                        }

                        // 401 is the session, not this change: treat it like the auth-expired
                        // path (release, stop, keep the queue) rather than parking it as rejected.
                        e.statusCode == 401 -> {
                            syncQueue.releaseForRetry(req.id)
                            addError("Session expired. Please log in again to sync pending changes.")
                            stoppedEarly = true
                            break
                        }

                        // 426: this build is too old for the server. Every other request
                        // would hit the same wall, so pause the whole drain — never
                        // dead-letter or count it as a failed attempt — and retry once
                        // the app updates (BissbilanzApi/AuthManager flip UpdateGate for
                        // the blocking screen; the queue just waits it out).
                        e.statusCode == HTTP_STATUS_UPDATE_REQUIRED -> {
                            syncQueue.releaseForRetry(req.id)
                            stoppedEarly = true
                            break
                        }

                        // Permanent 4xx client errors → park (kept, surfaced, retry/discard).
                        // Timeouts and rate limits are transient and fall through to backoff.
                        e.statusCode in 400..499 && e.statusCode !in TRANSIENT_CLIENT_STATUSES -> {
                            parkFailed(req, "HTTP ${e.statusCode}")
                        }

                        // A 5xx that is not an outage signal (a persistent 500 on one change) only
                        // holds that change back: back it off and carry on with the rest of the
                        // queue. Later changes to the same record wait behind it (see
                        // olderPendingChangeToSameRecord).
                        e.statusCode in 500..599 && e.statusCode !in OUTAGE_STATUSES -> {
                            val count = syncQueue.incrementAndGetRetryCount(req.id)
                            val delay = backoffMs(count, req.id)
                            syncQueue.setNextAttemptAt(req.id, Clock.System.now().toEpochMilliseconds() + delay)
                            syncQueue.releaseForRetry(req.id)
                        }

                        // 502/503/504 / 408 / 425 / 429 / network errors → capped exponential
                        // backoff, retried indefinitely: a deploy restart or a long outage
                        // must never cost the user an offline-logged change.
                        else -> {
                            val count = syncQueue.incrementAndGetRetryCount(req.id)
                            val delay = backoffMs(count, req.id)
                            syncQueue.setNextAttemptAt(req.id, Clock.System.now().toEpochMilliseconds() + delay)
                            syncQueue.releaseForRetry(req.id)
                            stoppedEarly = true
                            break
                        }
                    }
                } catch (e: Exception) {
                    if (e is kotlinx.coroutines.CancellationException) throw e
                    errorReporter.captureException(e)
                    val count = syncQueue.incrementAndGetRetryCount(req.id)
                    if (isPayloadFailure(e) && count >= PAYLOAD_RETRY_LIMIT) {
                        // Retrying an unreadable payload cannot fix it; keep it for the user
                        // instead of looping forever.
                        parkFailed(req, "its data could not be processed by this app version")
                        _state.value =
                            _state.value.copy(
                                pendingCount = syncQueue.pendingCount(),
                                failedCount = syncQueue.failedCount(),
                            )
                        continue
                    }
                    val delay = backoffMs(count, req.id)
                    syncQueue.setNextAttemptAt(req.id, Clock.System.now().toEpochMilliseconds() + delay)
                    syncQueue.releaseForRetry(req.id)
                    // Skip a payload this build cannot serialize: it is broken for this one
                    // operation, and holding the rest of the queue behind it buys nothing.
                    // Everything else caught here is a transport failure that every remaining
                    // upload would hit too, so stop and let the backoff timer retry.
                    if (!isPayloadFailure(e)) {
                        stoppedEarly = true
                        break
                    }
                }

                _state.value =
                    _state.value.copy(pendingCount = syncQueue.pendingCount(), failedCount = syncQueue.failedCount())
            }
        } finally {
            // Release any drained-but-unprocessed items back to the queue. An early
            // break (session expiry, 5xx backoff, or a network drop mid-batch) leaves
            // the tail of the drained batch flagged in-progress; because drain() skips
            // in-progress ids, those ops — the offline edits queued behind the failed
            // one — would otherwise never upload again this session. remove()/
            // releaseForRetry() already cleared the processed items, so this is a no-op
            // for them and frees only the stranded tail for the next drain.
            drained.forEach { syncQueue.releaseForRetry(it.id) }
        }
        return BatchOutcome(synced, sawConflict, stoppedEarly, drained.size)
    }

    /**
     * Arms a single timer to re-drain when the soonest backed-off item comes due.
     * Replaces any previously armed timer — every drain recomputes the gate.
     */
    private fun scheduleRetryDrain() {
        if (!autoRetryEnabled) return
        retryJob?.cancel()
        retryJob =
            scope.launch {
                val dueAt = syncQueue.nextRetryAt() ?: return@launch
                val wait = dueAt - Clock.System.now().toEpochMilliseconds()
                delay(maxOf(wait, 0L) + RETRY_SLACK_MS)
                // Drop the self-reference before draining: the drain re-arms this timer
                // from its finally block, and cancelling the job we are currently
                // running would kill the onSynced callback below.
                retryJob = null
                if (!connectivityProvider.isOnline.value) return@launch
                val count = syncPendingQueue()
                if (count > 0) errorReporter.runHook { onSynced?.invoke() }
            }
    }

    /**
     * Executes one operation threading the idempotency headers. For creates of records
     * that other records can reference (foods, recipes, supplements) the server response
     * replaces the local temp row and the resulting temp→server id mapping is returned so
     * still-queued references can be rewritten.
     */
    @Suppress("CyclomaticComplexMethod")
    private suspend fun execute(
        op: SyncOperation,
        idempotencyKey: String,
        clientEditedAt: String,
    ): TempIdRemap? {
        when (op) {
            is SyncOperation.CreateFood -> {
                val server =
                    api.createFood(
                        json.decodeFromString<FoodCreate>(op.body),
                        idempotencyKey,
                        clientEditedAt,
                    )
                return op.localId?.takeIf { it.isTempId() }?.let { tempId ->
                    replaceLocalFood(tempId, server)
                    TempIdRemap(tempId, server.id)
                }
            }

            is SyncOperation.UpdateFood -> {
                api.updateFood(op.id, json.decodeFromString<FoodCreate>(op.body), idempotencyKey, clientEditedAt, op.clearedKeys)
            }

            is SyncOperation.PatchFood -> {
                api.patchFood(op.id, json.decodeFromString<FoodUpdate>(op.body), idempotencyKey, clientEditedAt, op.clearedKeys)
            }

            is SyncOperation.DeleteFood -> {
                api.deleteFood(op.id, op.force, idempotencyKey, clientEditedAt)
            }

            is SyncOperation.ToggleFavorite -> {
                api.toggleFavorite(op.id, op.isFavorite, idempotencyKey, clientEditedAt)
            }

            is SyncOperation.SetFoodImage -> {
                api.setFoodImage(op.id, op.imageUrl, idempotencyKey, clientEditedAt)
            }

            is SyncOperation.SetFoodLabels -> {
                api.setFoodLabels(op.id, op.labels, idempotencyKey, clientEditedAt)
            }

            is SyncOperation.CreateEntry -> {
                val server = api.createEntry(json.decodeFromString<EntryCreate>(op.body), idempotencyKey, clientEditedAt)
                return op.localId?.takeIf { it.isTempId() }?.let { tempId ->
                    replaceLocalEntry(tempId, server)
                    TempIdRemap(tempId, server.id)
                }
            }

            is SyncOperation.UpdateEntry -> {
                api.updateEntry(
                    op.id,
                    json.decodeFromString<EntryUpdate>(op.body),
                    idempotencyKey,
                    clientEditedAt,
                    op.clearedKeys,
                )
            }

            is SyncOperation.DeleteEntry -> {
                api.deleteEntry(op.id, idempotencyKey, clientEditedAt)
            }

            is SyncOperation.CreateRecipe -> {
                val server =
                    api.createRecipe(json.decodeFromString<RecipeCreate>(op.body), idempotencyKey, clientEditedAt)
                return op.localId?.takeIf { it.isTempId() }?.let { tempId ->
                    replaceLocalRecipe(tempId, server.serverTotalsToPerServing())
                    TempIdRemap(tempId, server.id)
                }
            }

            is SyncOperation.UpdateRecipe -> {
                api.updateRecipe(
                    op.id,
                    json.decodeFromString<RecipeUpdate>(op.body),
                    idempotencyKey,
                    clientEditedAt,
                    op.clearedKeys,
                )
            }

            is SyncOperation.SetRecipeImage -> {
                api.setRecipeImage(op.id, op.imageUrl, idempotencyKey, clientEditedAt)
            }

            is SyncOperation.SetRecipeLabels -> {
                api.setRecipeLabels(op.id, op.labels, idempotencyKey, clientEditedAt)
            }

            is SyncOperation.DeleteRecipe -> {
                api.deleteRecipe(op.id, op.force, idempotencyKey, clientEditedAt)
            }

            is SyncOperation.SetGoals -> {
                api.setGoals(json.decodeFromString<Goals>(op.body), idempotencyKey, clientEditedAt)
            }

            is SyncOperation.CreateWeight -> {
                val server =
                    api.createWeightEntry(
                        json.decodeFromString<WeightCreate>(op.body),
                        idempotencyKey,
                        clientEditedAt,
                    )
                return op.localId?.takeIf { it.isTempId() }?.let { tempId ->
                    replaceLocalWeight(tempId, server)
                    TempIdRemap(tempId, server.id)
                }
            }

            is SyncOperation.UpdateWeight -> {
                api.updateWeightEntry(
                    op.id,
                    json.decodeFromString<WeightUpdate>(op.body),
                    idempotencyKey,
                    clientEditedAt,
                    op.clearedKeys,
                )
            }

            is SyncOperation.DeleteWeight -> {
                api.deleteWeightEntry(op.id, idempotencyKey, clientEditedAt)
            }

            is SyncOperation.UpsertFast -> {
                api.upsertFastingSession(
                    json.decodeFromString<FastingSessionUpsert>(op.body),
                    idempotencyKey,
                    clientEditedAt,
                )
            }

            is SyncOperation.DeleteFast -> {
                api.deleteFastingSession(op.id, idempotencyKey, clientEditedAt)
            }

            is SyncOperation.UpsertTraining -> {
                api.putTraining(op.kind, op.id, op.body, idempotencyKey, clientEditedAt)
            }

            is SyncOperation.DeleteTraining -> {
                api.deleteTraining(op.kind, op.id, idempotencyKey, clientEditedAt)
            }

            is SyncOperation.CreateSupplement -> {
                val server =
                    api.createSupplement(
                        json.decodeFromString<SupplementCreate>(op.body),
                        idempotencyKey,
                        clientEditedAt,
                    )
                return op.localId?.takeIf { it.isTempId() }?.let { tempId ->
                    replaceLocalSupplement(tempId, server)
                    TempIdRemap(tempId, server.id)
                }
            }

            is SyncOperation.UpdateSupplement -> {
                api.updateSupplement(
                    op.id,
                    json.decodeFromString<SupplementCreate>(op.body),
                    idempotencyKey,
                    clientEditedAt,
                    op.clearedKeys,
                )
            }

            is SyncOperation.DeleteSupplement -> {
                api.deleteSupplement(op.id, idempotencyKey, clientEditedAt)
            }

            is SyncOperation.LogSupplement -> {
                api.logSupplement(op.supplementId, op.date, idempotencyKey, clientEditedAt)
            }

            is SyncOperation.UnlogSupplement -> {
                api.unlogSupplement(op.supplementId, op.date, idempotencyKey, clientEditedAt)
            }

            is SyncOperation.SetDayProperties -> {
                val set = json.decodeFromString<DayPropertiesSet>(op.body)
                api.setDayProperties(
                    date = op.date,
                    isFastingDay = set.isFastingDay,
                    notes = set.notes,
                    waterMl = set.waterMl,
                    activityCalories = set.activityCalories,
                    activityCaloriesSource = set.activityCaloriesSource,
                    activityNote = set.activityNote,
                    idempotencyKey = idempotencyKey,
                    clientEditedAt = clientEditedAt,
                    clearedKeys = op.clearedKeys,
                )
            }

            is SyncOperation.DeleteDayProperties -> {
                api.deleteDayProperties(op.date, idempotencyKey, clientEditedAt)
            }

            is SyncOperation.UpdatePreferences -> {
                api.updatePreferences(
                    json.decodeFromString<PreferencesUpdate>(op.body),
                    idempotencyKey,
                    clientEditedAt,
                    op.clearedKeys,
                )
            }

            is SyncOperation.CreateSleep -> {
                val server = api.createSleepEntry(json.decodeFromString<SleepCreate>(op.body), idempotencyKey, clientEditedAt)
                return op.localId?.takeIf { it.isTempId() }?.let { tempId ->
                    replaceLocalSleep(tempId, server)
                    TempIdRemap(tempId, server.id)
                }
            }

            is SyncOperation.UpdateSleep -> {
                api.updateSleepEntry(
                    op.id,
                    json.decodeFromString<SleepUpdate>(op.body),
                    idempotencyKey,
                    clientEditedAt,
                    op.clearedKeys,
                )
            }

            is SyncOperation.DeleteSleep -> {
                api.deleteSleepEntry(op.id, idempotencyKey, clientEditedAt)
            }

            is SyncOperation.CreateReminder -> {
                val server =
                    api.createReminder(
                        json.decodeFromString<ReminderCreate>(op.body),
                        idempotencyKey,
                        clientEditedAt,
                    )
                return op.localId?.takeIf { it.isTempId() }?.let { tempId ->
                    replaceLocalReminder(tempId, server)
                    TempIdRemap(tempId, server.id)
                }
            }

            is SyncOperation.UpdateReminder -> {
                api.updateReminder(
                    op.id,
                    json.decodeFromString<ReminderUpdate>(op.body),
                    idempotencyKey,
                    clientEditedAt,
                )
            }

            is SyncOperation.DeleteReminder -> {
                api.deleteReminder(op.id, idempotencyKey, clientEditedAt)
            }

            is SyncOperation.UpsertPlannedMeal -> {
                api.upsertPlannedMeal(json.decodeFromString<PlannedMealUpsert>(op.body), idempotencyKey, clientEditedAt)
            }

            is SyncOperation.UpdatePlannedMeal -> {
                api.updatePlannedMeal(
                    op.id,
                    json.decodeFromString<PlannedMealUpdate>(op.body),
                    idempotencyKey,
                    clientEditedAt,
                    op.clearedKeys,
                )
            }

            is SyncOperation.DeletePlannedMeal -> {
                api.deletePlannedMeal(op.id, idempotencyKey, clientEditedAt)
            }

            is SyncOperation.UpsertShoppingItem -> {
                api.upsertShoppingItem(json.decodeFromString<ShoppingItemUpsert>(op.body), idempotencyKey, clientEditedAt)
            }

            is SyncOperation.UpdateShoppingItem -> {
                api.updateShoppingItem(
                    op.id,
                    json.decodeFromString<ShoppingItemUpdate>(op.body),
                    idempotencyKey,
                    clientEditedAt,
                    op.clearedKeys,
                )
            }

            is SyncOperation.DeleteShoppingItem -> {
                api.deleteShoppingItem(op.id, idempotencyKey, clientEditedAt)
            }

            is SyncOperation.SetShoppingPref -> {
                api.setShoppingPref(json.decodeFromString<ShoppingPrefSet>(op.body), idempotencyKey, clientEditedAt, op.clearedKeys)
            }
        }
        return null
    }

    /**
     * An entry edited or deleted while its create was uploading: the edit was merged into
     * the queued create (the row now differs from what was sent) or the delete removed
     * that row, but the server only got the original payload. Both are replayed against
     * the new server id, queued in the same transaction that removes the row. Later
     * changes already resolve the temp id to the server id (see [SyncQueue.resolveId]).
     */
    private suspend fun replayInFlightChange(
        queueId: Long,
        generation: Long,
        uploaded: SyncOperation,
        remap: TempIdRemap,
        remaps: Map<String, String>,
    ) {
        var deletedMeanwhile = false
        var editedEntry: EntryCreate? = null
        val followUps =
            syncQueue.removeWithFollowUp(queueId, generation) { remaining ->
                if (remaining == null) {
                    deletedMeanwhile = true
                    return@removeWithFollowUp listOfNotNull(deleteOperation(uploaded, remap.serverId))
                }
                val current = remapTempIds(remaining.operation, remaps, json)
                if (uploaded is SyncOperation.CreateEntry && current is SyncOperation.CreateEntry) {
                    editedEntry = json.decodeOrNull<EntryCreate>(current.body)
                }
                updateOperations(uploaded, current, remap.serverId)
            }
        if (followUps.isEmpty()) return
        if (deletedMeanwhile) {
            deleteLocalRow(uploaded, remap.serverId)
            return
        }
        // Only entries carry the edit into the local row here; for the other types the
        // server row shows until the queued update lands and the next refresh.
        val change = editedEntry ?: return
        val queries = db.userDataDatabaseQueries
        queries
            .selectEntryById(remap.serverId)
            .executeAsOneOrNull()
            ?.let { json.decodeOrNull<LocalEntry>(it.jsonData) }
            ?.let { server -> queries.cacheEntryRow(server.withValuesOf(change), json) }
    }

    private fun deleteOperation(
        uploaded: SyncOperation,
        serverId: String,
    ): SyncOperation? =
        when (uploaded) {
            is SyncOperation.CreateEntry -> SyncOperation.DeleteEntry(serverId)
            is SyncOperation.CreateFood -> SyncOperation.DeleteFood(serverId)
            is SyncOperation.CreateRecipe -> SyncOperation.DeleteRecipe(serverId)
            is SyncOperation.CreateWeight -> SyncOperation.DeleteWeight(serverId)
            is SyncOperation.CreateSleep -> SyncOperation.DeleteSleep(serverId)
            is SyncOperation.CreateSupplement -> SyncOperation.DeleteSupplement(serverId)
            is SyncOperation.CreateReminder -> SyncOperation.DeleteReminder(serverId)
            else -> null
        }

    /** The edits merged into the queued create while it uploaded, as operations on [serverId]. */
    @Suppress("CyclomaticComplexMethod", "LongMethod")
    private fun updateOperations(
        uploaded: SyncOperation,
        current: SyncOperation,
        serverId: String,
    ): List<SyncOperation> {
        fun bodyOf(op: SyncOperation): String? =
            when (op) {
                is SyncOperation.CreateEntry -> op.body
                is SyncOperation.CreateFood -> op.body
                is SyncOperation.CreateRecipe -> op.body
                is SyncOperation.CreateWeight -> op.body
                is SyncOperation.CreateSleep -> op.body
                is SyncOperation.CreateSupplement -> op.body
                is SyncOperation.CreateReminder -> op.body
                else -> null
            }
        if (uploaded::class != current::class) return emptyList()
        val sentBody = bodyOf(uploaded) ?: return emptyList()
        val currentBody = bodyOf(current) ?: return emptyList()
        return when (uploaded) {
            is SyncOperation.CreateEntry -> {
                val sent = json.decodeOrNull<EntryCreate>(sentBody) ?: return emptyList()
                val edited = json.decodeOrNull<EntryCreate>(currentBody) ?: return emptyList()
                if (edited == sent) return emptyList()
                listOf(SyncOperation.UpdateEntry(serverId, json.encodeToString(edited.toUpdate()), clearedEntryKeys(sent, edited)))
            }

            is SyncOperation.CreateFood -> {
                val sent = json.decodeOrNull<FoodCreate>(sentBody) ?: return emptyList()
                val edited = json.decodeOrNull<FoodCreate>(currentBody) ?: return emptyList()
                buildList {
                    // The favourite flag, the photo and the rating have their own partial operations.
                    val form =
                        edited.copy(
                            isFavorite = sent.isFavorite,
                            imageUrl = sent.imageUrl,
                            rating = sent.rating,
                            ratingNote = sent.ratingNote,
                        )
                    if (form != sent) {
                        add(SyncOperation.UpdateFood(serverId, json.encodeToString(edited), json.clearedFoodKeys(sent, edited)))
                    }
                    if (edited.isFavorite != sent.isFavorite) add(SyncOperation.ToggleFavorite(serverId, edited.isFavorite == true))
                    if (edited.imageUrl != sent.imageUrl) add(SyncOperation.SetFoodImage(serverId, edited.imageUrl))
                    if (edited.rating != sent.rating || edited.ratingNote != sent.ratingNote) {
                        val rating = FoodUpdate(rating = edited.rating, ratingNote = edited.ratingNote)
                        add(
                            SyncOperation.PatchFood(
                                serverId,
                                json.encodeToString(rating),
                                listOfNotNull("rating".takeIf { edited.rating == null }, "ratingNote".takeIf { edited.ratingNote == null }),
                            ),
                        )
                    }
                }
            }

            is SyncOperation.CreateRecipe -> {
                val sent = json.decodeOrNull<RecipeCreate>(sentBody) ?: return emptyList()
                val edited = json.decodeOrNull<RecipeCreate>(currentBody) ?: return emptyList()
                buildList {
                    if (edited.copy(imageUrl = sent.imageUrl) != sent) {
                        val update =
                            RecipeUpdate(
                                name = edited.name,
                                totalServings = edited.totalServings,
                                ingredients = edited.ingredients,
                                isFavorite = edited.isFavorite,
                                cookedWeight = edited.cookedWeight,
                                steps = edited.steps,
                                rating = edited.rating,
                                ratingNote = edited.ratingNote,
                            )
                        val cleared =
                            buildList {
                                if (sent.cookedWeight != null && edited.cookedWeight == null) add("cookedWeight")
                                if (sent.rating != null && edited.rating == null) add("rating")
                                if (sent.ratingNote != null && edited.ratingNote == null) add("ratingNote")
                            }
                        add(SyncOperation.UpdateRecipe(serverId, json.encodeToString(update), cleared))
                    }
                    if (edited.imageUrl != sent.imageUrl) add(SyncOperation.SetRecipeImage(serverId, edited.imageUrl))
                }
            }

            is SyncOperation.CreateWeight -> {
                val sent = json.decodeOrNull<WeightCreate>(sentBody) ?: return emptyList()
                val edited = json.decodeOrNull<WeightCreate>(currentBody) ?: return emptyList()
                if (edited == sent) return emptyList()
                val update = WeightUpdate(weightKg = edited.weightKg, entryDate = edited.entryDate, notes = edited.notes)
                val cleared = if (sent.notes != null && edited.notes == null) listOf("notes") else emptyList()
                listOf(SyncOperation.UpdateWeight(serverId, json.encodeToString(update), cleared))
            }

            is SyncOperation.CreateSleep -> {
                val sent = json.decodeOrNull<SleepCreate>(sentBody) ?: return emptyList()
                val edited = json.decodeOrNull<SleepCreate>(currentBody) ?: return emptyList()
                if (edited == sent) return emptyList()
                val update =
                    SleepUpdate(
                        durationMinutes = edited.durationMinutes,
                        quality = edited.quality,
                        entryDate = edited.entryDate,
                        bedtime = edited.bedtime,
                        wakeTime = edited.wakeTime,
                        wakeUps = edited.wakeUps,
                        notes = edited.notes,
                    )
                val cleared =
                    listOf(
                        "bedtime" to (sent.bedtime to edited.bedtime),
                        "wakeTime" to (sent.wakeTime to edited.wakeTime),
                        "wakeUps" to (sent.wakeUps to edited.wakeUps),
                        "notes" to (sent.notes to edited.notes),
                    ).filter { (_, values) -> values.first != null && values.second == null }
                        .map { it.first }
                listOf(SyncOperation.UpdateSleep(serverId, json.encodeToString(update), cleared))
            }

            is SyncOperation.CreateSupplement -> {
                val sent = json.decodeOrNull<SupplementCreate>(sentBody) ?: return emptyList()
                val edited = json.decodeOrNull<SupplementCreate>(currentBody) ?: return emptyList()
                if (edited == sent) return emptyList()
                val cleared = if (sent.scheduleDays != null && edited.scheduleDays == null) listOf("scheduleDays") else emptyList()
                listOf(SyncOperation.UpdateSupplement(serverId, json.encodeToString(edited), cleared))
            }

            is SyncOperation.CreateReminder -> {
                val sent = json.decodeOrNull<ReminderCreate>(sentBody) ?: return emptyList()
                val edited = json.decodeOrNull<ReminderCreate>(currentBody) ?: return emptyList()
                if (edited == sent) return emptyList()
                val update =
                    ReminderUpdate(
                        kind = ReminderUpdate.Kind.entries.firstOrNull { it.value == edited.kind.value },
                        mealType = edited.mealType,
                        time = edited.time,
                        weekdays = edited.weekdays,
                        enabled = edited.enabled,
                    )
                listOf(SyncOperation.UpdateReminder(serverId, json.encodeToString(update)))
            }

            else -> emptyList()
        }
    }

    /** The server row the upload just cached, for a record the user deleted meanwhile. */
    private fun deleteLocalRow(
        uploaded: SyncOperation,
        serverId: String,
    ) {
        val queries = db.userDataDatabaseQueries
        queries.transaction {
            when (uploaded) {
                is SyncOperation.CreateEntry -> {
                    queries.deleteEntry(serverId)
                }

                is SyncOperation.CreateFood -> {
                    queries.deleteFoodLabels(serverId)
                    queries.deleteFood(serverId)
                }

                is SyncOperation.CreateRecipe -> {
                    queries.deleteRecipeLabels(serverId)
                    queries.deleteRecipe(serverId)
                }

                is SyncOperation.CreateWeight -> {
                    queries.deleteWeightEntry(serverId)
                }

                is SyncOperation.CreateSleep -> {
                    queries.deleteSleepEntry(serverId)
                }

                is SyncOperation.CreateSupplement -> {
                    queries.deleteSupplement(serverId)
                }

                is SyncOperation.CreateReminder -> {
                    queries.deleteReminder(serverId)
                }

                else -> {
                    Unit
                }
            }
        }
    }

    private fun EntryCreate.toUpdate(): EntryUpdate =
        EntryUpdate(
            foodId = foodId,
            recipeId = recipeId,
            mealType = mealType,
            servings = servings,
            notes = notes,
            date = date,
            quickName = quickName,
            quickCalories = quickCalories,
            quickProtein = quickProtein,
            quickCarbs = quickCarbs,
            quickFat = quickFat,
            quickFiber = quickFiber,
            quickNutrients = quickNutrients,
            eatenAt = eatenAt,
        )

    /**
     * A value the edit removed is absent from the merged create; the PATCH has to clear
     * it explicitly or the server keeps what the upload sent.
     */
    private fun clearedEntryKeys(
        sent: EntryCreate,
        edited: EntryCreate,
    ): List<String> =
        listOf(
            "notes" to (sent.notes to edited.notes),
            "quickName" to (sent.quickName to edited.quickName),
            "quickCalories" to (sent.quickCalories to edited.quickCalories),
            "quickProtein" to (sent.quickProtein to edited.quickProtein),
            "quickCarbs" to (sent.quickCarbs to edited.quickCarbs),
            "quickFat" to (sent.quickFat to edited.quickFat),
            "quickFiber" to (sent.quickFiber to edited.quickFiber),
            "quickNutrients" to (sent.quickNutrients to edited.quickNutrients),
        ).filter { (_, values) -> values.first != null && values.second == null }
            .map { it.first }

    private fun LocalEntry.withValuesOf(change: EntryCreate): LocalEntry =
        copy(
            foodId = change.foodId,
            recipeId = change.recipeId,
            mealType = change.mealType,
            servings = change.servings,
            notes = change.notes,
            date = change.date,
            quickName = change.quickName,
            quickCalories = change.quickCalories,
            quickProtein = change.quickProtein,
            quickCarbs = change.quickCarbs,
            quickFat = change.quickFat,
            quickFiber = change.quickFiber,
            quickNutrients = change.quickNutrients,
            eatenAt = change.eatenAt ?: eatenAt,
        )

    /** Rewrites every still-queued operation that references [tempId] to use [serverId]. */
    private suspend fun rewriteQueuedReferences(
        tempId: String,
        serverId: String,
    ) {
        val remap = mapOf(tempId to serverId)
        syncQueue.rewriteAll { remapTempIds(it, remap, json) }
    }

    private fun isDeleteOperation(op: SyncOperation): Boolean =
        op is SyncOperation.DeleteFood ||
            op is SyncOperation.DeleteEntry ||
            op is SyncOperation.DeleteRecipe ||
            op is SyncOperation.DeleteWeight ||
            op is SyncOperation.DeleteFast ||
            op is SyncOperation.DeleteTraining ||
            op is SyncOperation.DeleteSupplement ||
            op is SyncOperation.DeleteSleep ||
            op is SyncOperation.DeleteDayProperties ||
            op is SyncOperation.UnlogSupplement ||
            op is SyncOperation.DeleteReminder ||
            op is SyncOperation.DeletePlannedMeal ||
            op is SyncOperation.DeleteShoppingItem

    private fun isDocumentWrite(op: SyncOperation): Boolean = op is SyncOperation.UpsertTraining || op is SyncOperation.DeleteTraining

    /**
     * Ops that insert a brand-new server row. These have no prior record of their
     * own — a 404 they hit can only be a rejected foodId/recipeId reference, never
     * "this row was deleted elsewhere".
     */
    private fun isCreateOperation(op: SyncOperation): Boolean =
        op is SyncOperation.CreateFood ||
            op is SyncOperation.CreateEntry ||
            op is SyncOperation.CreateRecipe ||
            op is SyncOperation.CreateWeight ||
            op is SyncOperation.CreateSleep ||
            op is SyncOperation.CreateSupplement ||
            op is SyncOperation.CreateReminder ||
            op is SyncOperation.UpsertPlannedMeal

    /**
     * An older, non-parked queued change to the same record as [req] — one that is
     * still waiting (backed off), since anything older that finished is gone. Null when
     * [op] is not keyed on a record or nothing older is pending.
     */
    private suspend fun olderPendingChangeToSameRecord(
        req: QueuedRequest,
        op: SyncOperation,
    ): QueuedRequest? {
        val table = op.affectedTable ?: return null
        val id = op.affectedId ?: return null
        return syncQueue.findByAffected(table, id).firstOrNull {
            it.id != req.id &&
                it.failedAt == null &&
                (it.createdAt < req.createdAt || (it.createdAt == req.createdAt && it.id < req.id))
        }
    }

    /**
     * The not yet uploaded planned meal [op] points at. The server drops a link to a meal it
     * does not know, so an entry or a leftover has to wait for it.
     */
    private suspend fun pendingPlannedMeal(
        req: QueuedRequest,
        op: SyncOperation,
    ): QueuedRequest? {
        val mealId =
            when (op) {
                is SyncOperation.CreateEntry -> json.decodeOrNull<EntryCreate>(op.body)?.plannedMealId
                is SyncOperation.UpsertPlannedMeal -> json.decodeOrNull<PlannedMealUpsert>(op.body)?.leftoverOfId
                is SyncOperation.UpdatePlannedMeal -> json.decodeOrNull<PlannedMealUpdate>(op.body)?.leftoverOfId
                else -> null
            } ?: return null
        return syncQueue.findByAffected("meal_plan", mealId).firstOrNull {
            it.id != req.id && it.failedAt == null && it.operation is SyncOperation.UpsertPlannedMeal
        }
    }

    /**
     * The first still-`temp_` foodId/recipeId [op]'s payload references, paired with
     * the queue table it would have been created under, or null when every reference
     * is already a resolved server id (or the op carries none, or its body can no
     * longer be decoded — [execute] will hit that same decode failure right after and
     * report it through the normal payload-failure path). Only entries, recipes, supplements
     * and planned meals point at another entity.
     */
    private fun unresolvedReference(op: SyncOperation): Pair<String, String>? {
        val candidates: List<Pair<String, String>> =
            when (op) {
                is SyncOperation.CreateEntry -> {
                    val entry = json.decodeOrNull<EntryCreate>(op.body) ?: return null
                    listOfNotNull(
                        entry.foodId?.let { "foods" to it },
                        entry.recipeId?.let { "recipes" to it },
                    )
                }

                is SyncOperation.CreateRecipe -> {
                    val recipe = json.decodeOrNull<RecipeCreate>(op.body) ?: return null
                    recipe.ingredients.map { "foods" to it.foodId }
                }

                is SyncOperation.CreateSupplement -> {
                    val supplement = json.decodeOrNull<SupplementCreate>(op.body) ?: return null
                    supplement.ingredients.mapNotNull { ingredient -> ingredient.foodId?.let { "foods" to it } }
                }

                is SyncOperation.UpsertPlannedMeal -> {
                    val meal = json.decodeOrNull<PlannedMealUpsert>(op.body) ?: return null
                    listOfNotNull(meal.foodId?.let { "foods" to it }, meal.recipeId?.let { "recipes" to it })
                }

                is SyncOperation.UpdatePlannedMeal -> {
                    val meal = json.decodeOrNull<PlannedMealUpdate>(op.body) ?: return null
                    listOfNotNull(meal.foodId?.let { "foods" to it }, meal.recipeId?.let { "recipes" to it })
                }

                else -> emptyList()
            }
        return candidates.firstOrNull { (_, id) -> id.isTempId() }
    }

    /**
     * Whether [e] blames the operation's payload rather than the server or the network:
     * a stored operation this build can no longer decode, a request body it cannot encode,
     * or a response it cannot read. Ktor reports response-decode failures as
     * [ContentConvertException] rather than a [SerializationException], and both may sit
     * one or two `cause` levels down, so the chain is walked.
     */
    private fun isPayloadFailure(e: Throwable): Boolean {
        var cause: Throwable? = e
        var depth = 0
        while (cause != null && depth < CAUSE_CHAIN_LIMIT) {
            if (cause is SerializationException || cause is ContentConvertException) return true
            cause = cause.cause.takeIf { it !== cause }
            depth++
        }
        return false
    }

    /**
     * Exponential backoff: BASE * 2^retryCount + small jitter capped at CAP.
     * jitter uses retryCount as a deterministic seed to avoid requiring kotlin.random
     * in common code.
     */
    private fun backoffMs(
        retryCount: Long,
        id: Long,
    ): Long {
        val base = BACKOFF_BASE_MS * (1L shl retryCount.coerceAtMost(20).toInt())
        val jitter = (id % BACKOFF_JITTER_MS)
        return min(base + jitter, BACKOFF_CAP_MS)
    }

    private fun replaceLocalEntry(
        tempId: String,
        server: LocalEntry,
    ) {
        val queries = db.userDataDatabaseQueries
        queries.transaction {
            queries.deleteEntry(tempId)
            queries.cacheEntryRow(server, json)
        }
    }

    private fun replaceLocalWeight(
        tempId: String,
        server: WeightEntry,
    ) {
        val queries = db.userDataDatabaseQueries
        queries.transaction {
            queries.deleteWeightEntry(tempId)
            queries.insertWeightEntry(
                id = server.id,
                entryDate = server.entryDate,
                weightKg = server.weightKg,
                loggedAt = server.loggedAt,
                jsonData = json.encodeToString(server),
            )
        }
    }

    private fun replaceLocalFood(
        tempId: String,
        server: Food,
    ) {
        val queries = db.userDataDatabaseQueries
        queries.transaction {
            queries.remapPlannedMealSources(tempId, server.id, json)
            queries.deleteFood(tempId)
            queries.insertFood(
                id = server.id,
                name = server.name,
                brand = server.brand,
                calories = server.calories,
                protein = server.protein,
                carbs = server.carbs,
                fat = server.fat,
                fiber = server.fiber,
                isFavorite = if (server.isFavorite) 1L else 0L,
                barcode = server.barcode,
                jsonData = json.encodeToString(server),
                rating = server.rating?.toLong(),
            )
        }
    }

    private fun replaceLocalRecipe(
        tempId: String,
        server: RecipeDetail,
    ) {
        val queries = db.userDataDatabaseQueries
        queries.transaction {
            // The server created the recipe without labels; the user's edit is still queued
            // behind this create, so the optimistic labels stay visible until it lands.
            val tempRecipe =
                queries
                    .selectRecipeById(tempId)
                    .executeAsOneOrNull()
                    ?.let { json.decodeOrNull<RecipeDetail>(it.jsonData) }
            val labels = server.labels ?: tempRecipe?.labels
            queries.remapPlannedMealSources(tempId, server.id, json)
            queries.deleteRecipeLabels(tempId)
            queries.deleteRecipe(tempId)
            queries.deleteRecipeLabels(server.id)
            labels?.forEach { queries.insertRecipeLabel(server.id, it) }
            queries.insertRecipe(
                id = server.id,
                name = server.name,
                totalServings = server.totalServings,
                isFavorite = if (server.isFavorite) 1L else 0L,
                calories = server.calories,
                protein = server.protein,
                carbs = server.carbs,
                fat = server.fat,
                fiber = server.fiber,
                jsonData = json.encodeToString(server),
            )
        }
    }

    private fun replaceLocalSupplement(
        tempId: String,
        server: Supplement,
    ) {
        val queries = db.userDataDatabaseQueries
        queries.transaction {
            queries.deleteSupplement(tempId)
            queries.insertSupplement(
                id = server.id,
                name = server.name,
                isActive = if (server.isActive) 1L else 0L,
                sortOrder = server.sortOrder.toLong(),
                jsonData = json.encodeToString(server),
            )
            // The synthesized log cache key embeds the supplement id — re-key any local
            // logs so unlogging and the offline checklist keep working after the remap.
            for (log in queries.selectSupplementLogsBySupplementId(tempId).executeAsList()) {
                queries.deleteSupplementLogById(log.id)
                queries.insertSupplementLog(
                    id = "${server.id}-${log.date}",
                    supplementId = server.id,
                    date = log.date,
                    takenAt = log.takenAt,
                )
            }
        }
    }

    private fun replaceLocalSleep(
        tempId: String,
        server: SleepEntry,
    ) {
        val queries = db.userDataDatabaseQueries
        queries.transaction {
            queries.deleteSleepEntry(tempId)
            queries.insertSleepEntry(
                id = server.id,
                entryDate = server.entryDate,
                durationMinutes = server.durationMinutes.toLong(),
                quality = server.quality.toLong(),
                loggedAt = server.loggedAt,
                jsonData = json.encodeToString(server),
            )
        }
    }

    private fun replaceLocalReminder(
        tempId: String,
        server: Reminder,
    ) {
        val queries = db.userDataDatabaseQueries
        queries.transaction {
            queries.deleteReminder(tempId)
            queries.insertReminder(
                id = server.id,
                time = server.time,
                enabled = if (server.enabled) 1L else 0L,
                jsonData = json.encodeToString(server),
            )
        }
    }

    /**
     * The server permanently rejected [req]. It is parked — kept in the queue with the
     * reason, out of the drain — and surfaced so the user can retry or discard it, never
     * deleted on their behalf.
     */
    private suspend fun parkFailed(
        req: QueuedRequest,
        reason: String,
    ) {
        // Replaced by a newer write while it was in flight: that one decides.
        if (isDocumentWrite(req.operation) && !syncQueue.contains(req.id)) return
        syncQueue.park(req.id, reason)
        addError(
            "Could not sync ${req.operation.description} (${ParkReason.describe(reason)}). It was kept so you can retry or discard it.",
        )
    }

    /**
     * Runs [block] with no drain in flight and none able to start. Waits for a running
     * drain to finish, then holds the drain lock (drains bail out when it is taken), so
     * a wipe of local data cannot be followed by an in-flight upload writing rows back.
     */
    suspend fun withSyncPaused(block: suspend () -> Unit) = syncMutex.withLock { block() }

    /** Every change the server permanently rejected, oldest first. */
    suspend fun parkedChanges(): List<QueuedRequest> = syncQueue.all().filter { it.failedAt != null }

    /** Puts a parked change (or all of them, when [id] is null) back in line and drains now. */
    suspend fun retryParked(id: Long? = null) {
        syncQueue.unpark(id)
        _state.value = _state.value.copy(failedCount = syncQueue.failedCount(), pendingCount = syncQueue.pendingCount())
        syncPendingQueue()
    }

    /** Deletes a parked change (or all of them, when [id] is null) on the user's say-so. */
    suspend fun discardParked(id: Long? = null) {
        val parked = syncQueue.all().filter { it.failedAt != null && (id == null || it.id == id) }
        recoverEntriesOfDiscardedCreates(parked)
        syncQueue.discardParked(id)
        // A discarded create never reaches the server, so its optimistic `temp_` row would
        // otherwise linger: refreshes deliberately keep every temp-id row.
        for (req in parked) removeOptimisticRow(req.operation)
        if (parked.any { isDocumentWrite(it.operation) }) syncQueue.forgetTrainingRefresh()
        _state.value = _state.value.copy(failedCount = syncQueue.failedCount())
        // Pull server state back so an optimistic local row for the discarded change goes away.
        try {
            errorReporter.runHook { onConflictResolved?.invoke() }
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
        }
    }

    /**
     * Discarding a rejected food or recipe create would strand the log entries queued
     * against its `temp_` id (they would park as "never created"). Each of those is turned
     * into a quick entry from the cached food or recipe instead and put back in line.
     */
    private suspend fun recoverEntriesOfDiscardedCreates(discarded: List<QueuedRequest>) {
        val discardedIds = discarded.map { it.id }.toSet()
        val tempIds =
            discarded
                .mapNotNull {
                    when (val op = it.operation) {
                        is SyncOperation.CreateFood -> op.localId
                        is SyncOperation.CreateRecipe -> op.localId
                        else -> null
                    }
                }.filter { it.isTempId() }
                .toSet()
        if (tempIds.isEmpty()) return
        for (dependent in syncQueue.all()) {
            val op = dependent.operation as? SyncOperation.CreateEntry ?: continue
            if (dependent.id in discardedIds) continue
            val body = json.decodeOrNull<EntryCreate>(op.body) ?: continue
            if (body.foodId !in tempIds && body.recipeId !in tempIds) continue
            if (recoverAsQuickEntry(dependent.id, op) == null) continue
            if (dependent.failedAt != null) {
                syncQueue.unpark(dependent.id)
            } else {
                syncQueue.setNextAttemptAt(dependent.id, Clock.System.now().toEpochMilliseconds())
            }
        }
    }

    private data class QuickMacros(
        val name: String,
        val calories: Double,
        val protein: Double,
        val carbs: Double,
        val fat: Double,
        val fiber: Double,
    )

    /** Per-serving name and macros of the cached food or recipe the `temp_` reference in [body] points at. */
    private fun cachedQuickMacros(body: EntryCreate): QuickMacros? {
        val queries = db.userDataDatabaseQueries
        body.foodId?.takeIf { it.isTempId() }?.let { id ->
            queries
                .selectFoodById(id)
                .executeAsOneOrNull()
                ?.let { json.decodeOrNull<Food>(it.jsonData) }
                ?.let { return QuickMacros(it.name, it.calories, it.protein, it.carbs, it.fat, it.fiber) }
        }
        body.recipeId?.takeIf { it.isTempId() }?.let { id ->
            queries
                .selectRecipeById(id)
                .executeAsOneOrNull()
                ?.let { json.decodeOrNull<RecipeDetail>(it.jsonData) }
                ?.let { return QuickMacros(it.name, it.calories, it.protein, it.carbs, it.fat, it.fiber) }
        }
        return null
    }

    /**
     * Rewrites the queued create [op] (queue row [queueId]) so it logs a quick entry with
     * the cached food's or recipe's name and per-serving macros (the server multiplies by
     * the servings, which stay), and does the same to its optimistic local row. Returns the
     * entry's name, or null when no cached food or recipe is left to build it from.
     */
    private suspend fun recoverAsQuickEntry(
        queueId: Long,
        op: SyncOperation.CreateEntry,
    ): String? {
        val body = json.decodeOrNull<EntryCreate>(op.body) ?: return null
        val macros = cachedQuickMacros(body) ?: return null
        val quick =
            body.copy(
                foodId = null,
                recipeId = null,
                quickName = macros.name,
                quickCalories = macros.calories,
                quickProtein = macros.protein,
                quickCarbs = macros.carbs,
                quickFat = macros.fat,
                quickFiber = macros.fiber,
            )
        syncQueue.replaceOperation(queueId, op.copy(body = json.encodeToString(quick)))
        val localId = op.localId ?: return macros.name
        db.userDataDatabaseQueries
            .selectEntryById(localId)
            .executeAsOneOrNull()
            ?.let { json.decodeOrNull<LocalEntry>(it.jsonData) }
            ?.let { local ->
                db.userDataDatabaseQueries.cacheEntryRow(
                    local.copy(
                        foodId = null,
                        recipeId = null,
                        food = null,
                        recipe = null,
                        foodName = macros.name,
                        quickName = macros.name,
                        quickCalories = macros.calories,
                        quickProtein = macros.protein,
                        quickCarbs = macros.carbs,
                        quickFat = macros.fat,
                        quickFiber = macros.fiber,
                        calories = local.calories ?: macros.calories,
                        protein = local.protein ?: macros.protein,
                        carbs = local.carbs ?: macros.carbs,
                        fat = local.fat ?: macros.fat,
                        fiber = local.fiber ?: macros.fiber,
                    ),
                    json,
                )
            }
        return macros.name
    }

    private fun removeOptimisticRow(op: SyncOperation) {
        val queries = db.userDataDatabaseQueries
        // The refresh after a discard brings back the server's copy, if it has one.
        if (op is SyncOperation.UpsertTraining) queries.deleteTraining(op.kind.key, op.id)
        val tempId =
            when (op) {
                is SyncOperation.CreateFood -> op.localId
                is SyncOperation.CreateRecipe -> op.localId
                is SyncOperation.CreateEntry -> op.localId
                is SyncOperation.CreateWeight -> op.localId
                is SyncOperation.CreateSleep -> op.localId
                is SyncOperation.CreateSupplement -> op.localId
                is SyncOperation.CreateReminder -> op.localId
                else -> null
            }?.takeIf { it.isTempId() } ?: return
        queries.transaction {
            when (op) {
                is SyncOperation.CreateFood -> {
                    queries.deleteFoodLabels(tempId)
                    queries.deleteFood(tempId)
                }

                is SyncOperation.CreateRecipe -> {
                    queries.deleteRecipe(tempId)
                }

                is SyncOperation.CreateEntry -> {
                    queries.deleteEntry(tempId)
                }

                is SyncOperation.CreateWeight -> {
                    queries.deleteWeightEntry(tempId)
                }

                is SyncOperation.CreateSleep -> {
                    queries.deleteSleepEntry(tempId)
                }

                is SyncOperation.CreateSupplement -> {
                    for (log in queries.selectSupplementLogsBySupplementId(tempId).executeAsList()) {
                        queries.deleteSupplementLogById(log.id)
                    }
                    queries.deleteSupplement(tempId)
                }

                is SyncOperation.CreateReminder -> {
                    queries.deleteReminder(tempId)
                }

                else -> {}
            }
        }
    }

    private fun addError(message: String) {
        _state.value = _state.value.copy(errors = _state.value.errors + message)
    }

    private fun addConflict(message: String) {
        _state.value = _state.value.copy(conflictNotices = _state.value.conflictNotices + message)
    }

    /** Drops the conflict notices once the user has acknowledged them. */
    fun clearConflictNotices() {
        _state.value = _state.value.copy(conflictNotices = emptyList())
    }

    companion object {
        /** Client errors that are transient (timeout, too early, rate limited): retried, never parked. */
        private val TRANSIENT_CLIENT_STATUSES = setOf(408, 425, 429)

        /** Gateway statuses that mean the server is unreachable: every upload would fail, so the drain stops. */
        private val OUTAGE_STATUSES = setOf(502, 503, 504)

        /** Failed attempts after which a payload this build cannot (de)serialize is parked. */
        private const val PAYLOAD_RETRY_LIMIT = 5L

        private const val DEPENDS_ON_REJECTED_REASON = "it depends on a change the server rejected"

        /** Caps how many 50-item pages a single [syncPendingQueue] call drains, so a
         * pathological queue can't loop forever within one call. */
        private const val MAX_BATCHES_PER_CALL = 20
        private const val BACKOFF_BASE_MS = 2_000L
        private const val BACKOFF_CAP_MS = 5 * 60 * 1_000L
        private const val BACKOFF_JITTER_MS = 500L

        /** Slack past the backoff gate, so the retry can't land a tick early. */
        private const val RETRY_SLACK_MS = 50L

        /** Depth [isPayloadFailure] walks a `cause` chain before giving up. */
        private const val CAUSE_CHAIN_LIMIT = 5
    }
}
