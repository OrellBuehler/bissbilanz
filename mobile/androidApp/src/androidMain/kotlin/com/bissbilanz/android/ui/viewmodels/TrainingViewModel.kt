package com.bissbilanz.android.ui.viewmodels

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.training.TrainingAssets
import com.bissbilanz.android.training.WorkoutStore
import com.bissbilanz.api.generated.model.TrainingExercise
import com.bissbilanz.api.generated.model.TrainingItem
import com.bissbilanz.api.generated.model.TrainingSession
import com.bissbilanz.repository.PreferencesRepository
import com.bissbilanz.repository.TrainingRepository
import com.bissbilanz.training.EffortPrompt
import com.bissbilanz.training.EffortScale
import com.bissbilanz.training.ExerciseInfo
import com.bissbilanz.training.LastTime
import com.bissbilanz.training.LocalizedText
import com.bissbilanz.training.TrainingCatalog
import com.bissbilanz.training.TrainingLibrary
import com.bissbilanz.training.WorkoutEvent
import com.bissbilanz.training.WorkoutState
import com.bissbilanz.training.addPastItem
import com.bissbilanz.training.edited
import com.bissbilanz.training.findSet
import com.bissbilanz.training.newTrainingItem
import com.bissbilanz.training.removePastItem
import com.bissbilanz.training.repeatItems
import com.bissbilanz.training.withResults
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** How the account wants effort asked and shown. */
data class EffortSettings(
    val prompt: EffortPrompt = EffortPrompt.LAST,
    val scale: EffortScale = EffortScale.LEFT,
)

/** The training screens: the running workout, the past ones, the exercises and their catalogue. */
class TrainingViewModel(
    private val repository: TrainingRepository,
    private val store: WorkoutStore,
    private val assets: TrainingAssets,
    preferences: PreferencesRepository,
    private val errorReporter: ErrorReporter,
) : ViewModel() {
    /** Newest first; null until they were read. */
    val sessions: StateFlow<List<TrainingSession>?> = repository.sessions().state(null)
    val ownExercises: StateFlow<List<TrainingExercise>?> = repository.exercises().state(null)
    val catalog: StateFlow<TrainingCatalog?> = flow { emit(assets.catalog()) }.state(null)
    val howTo: StateFlow<Map<String, LocalizedText>> = flow { emit(assets.howTo()) }.state(emptyMap())
    val effort: StateFlow<EffortSettings> =
        preferences
            .preferences()
            .map { EffortSettings(EffortPrompt.of(it?.effortPrompt), EffortScale.of(it?.effortScale)) }
            .state(EffortSettings())

    val workout: StateFlow<WorkoutState?> = store.workout
    val workoutLoaded: StateFlow<Boolean> = store.loaded
    val workoutUnsaved: StateFlow<Boolean> = store.unsaved

    /** The set that was to be closed without the weight its exercise needs. */
    private val _weightMissing = MutableStateFlow<String?>(null)
    val weightMissing: StateFlow<String?> = _weightMissing.asStateFlow()

    private val _message = MutableStateFlow<UiMessage?>(null)
    val message: StateFlow<UiMessage?> = _message.asStateFlow()

    /** Edits of a past workout are read, changed and stored one after the other. */
    private val edits = Mutex()
    private var busy = false

    init {
        launchReporting { store.load() }
    }

    suspend fun refresh() = repository.refresh()

    fun sessionsOn(date: String): Flow<List<TrainingSession>> = repository.sessionsOn(date)

    fun closeForgotten() = store.closeForgotten()

    /** Starts an empty workout, or [from] again with today's starting values. */
    fun start(
        library: TrainingLibrary?,
        from: TrainingSession? = null,
        onStarted: () -> Unit,
    ) = launchOnce {
        val items =
            if (from != null && library != null) {
                from.repeatItems(library.catalog.rules, { library[it]?.info }, { repository.lastTime(it) })
            } else {
                emptyList()
            }
        store.start(from?.doc?.name, items)
        onStarted()
    }

    fun dispatch(event: WorkoutEvent): Boolean = store.dispatch(event)

    /** Closes a set with the values shown for it; one that lacks its weight becomes [weightMissing]. */
    fun closeSet(
        setId: String,
        needsWeight: Boolean,
        prompt: EffortPrompt,
    ): Boolean {
        val done = store.dispatch(WorkoutEvent.Done(setId, needsWeight, prompt))
        val lacksWeight =
            !done &&
                needsWeight &&
                store.workout.value
                    ?.findSet(setId)
                    ?.second
                    ?.actual
                    ?.kg == null
        _weightMissing.value = setId.takeIf { lacksWeight }
        return done
    }

    fun settle(): Boolean = store.settle()

    fun setWorkoutNotes(notes: String) = store.setNotes(notes.ifBlank { null })

    fun upload() = store.upload()

    fun finish(onFinished: (TrainingSession?) -> Unit) = launchOnce { onFinished(store.finish()) }

    fun discard(onDiscarded: () -> Unit) =
        launchOnce {
            store.discard()
            onDiscarded()
        }

    /** Ends the workout nobody finished at its last set, or drops it when none is done. */
    fun finishForgotten() =
        launchOnce {
            if (!store.finishForgotten()) _message.value = UiMessage(R.string.training_server_unreachable)
        }

    /** Adds [info] with the sets of last time to the running workout, or puts it in the place of [swapping]. */
    fun addExercise(
        info: ExerciseInfo,
        library: TrainingLibrary,
        swapping: String?,
    ) = launchReporting {
        val item = newTrainingItem(info, repository.lastTime(info.id), library.catalog.rules)
        store.dispatch(if (swapping != null) WorkoutEvent.SwapItem(swapping, item) else WorkoutEvent.AddItem(item))
    }

    suspend fun lastTime(
        exerciseId: String,
        exceptSessionId: String?,
    ): LastTime? = repository.lastTime(exerciseId, exceptSessionId)

    suspend fun bodyWeightOn(date: String): Double? = repository.bodyWeightOn(date)

    /** Applies [events] to a workout of the past. */
    fun edit(
        sessionId: String,
        vararg events: WorkoutEvent,
    ) = launchReporting { change(sessionId, events.toList()) }

    private suspend fun change(
        sessionId: String,
        events: List<WorkoutEvent>,
    ) {
        val catalog = assets.catalog()
        edits.withLock {
            repository.session(sessionId)?.let { repository.saveSession(it.edited(events, catalog)) }
        }
    }

    /** Stores a workout that was entered afterwards, with the body weight of its day. */
    fun enterPast(
        session: TrainingSession,
        onSaved: () -> Unit,
    ) = launchOnce {
        val weighed = session.copy(doc = session.doc.copy(bodyWeightKg = repository.bodyWeightOn(session.date)))
        repository.saveSession(weighed.withResults(assets.catalog()))
        onSaved()
    }

    /** Adds [info] with the sets of last time to a workout of the past. */
    fun addPastExercise(
        sessionId: String,
        info: ExerciseInfo,
        library: TrainingLibrary,
        onAdded: (TrainingItem) -> Unit,
    ) = launchReporting {
        val item = newTrainingItem(info, repository.lastTime(info.id, sessionId), library.catalog.rules)
        change(sessionId, addPastItem(item, info.needsWeight))
        onAdded(item)
    }

    fun removePastExercise(
        sessionId: String,
        item: TrainingItem,
    ) = launchReporting { change(sessionId, removePastItem(item)) }

    fun save(
        session: TrainingSession,
        onSaved: () -> Unit,
    ) = launchOnce {
        edits.withLock { repository.saveSession(session) }
        onSaved()
    }

    fun delete(
        sessionId: String,
        onDeleted: () -> Unit,
    ) = launchOnce {
        edits.withLock { repository.deleteSession(sessionId) }
        onDeleted()
    }

    fun saveExercise(
        exercise: TrainingExercise,
        onSaved: () -> Unit = {},
    ) = launchOnce {
        repository.saveExercise(exercise)
        onSaved()
    }

    fun showMessage(message: UiMessage) {
        _message.value = message
    }

    fun clearMessage() {
        _message.value = null
    }

    private fun launchReporting(block: suspend () -> Unit) {
        viewModelScope.launch {
            try {
                block()
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                _message.value = UiMessage(R.string.training_error)
            }
        }
    }

    /** [launchReporting] for a button that must not run twice. */
    private fun launchOnce(block: suspend () -> Unit) {
        if (busy) return
        busy = true
        launchReporting {
            try {
                block()
            } finally {
                busy = false
            }
        }
    }

    private fun <T> Flow<T>.state(initial: T): StateFlow<T> = stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), initial)
}

/** The catalogue with the user's own exercises, in the language of the app; null until it was read. */
@Composable
fun TrainingViewModel.library(): TrainingLibrary? {
    val catalog by catalog.collectAsStateWithLifecycle()
    val own by ownExercises.collectAsStateWithLifecycle()
    val language = stringResource(R.string.content_language)
    return remember(catalog, own, language) {
        catalog?.let { shipped -> own?.let { TrainingLibrary(shipped, it, language) } }
    }
}
