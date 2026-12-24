package com.bissbilanz.android.training

import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.generated.model.TrainingItem
import com.bissbilanz.api.generated.model.TrainingSession
import com.bissbilanz.repository.TrainingRepository
import com.bissbilanz.training.WorkoutEvent
import com.bissbilanz.training.WorkoutState
import com.bissbilanz.training.applyEvent
import com.bissbilanz.training.lastDoneAt
import com.bissbilanz.training.newWorkout
import com.bissbilanz.training.settle
import com.bissbilanz.training.suggestedEnd
import com.bissbilanz.training.toSession
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.datetime.TimeZone
import kotlinx.datetime.todayIn
import java.io.IOException
import kotlin.time.Clock
import kotlin.time.Duration
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Instant

/**
 * The running workout of this device. Every tap goes through [WorkoutState.applyEvent] and is
 * written to [file] as a whole, so a process that dies loses nothing; the server gets a copy
 * now and then and the finished workout goes through the repository like any other write.
 */
class WorkoutStore(
    private val file: WorkoutDraftFile,
    private val repository: TrainingRepository,
    private val assets: TrainingAssets,
    private val errorReporter: ErrorReporter,
    private val scope: CoroutineScope,
    /** One at a time and in order: the newest state is always the last one written. */
    private val writer: CoroutineDispatcher = Dispatchers.IO.limitedParallelism(1),
) {
    private val draft = MutableStateFlow<WorkoutDraft?>(null)
    private val _workout = MutableStateFlow<WorkoutState?>(null)
    val workout: StateFlow<WorkoutState?> = _workout.asStateFlow()

    /** False until the stored workout was read. */
    private val _loaded = MutableStateFlow(false)
    val loaded: StateFlow<Boolean> = _loaded.asStateFlow()

    /** True while the last tap could not be written: the workout then lives in memory only. */
    private val _unsaved = MutableStateFlow(false)
    val unsaved: StateFlow<Boolean> = _unsaved.asStateFlow()

    private val changes = Mutex()
    private val reading =
        scope.async(writer, CoroutineStart.LAZY) {
            try {
                file.read()
            } catch (e: IOException) {
                errorReporter.captureException(e)
                null
            }
        }

    suspend fun load() {
        val stored = reading.await()
        changes.withLock { publishStored(stored) }
    }

    private fun publishStored(stored: WorkoutDraft?) {
        if (_loaded.value) return
        publish(stored)
        _loaded.value = true
    }

    private fun publish(next: WorkoutDraft?) {
        draft.value = next
        _workout.value = next?.state
    }

    private fun store(next: WorkoutDraft) {
        publish(next)
        scope.launch(writer) {
            val latest = draft.value ?: return@launch
            try {
                file.write(latest)
                _unsaved.value = false
            } catch (e: IOException) {
                _unsaved.value = true
                errorReporter.captureException(e)
            }
        }
    }

    /** Starts a workout, or returns the one that already runs. */
    suspend fun start(
        name: String? = null,
        items: List<TrainingItem> = emptyList(),
    ): WorkoutState {
        load()
        return changes.withLock {
            draft.value?.state ?: run {
                val date = Clock.System.todayIn(TimeZone.currentSystemDefault()).toString()
                val state = newWorkout(now(), date, repository.bodyWeightOn(date), name, items)
                store(WorkoutDraft(state))
                state
            }
        }
    }

    /** Applies one tap; false when it was ignored. */
    fun dispatch(event: WorkoutEvent): Boolean {
        val running = draft.value ?: return false
        val state = running.state.applyEvent(event, now())
        store(running.copy(state = state))
        return state.doc.rev != running.state.doc.rev
    }

    fun setNotes(notes: String?) {
        val running = draft.value ?: return
        val doc = running.state.doc
        store(running.copy(state = running.state.copy(doc = doc.copy(notes = notes, rev = doc.rev + 1))))
    }

    /** Closes holds and rests that are over; true when a hold just completed its set. */
    fun settle(): Boolean {
        val running = draft.value ?: return false
        val state = running.state.settle(now())
        if (state == running.state) return false
        store(running.copy(state = state))
        return state.doc.rev != running.state.doc.rev
    }

    /** Sends a copy of the running workout, e.g. when its screen is left; the caller need not stay. */
    fun upload() = launchReporting { changes.withLock { uploadCopy() } }

    private suspend fun uploadCopy() {
        val running = draft.value ?: return
        val empty =
            running.state.doc.items
                .isEmpty()
        if (empty && running.uploadedAt == null) return
        val sentAgo = running.uploadedAt?.let { now() - it }
        if (sentAgo != null && sentAgo < UPLOAD_EVERY.inWholeMilliseconds) return
        store(running.copy(uploadedAt = now()))
        repository.saveSession(running.state.toSession(null))
    }

    /** Ends the workout and stores it; the running copy goes only once that has worked. */
    suspend fun finish(at: String? = null): TrainingSession? =
        change {
            val running = draft.value ?: return@change null
            val session = running.state.applyEvent(WorkoutEvent.Finish(at), now()).toSession(assets.catalog())
            repository.saveSession(session)
            forget()
            session
        }

    suspend fun discard() =
        change {
            val running = draft.value
            forget()
            if (running?.uploadedAt != null) repository.deleteSession(running.state.id)
        }

    /** Finishes a workout nobody has touched for a day; one without a set is dropped. */
    fun closeForgotten() =
        launchReporting {
            load()
            val state = draft.value?.state
            if (state != null && state.quietFor(now()) >= FINISH_AFTER) {
                if (state.lastDoneAt() == null) discard() else finish(state.suggestedEnd())
            }
        }

    private fun launchReporting(block: suspend () -> Unit) {
        scope.launch {
            try {
                block()
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                errorReporter.captureException(e)
            }
        }
    }

    suspend fun wipe() =
        change {
            publish(null)
            withContext(writer) { file.wipe() }
        }

    /** A finish or discard is never cut in half by the screen that asked for it going away. */
    private suspend fun <T> change(block: suspend () -> T): T {
        load()
        return withContext(NonCancellable) { changes.withLock { block() } }
    }

    private suspend fun forget() {
        publish(null)
        withContext(writer) { file.delete() }
    }

    companion object {
        /** While a workout runs, the server gets a copy at most this often. */
        private val UPLOAD_EVERY = 5.minutes

        /** After this long without a set the app asks whether the workout still runs. */
        val FORGOTTEN_AFTER = 2.hours

        /** After this long it finishes the workout itself, with the time of the last set. */
        private val FINISH_AFTER = 24.hours

        private fun now() = Clock.System.now().toEpochMilliseconds()
    }
}

/** How long ago the last set was closed, or the workout started. */
fun WorkoutState.quietFor(now: Long): Duration = (now - (lastDoneAt() ?: Instant.parse(startedAt).toEpochMilliseconds())).milliseconds

/**
 * Still running, here or on another device. A copy without news for some hours is a workout
 * that was never finished and opens like any past one.
 */
fun TrainingSession.isLive(now: Long): Boolean =
    endedAt == null &&
        (now - Instant.parse(updatedAt ?: startedAt).toEpochMilliseconds()).milliseconds < WorkoutStore.FORGOTTEN_AFTER
