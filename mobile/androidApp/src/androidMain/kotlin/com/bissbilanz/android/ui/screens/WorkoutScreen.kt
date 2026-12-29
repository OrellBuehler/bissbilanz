package com.bissbilanz.android.ui.screens

import android.media.AudioManager
import android.media.ToneGenerator
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.navigation.NavController
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.training.WorkoutAlerts
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.BottomActionBar
import com.bissbilanz.android.ui.components.ChoiceRow
import com.bissbilanz.android.ui.components.DestructiveButton
import com.bissbilanz.android.ui.components.DialogAction
import com.bissbilanz.android.ui.components.DialogActionTone
import com.bissbilanz.android.ui.components.EmptyState
import com.bissbilanz.android.ui.components.Eyebrow
import com.bissbilanz.android.ui.components.FormNote
import com.bissbilanz.android.ui.components.HeaderIconAction
import com.bissbilanz.android.ui.components.LedgerAlertDialog
import com.bissbilanz.android.ui.components.LedgerBottomSheet
import com.bissbilanz.android.ui.components.LedgerDetailRow
import com.bissbilanz.android.ui.components.LedgerDropdownMenu
import com.bissbilanz.android.ui.components.LedgerSheetContent
import com.bissbilanz.android.ui.components.LedgerTextField
import com.bissbilanz.android.ui.components.LinkAction
import com.bissbilanz.android.ui.components.LoadingScreen
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.SecondaryButton
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.SettingActionRow
import com.bissbilanz.android.ui.components.TopBarCloseAction
import com.bissbilanz.android.ui.components.training.EffortPicker
import com.bissbilanz.android.ui.components.training.ExerciseDetails
import com.bissbilanz.android.ui.components.training.ExercisePickerSheet
import com.bissbilanz.android.ui.components.training.MenuLine
import com.bissbilanz.android.ui.components.training.OwnExerciseSheet
import com.bissbilanz.android.ui.components.training.RestStrip
import com.bissbilanz.android.ui.components.training.SetRow
import com.bissbilanz.android.ui.components.training.SetTicks
import com.bissbilanz.android.ui.components.training.ValueStepper
import com.bissbilanz.android.ui.components.training.WorkoutAlertNotice
import com.bissbilanz.android.ui.components.training.WorkoutExercisesSheet
import com.bissbilanz.android.ui.components.training.WorkoutSummary
import com.bissbilanz.android.ui.components.training.clockText
import com.bissbilanz.android.ui.components.training.hasExtraWeight
import com.bissbilanz.android.ui.components.training.nameOf
import com.bissbilanz.android.ui.components.training.setCount
import com.bissbilanz.android.ui.components.training.setLabel
import com.bissbilanz.android.ui.components.training.setsText
import com.bissbilanz.android.ui.components.training.weightText
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.rememberHaptic
import com.bissbilanz.android.ui.viewmodels.EffortSettings
import com.bissbilanz.android.ui.viewmodels.TrainingViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.android.ui.viewmodels.library
import com.bissbilanz.api.generated.model.TrainingItem
import com.bissbilanz.api.generated.model.TrainingSet
import com.bissbilanz.training.EffortScale
import com.bissbilanz.training.ExerciseInfo
import com.bissbilanz.training.HoldSide
import com.bissbilanz.training.ItemMode
import com.bissbilanz.training.LastTime
import com.bissbilanz.training.SetField
import com.bissbilanz.training.SetKind
import com.bissbilanz.training.SetStatus
import com.bissbilanz.training.TrainingLibrary
import com.bissbilanz.training.WorkoutEvent
import com.bissbilanz.training.WorkoutHold
import com.bissbilanz.training.WorkoutPhase
import com.bissbilanz.training.WorkoutRest
import com.bissbilanz.training.WorkoutState
import com.bissbilanz.training.effortLabel
import com.bissbilanz.training.findSet
import com.bissbilanz.training.nextSetId
import com.bissbilanz.training.phaseAt
import com.bissbilanz.training.weightStepOf
import kotlinx.coroutines.delay
import org.koin.androidx.compose.koinViewModel
import org.koin.compose.koinInject
import java.util.UUID
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.roundToInt
import kotlin.time.Clock
import kotlin.time.Instant

private const val TICK_MS = 250L

/** An end that passed longer ago was missed, not watched, and stays silent. */
private const val WATCHED_MS = 3000L
private const val SECOND_MS = 1000.0
private const val SECONDS_PER_MINUTE = 60
private const val TONE_VOLUME = 80
private const val TONE_MS = 350
private const val MAX_NOTE = 1000
private val REST_CHOICES = listOf(0, 30, 45, 60, 90, 120, 150, 180, 240, 300)
private val STEP_CHOICES = listOf(0.5, 1.0, 1.25, 2.0, 2.5, 4.0, 5.0, 10.0)

private fun millis(iso: String) = Instant.parse(iso).toEpochMilliseconds()

/** The sheets and dialogs over the workout, one at a time. */
private enum class Over { LIST, PICKER, OWN, DETAILS, DISCARD }

/**
 * The running workout, one set at a time: what is to be done with large steppers, Done in the
 * bottom bar, and the rest counting down over it. The screen stays on while it is open.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WorkoutScreen(navController: NavController) {
    val viewModel: TrainingViewModel = koinViewModel()
    val alerts: WorkoutAlerts = koinInject()
    val workout by viewModel.workout.collectAsStateWithLifecycle()
    val loaded by viewModel.workoutLoaded.collectAsStateWithLifecycle()
    val unsaved by viewModel.workoutUnsaved.collectAsStateWithLifecycle()
    val effort by viewModel.effort.collectAsStateWithLifecycle()
    val sessions by viewModel.sessions.collectAsStateWithLifecycle()
    val howTo by viewModel.howTo.collectAsStateWithLifecycle()
    val message by viewModel.message.collectAsStateWithLifecycle()
    val library = viewModel.library()
    val snackbarHostState = remember { SnackbarHostState() }

    var now by remember { mutableLongStateOf(Clock.System.now().toEpochMilliseconds()) }
    var over by rememberSaveable { mutableStateOf<Over?>(null) }
    var swapping by rememberSaveable { mutableStateOf<String?>(null) }

    // Stays the exercise they were opened for, though a hold may end and the next one begin.
    var detailsFor by rememberSaveable { mutableStateOf<String?>(null) }
    var ownName by rememberSaveable { mutableStateOf("") }
    var summaryOpen by rememberSaveable { mutableStateOf(false) }

    // Finished or dropped: the screen slides away without "not on this device".
    var leaving by remember { mutableStateOf(false) }

    UiMessageSnackbar(message, snackbarHostState, viewModel::clearMessage)
    KeepScreenOn()
    WorkoutTicker(viewModel) { now = it }
    LifecycleStartEffect(alerts) {
        alerts.watched = true
        onStopOrDispose { alerts.watched = false }
    }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { viewModel.upload() }
    // After a long break another device may have finished or deleted the workout.
    LifecycleEventEffect(Lifecycle.Event.ON_START) { viewModel.closeForgotten() }

    var shown by remember { mutableStateOf(false) }
    val state = workout
    if (state == null) {
        LaunchedEffect(Unit) { if (shown && !leaving) navController.popBackStack() }
        MissingWorkout(waiting = !loaded || leaving || shown) { navController.popBackStack() }
        return
    }
    LaunchedEffect(Unit) { shown = true }

    val phase by remember(state) { derivedStateOf { state.phaseAt(now) } }
    val current = (state.hold?.setId ?: state.nextSetId())?.let { state.findSet(it) }
    val complete = phase == WorkoutPhase.COMPLETE && state.doc.items.isNotEmpty()
    val showSummary = summaryOpen || complete
    val anyDone = state.doc.items.any { item -> item.sets.any { it.status == SetStatus.DONE } }
    val elapsed = { ((now - millis(state.startedAt)) / SECOND_MS).toInt().coerceAtLeast(0) }

    BackHandler(enabled = summaryOpen && !complete) { summaryOpen = false }

    fun openPicker(itemId: String? = null) {
        swapping = itemId
        over = Over.PICKER
    }

    fun add(info: ExerciseInfo) {
        if (library == null) return
        viewModel.addExercise(info, library, swapping)
        over = null
        summaryOpen = false
    }

    fun finish() {
        leaving = true
        viewModel.finish { session ->
            if (session == null) {
                navController.popBackStack()
            } else {
                navController.navigate("training/session/${session.id}") { popUpTo("training/workout") { inclusive = true } }
            }
        }
    }

    Scaffold(
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
        topBar = {
            AppTopBar(
                title = {},
                navigationIcon = { TopBarCloseAction({ navController.popBackStack() }) },
                actions = {
                    Text(clockText(elapsed()), style = Ledger.type.rowValueLarge, color = Ledger.colors.secondary)
                    WorkoutMenu(
                        onList = { over = Over.LIST },
                        onAdd = { openPicker() },
                        onSkipSet =
                            current
                                ?.takeIf { phase != WorkoutPhase.HOLDING && !showSummary }
                                ?.let { (_, set) -> { viewModel.dispatch(WorkoutEvent.SkipSet(set.id)) } },
                        onFinish = if (showSummary) null else ({ summaryOpen = true }),
                        onDiscard = { over = Over.DISCARD },
                    )
                },
            )
        },
        bottomBar = {
            BottomActionBar {
                if (showSummary) {
                    if (!complete) {
                        SecondaryButton(stringResource(R.string.action_back), { summaryOpen = false }, large = true)
                    }
                    if (anyDone) {
                        PrimaryButton(stringResource(R.string.training_finish), ::finish, Modifier.weight(1f), large = true)
                    } else {
                        SecondaryButton(
                            text = stringResource(R.string.training_discard),
                            onClick = { over = Over.DISCARD },
                            modifier = Modifier.weight(1f),
                            large = true,
                        )
                    }
                } else if (current == null) {
                    PrimaryButton(stringResource(R.string.training_add_exercise), { openPicker() }, Modifier.weight(1f), large = true)
                } else {
                    SetActions(state, current, phase, { now }, viewModel, library, effort)
                }
            }
        },
    ) { padding ->
        Column(
            modifier =
                Modifier
                    .fillMaxSize()
                    .padding(padding)
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = Dimens.ScreenPadding)
                    .padding(top = 4.dp, bottom = Dimens.ScreenPadding),
        ) {
            if (unsaved) {
                FormNote(stringResource(R.string.training_not_stored), Modifier.padding(bottom = 12.dp), isError = true)
            }
            if (phase == WorkoutPhase.RESTING) WorkoutAlertNotice()
            if (showSummary) {
                Text(
                    stringResource(if (complete) R.string.training_all_done else R.string.training_summary),
                    style = Ledger.type.titleLarge,
                    color = Ledger.colors.ink,
                    modifier = Modifier.semantics { heading() },
                )
                Spacer(Modifier.height(Dimens.HeaderGap))
                WorkoutSummary(
                    workout = state,
                    library = library,
                    elapsedSeconds = elapsed,
                    effort = effort,
                    onEvent = { viewModel.dispatch(it) },
                    onNotes = viewModel::setWorkoutNotes,
                    onAdd = { openPicker() },
                    onPick = {
                        viewModel.dispatch(WorkoutEvent.Pick(it))
                        summaryOpen = false
                    },
                )
            } else if (current == null) {
                Text(stringResource(R.string.training_running_empty), style = Ledger.type.titleLarge, color = Ledger.colors.ink)
                FormNote(stringResource(R.string.training_add_first), Modifier.padding(top = 8.dp))
            } else {
                CurrentSet(
                    state = state,
                    current = current,
                    phase = phase,
                    now = { now },
                    library = library,
                    effort = effort,
                    viewModel = viewModel,
                    onDetails = {
                        detailsFor = current.first.id
                        over = Over.DETAILS
                    },
                    onList = { over = Over.LIST },
                )
            }
        }
    }

    when (over) {
        Over.LIST -> {
            WorkoutExercisesSheet(
                items = state.doc.items,
                library = library,
                currentItemId = current?.first?.id,
                onEvent = {
                    viewModel.dispatch(it)
                    if (it is WorkoutEvent.Pick) summaryOpen = false
                },
                onAdd = { openPicker() },
                onSwap = { openPicker(it) },
                onDismiss = { over = null },
            )
        }

        Over.PICKER -> {
            if (library != null) {
                ExercisePickerSheet(
                    title = stringResource(if (swapping != null) R.string.training_swap else R.string.training_add_exercise),
                    library = library,
                    sessions = sessions.orEmpty(),
                    onPick = { add(it.info) },
                    onCreate = {
                        ownName = it
                        over = Over.OWN
                    },
                    onDismiss = { over = null },
                )
            }
        }

        Over.OWN -> {
            if (library != null) {
                OwnExerciseSheet(
                    library = library,
                    exercise = null,
                    initialName = ownName,
                    onSave = { exercise -> viewModel.saveExercise(exercise) { add(ExerciseInfo.of(exercise, library.catalog.rules)) } },
                    onDismiss = { over = Over.PICKER },
                )
            }
        }

        Over.DETAILS -> {
            state.doc.items.find { it.id == detailsFor }?.let { item ->
                ItemSheet(
                    item = item,
                    library = library,
                    onEvent = { viewModel.dispatch(it) },
                    onDismiss = { over = null },
                ) { shipped ->
                    ExerciseDetails(item.exerciseId, shipped, howTo, sessions.orEmpty(), onOpenSession = null)
                }
            }
        }

        Over.DISCARD -> {
            LedgerAlertDialog(
                onDismissRequest = { over = null },
                title = stringResource(R.string.training_discard_title),
                text = stringResource(R.string.training_discard_description),
                dismissButton = { DialogAction(stringResource(R.string.training_keep), { over = null }, tone = DialogActionTone.Dismiss) },
                confirmButton = {
                    DialogAction(
                        stringResource(R.string.training_discard),
                        {
                            over = null
                            leaving = true
                            viewModel.discard { navController.popBackStack() }
                        },
                        tone = DialogActionTone.Destructive,
                    )
                },
            )
        }

        null -> {}
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MissingWorkout(
    waiting: Boolean,
    onClose: () -> Unit,
) {
    Scaffold(topBar = { AppTopBar(title = stringResource(R.string.training_workout), onBack = onClose) }) { padding ->
        Box(modifier = Modifier.padding(padding)) {
            if (waiting) LoadingScreen() else EmptyState(stringResource(R.string.training_not_found))
        }
    }
}

@Composable
private fun KeepScreenOn() {
    val view = LocalView.current
    DisposableEffect(view) {
        val previous = view.keepScreenOn
        view.keepScreenOn = true
        onDispose { view.keepScreenOn = previous }
    }
}

/** Moves the clocks of the screen and tells when a rest or a hold ends while it is watched. */
@Composable
private fun WorkoutTicker(
    viewModel: TrainingViewModel,
    onTick: (Long) -> Unit,
) {
    val errorReporter: ErrorReporter = koinInject()
    val haptic = rememberHaptic()
    val lifecycleOwner = LocalLifecycleOwner.current
    LaunchedEffect(viewModel, lifecycleOwner) {
        lifecycleOwner.repeatOnLifecycle(Lifecycle.State.STARTED) {
            var before = Clock.System.now().toEpochMilliseconds()
            while (true) {
                val workout = viewModel.workout.value
                val ends = listOfNotNull(workout?.rest?.endsAt, workout?.hold?.endsAt).map(::millis)
                viewModel.settle()
                val now = Clock.System.now().toEpochMilliseconds()
                if (ends.any { it > before && it <= now && now - it < WATCHED_MS }) {
                    haptic(HapticFeedbackType.LongPress)
                    playEndTone(errorReporter)
                }
                onTick(now)
                before = now
                delay(TICK_MS)
            }
        }
    }
}

/** On the notification stream, so a silenced phone stays silent. */
private suspend fun playEndTone(errorReporter: ErrorReporter) {
    val tone =
        try {
            ToneGenerator(AudioManager.STREAM_NOTIFICATION, TONE_VOLUME)
        } catch (e: RuntimeException) {
            // No free audio track: the haptic has to do.
            errorReporter.captureException(e)
            return
        }
    try {
        tone.startTone(ToneGenerator.TONE_PROP_BEEP2, TONE_MS)
        delay(TONE_MS.toLong())
    } finally {
        tone.release()
    }
}

@Composable
private fun WorkoutMenu(
    onList: () -> Unit,
    onAdd: () -> Unit,
    onSkipSet: (() -> Unit)?,
    onFinish: (() -> Unit)?,
    onDiscard: () -> Unit,
) {
    var open by remember { mutableStateOf(false) }
    val close = { open = false }
    Box {
        HeaderIconAction(Icons.Default.MoreVert, stringResource(R.string.food_package_more), { open = true })
        LedgerDropdownMenu(expanded = open, onDismissRequest = close) {
            MenuLine(stringResource(R.string.training_all_exercises), close, onClick = onList)
            MenuLine(stringResource(R.string.training_add_exercise), close, onClick = onAdd)
            onSkipSet?.let { MenuLine(stringResource(R.string.training_skip_set), close, onClick = it) }
            onFinish?.let { MenuLine(stringResource(R.string.training_finish), close, onClick = it) }
            MenuLine(stringResource(R.string.training_discard), close, destructive = true, onClick = onDiscard)
        }
    }
}

/** The one thing to do next: the values of the set, the last time, how hard it was, its set list. */
@Composable
private fun CurrentSet(
    state: WorkoutState,
    current: Pair<TrainingItem, TrainingSet>,
    phase: WorkoutPhase,
    now: () -> Long,
    library: TrainingLibrary?,
    effort: EffortSettings,
    viewModel: TrainingViewModel,
    onDetails: () -> Unit,
    onList: () -> Unit,
) {
    val (item, set) = current
    var openSet by rememberSaveable { mutableStateOf<String?>(null) }
    val send: (WorkoutEvent) -> Unit = { viewModel.dispatch(it) }

    Eyebrow(stringResource(R.string.training_exercise_of, state.doc.items.indexOf(item) + 1, state.doc.items.size))
    Text(
        library.nameOf(item),
        style = Ledger.type.titleLarge,
        color = Ledger.colors.ink,
        modifier =
            Modifier
                .clickable(onClick = onDetails)
                .padding(top = 2.dp, bottom = 10.dp)
                .semantics { heading() },
    )
    SetPosition(item, set)
    if (phase == WorkoutPhase.HOLDING) {
        state.hold?.let { HoldFigure(it, now) }
    } else {
        // A field that is being typed in must not carry its text over to the next set.
        key(set.id) { SetValues(item, set, library, viewModel) }
    }
    LastTimeRow(item, library, state.id, viewModel, onDetails)
    LatestEffort(state, library, effort.scale, send)
    Spacer(Modifier.height(Dimens.CardGap))
    SetList(item, set, library.hasExtraWeight(item), effort.scale, openSet, { openSet = it }, send)
    Spacer(Modifier.height(18.dp))
    NextRow(state, item, library, onList)
}

@Composable
private fun SetPosition(
    item: TrainingItem,
    set: TrainingSet,
) {
    val sameKind = item.sets.filter { it.kind == set.kind }
    val position =
        stringResource(
            if (set.kind == SetKind.WARMUP) R.string.training_warmup_of else R.string.training_set_of,
            sameKind.indexOf(set) + 1,
            sameKind.size,
        )
    Column(modifier = Modifier.padding(top = 4.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row {
            Text(position, style = Ledger.type.bodyDense, color = Ledger.colors.ink)
            if (item.group != null) {
                Text(" · ${stringResource(R.string.training_superset)}", style = Ledger.type.bodyDense, color = Ledger.colors.secondary)
            }
        }
        SetTicks(item.sets, set.id)
        item.note?.let { FormNote(it) }
    }
}

@Composable
private fun HoldFigure(
    hold: WorkoutHold,
    now: () -> Long,
) {
    val end = hold.endsAt
    val seconds =
        if (end != null) ceil((millis(end) - now()) / SECOND_MS).toInt() else ((now() - millis(hold.startedAt)) / SECOND_MS).toInt()
    Column(
        modifier = Modifier.fillMaxWidth().padding(vertical = 32.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(
            stringResource(
                when (hold.side) {
                    HoldSide.LEFT -> R.string.training_left
                    HoldSide.RIGHT -> R.string.training_right
                    null -> R.string.training_time
                },
            ),
            style = Ledger.type.label,
            color = Ledger.colors.secondary,
        )
        Text(clockText(max(0, seconds)), style = Ledger.type.display, color = Ledger.colors.ink)
    }
}

@Composable
private fun SetValues(
    item: TrainingItem,
    set: TrainingSet,
    library: TrainingLibrary?,
    viewModel: TrainingViewModel,
) {
    val info = library?.get(item.exerciseId)?.info
    val extraWeight = library.hasExtraWeight(item)
    val kg = set.actual?.kg
    var extraWeightFor by rememberSaveable { mutableStateOf<String?>(null) }
    val weightMissing by viewModel.weightMissing.collectAsStateWithLifecycle()
    val missing = weightMissing == set.id && kg == null
    val weightFocus = remember { FocusRequester() }
    LaunchedEffect(missing) { if (missing) weightFocus.requestFocus() }

    fun adjust(
        field: SetField,
        delta: Double,
    ) {
        viewModel.dispatch(WorkoutEvent.Adjust(set.id, field, delta, signed = field == SetField.KG && extraWeight))
    }

    fun type(
        field: SetField,
        value: Double?,
    ) {
        viewModel.dispatch(WorkoutEvent.Edit(set.id, mapOf(field to value)))
    }

    val takesWeight = item.mode == ItemMode.REPS || item.mode == ItemMode.SECONDS
    val showWeight = takesWeight && (!extraWeight || (kg != null && kg != 0.0) || extraWeightFor == item.id)
    if (showWeight) {
        ValueStepper(
            label = stringResource(if (extraWeight) R.string.training_extra_weight else R.string.training_weight),
            unit = "kg",
            hint =
                when {
                    missing -> stringResource(R.string.training_enter_weight)
                    extraWeight -> stringResource(R.string.training_extra_weight_hint)
                    else -> null
                },
            value = kg,
            step = item.weightStepOf(info),
            signed = extraWeight,
            isError = missing,
            focusRequester = weightFocus,
            onStep = {
                extraWeightFor = item.id
                adjust(SetField.KG, it)
            },
            onType = {
                extraWeightFor = item.id
                type(SetField.KG, it)
            },
        )
    }
    when (item.mode) {
        ItemMode.REPS -> {
            ValueStepper(
                label = stringResource(if (item.perSide) R.string.training_reps_per_side else R.string.training_reps_label),
                value = set.actual?.reps?.toDouble(),
                step = 1.0,
                onStep = { adjust(SetField.REPS, it) },
                onType = { type(SetField.REPS, it?.roundToInt()?.toDouble()) },
            )
        }

        ItemMode.SECONDS -> {
            ValueStepper(
                label = stringResource(R.string.training_time),
                unit = stringResource(R.string.training_seconds_unit),
                value = set.actual?.seconds?.toDouble(),
                step = 5.0,
                onStep = { adjust(SetField.SECONDS, it) },
                onType = { type(SetField.SECONDS, it?.roundToInt()?.toDouble()) },
            )
        }

        else -> {
            ValueStepper(
                label = stringResource(R.string.training_time),
                unit = stringResource(R.string.training_minutes_unit),
                value = set.actual?.seconds?.let { (it / 6.0).roundToInt() / 10.0 },
                step = 1.0,
                onStep = { adjust(SetField.SECONDS, it * SECONDS_PER_MINUTE) },
                onType = { minutes -> type(SetField.SECONDS, minutes?.let { (it * SECONDS_PER_MINUTE).roundToInt().toDouble() }) },
            )
        }
    }
    if (takesWeight && !showWeight) {
        SettingActionRow(
            stringResource(R.string.training_add_extra_weight),
            { extraWeightFor = item.id },
            color = Ledger.colors.accent,
        )
    }
}

@Composable
private fun LastTimeRow(
    item: TrainingItem,
    library: TrainingLibrary?,
    workoutId: String,
    viewModel: TrainingViewModel,
    onDetails: () -> Unit,
) {
    val last by produceState<Pair<String, LastTime?>?>(null, item.exerciseId, workoutId) {
        value = item.exerciseId to viewModel.lastTime(item.exerciseId, workoutId)
    }
    val (exerciseId, time) = last ?: return
    if (exerciseId != item.exerciseId) return
    val work =
        time
            ?.sets
            ?.filter { it.kind == SetKind.WORK }
            ?.map { it.actual }
    val text =
        when {
            work == null -> stringResource(R.string.training_first_time)
            work.isEmpty() -> return
            else -> setsText(item.mode, work, library.hasExtraWeight(item))
        }
    LedgerDetailRow(title = stringResource(R.string.training_last_time), subtitle = text, onClick = onDetails)
}

/** "Reps left" of the set just done: the open question, or the last answer to tap again. */
@Composable
private fun LatestEffort(
    state: WorkoutState,
    library: TrainingLibrary?,
    scale: EffortScale,
    onEvent: (WorkoutEvent) -> Unit,
) {
    val latest =
        state.doc.items
            .filter { it.mode == ItemMode.REPS }
            .flatMap { item -> item.sets.map { item to it } }
            .filter { (_, set) -> set.status == SetStatus.DONE && set.kind == SetKind.WORK }
            .maxByOrNull { (_, set) -> set.doneAt.orEmpty() }
    var openFor by rememberSaveable { mutableStateOf<String?>(null) }
    val asked = state.effortAskedFor?.let { state.findSet(it) }
    val shown = asked ?: latest?.takeIf { (_, set) -> set.id == openFor }
    if (shown != null) {
        val (item, set) = shown
        EffortPicker(
            value = set.effort,
            scale = scale,
            onPick = {
                onEvent(WorkoutEvent.Effort(set.id, it))
                openFor = null
            },
            context = "${library.nameOf(item)}, ${setLabel(item, set)}",
            modifier = Modifier.padding(top = 18.dp),
        )
    } else if (latest != null) {
        val (item, set) = latest
        LedgerDetailRow(
            title = stringResource(if (scale == EffortScale.RPE) R.string.training_rpe else R.string.training_reps_left),
            subtitle = "${library.nameOf(item)}, ${setLabel(item, set)}",
            value = set.effort?.let { effortLabel(it, scale) } ?: "–",
            onClick = { openFor = set.id },
        )
    }
}

@Composable
private fun SetList(
    item: TrainingItem,
    current: TrainingSet,
    extraWeight: Boolean,
    scale: EffortScale,
    openSet: String?,
    onOpenSet: (String?) -> Unit,
    onEvent: (WorkoutEvent) -> Unit,
) {
    Column {
        SectionHeader(stringResource(R.string.training_sets))
        item.sets.forEach { set ->
            SetRow(
                set = set,
                label = setLabel(item, set),
                mode = item.mode,
                perSide = item.perSide,
                extraWeight = extraWeight,
                scale = scale,
                open = openSet == set.id,
                onToggle = { onOpenSet(if (openSet == set.id) null else set.id) },
                onEdit = { field, value -> onEvent(WorkoutEvent.Edit(set.id, mapOf(field to value))) },
                onEffort = { onEvent(WorkoutEvent.Effort(set.id, it)) },
                current = set.id == current.id,
            ) {
                if (set.status == SetStatus.OPEN) {
                    SecondaryButton(stringResource(R.string.training_skip_set), { onEvent(WorkoutEvent.SkipSet(set.id)) })
                    DestructiveButton(stringResource(R.string.training_remove_set), { onEvent(WorkoutEvent.RemoveSet(set.id)) })
                } else {
                    SecondaryButton(stringResource(R.string.training_not_done), { onEvent(WorkoutEvent.Undo(set.id)) })
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(20.dp)) {
            LinkAction(
                stringResource(R.string.training_add_set),
                { onEvent(WorkoutEvent.AddSet(item.id, UUID.randomUUID().toString(), SetKind.WORK)) },
            )
            if (item.mode == ItemMode.REPS) {
                LinkAction(
                    stringResource(R.string.training_add_warmup),
                    { onEvent(WorkoutEvent.AddSet(item.id, UUID.randomUUID().toString(), SetKind.WARMUP)) },
                )
            }
        }
    }
}

@Composable
private fun NextRow(
    state: WorkoutState,
    item: TrainingItem,
    library: TrainingLibrary?,
    onList: () -> Unit,
) {
    fun open(other: TrainingItem) = other.id != item.id && other.sets.any { it.status == SetStatus.OPEN }
    val items = state.doc.items
    val following = items.drop(items.indexOf(item) + 1).firstOrNull(::open) ?: items.firstOrNull(::open)
    LedgerDetailRow(
        title =
            following?.let { "${stringResource(R.string.training_next)}: ${library.nameOf(it)}" }
                ?: stringResource(R.string.training_all_exercises),
        subtitle = following?.let { setCount(it.sets.size) },
        onClick = onList,
    )
}

/** Done, or Start and Stop for a timed set, with the running rest above. */
@Composable
private fun RowScope.SetActions(
    state: WorkoutState,
    current: Pair<TrainingItem, TrainingSet>,
    phase: WorkoutPhase,
    now: () -> Long,
    viewModel: TrainingViewModel,
    library: TrainingLibrary?,
    effort: EffortSettings,
) {
    val (item, set) = current
    val haptic = rememberHaptic()
    val focusManager = LocalFocusManager.current

    fun done() {
        focusManager.clearFocus()
        val needsWeight = library?.get(item.exerciseId)?.info?.needsWeight ?: false
        if (viewModel.closeSet(set.id, needsWeight, effort.prompt)) haptic(HapticFeedbackType.Confirm)
    }

    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        val rest = state.rest
        if (phase == WorkoutPhase.RESTING && rest != null) RunningRest(rest, now, viewModel)
        if (phase == WorkoutPhase.HOLDING) {
            PrimaryButton(
                text = stringResource(R.string.training_stop),
                onClick = { viewModel.dispatch(WorkoutEvent.StopHold) },
                modifier = Modifier.fillMaxWidth(),
                large = true,
            )
        } else if (item.mode == ItemMode.REPS) {
            PrimaryButton(stringResource(R.string.training_done), ::done, Modifier.fillMaxWidth(), large = true)
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                if ((set.actual?.seconds ?: 0) > 0) {
                    SecondaryButton(stringResource(R.string.training_log_without_timer), ::done, Modifier.weight(1f), large = true)
                }
                PrimaryButton(
                    text =
                        stringResource(
                            when {
                                !item.perSide || item.mode != ItemMode.SECONDS -> R.string.training_start_timer
                                state.leftDone?.setId == set.id -> R.string.training_start_right
                                else -> R.string.training_start_left
                            },
                        ),
                    onClick = {
                        focusManager.clearFocus()
                        viewModel.dispatch(WorkoutEvent.StartHold(set.id))
                    },
                    modifier = Modifier.weight(1f),
                    large = true,
                )
            }
        }
    }
}

@Composable
private fun RunningRest(
    rest: WorkoutRest,
    now: () -> Long,
    viewModel: TrainingViewModel,
) {
    val left = max(0L, millis(rest.endsAt) - now())
    val whole = max(1L, millis(rest.endsAt) - millis(rest.startedAt))
    RestStrip(
        secondsLeft = ceil(left / SECOND_MS).toInt(),
        progress = left.toFloat() / whole,
        onExtend = { viewModel.dispatch(WorkoutEvent.ExtendRest(it)) },
        onSkip = { viewModel.dispatch(WorkoutEvent.SkipRest) },
    )
}

/** The exercise behind the running set: its rest, weight step and note to change, then what the catalogue says. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ItemSheet(
    item: TrainingItem,
    library: TrainingLibrary?,
    onEvent: (WorkoutEvent) -> Unit,
    onDismiss: () -> Unit,
    details: @Composable (TrainingLibrary) -> Unit,
) {
    var note by rememberSaveable(item.id) { mutableStateOf(item.note.orEmpty()) }
    val none = stringResource(R.string.training_no_rest)

    fun label(seconds: Int) = if (seconds == 0) none else clockText(seconds)
    LedgerBottomSheet(onDismissRequest = onDismiss) {
        LedgerSheetContent(title = library.nameOf(item), onClose = onDismiss, titleMaxLines = 2) {
            if (item.mode != ItemMode.CARDIO) {
                ChoiceRow(
                    label = stringResource(R.string.training_rest_between),
                    selectedLabel = label(item.restSec),
                    options = REST_CHOICES.map { label(it) to it },
                    onSelect = { onEvent(WorkoutEvent.SetRest(item.id, it)) },
                    selected = item.restSec,
                    valueMono = true,
                )
                // An own exercise has the step in its own form.
                library?.get(item.exerciseId)?.info?.takeIf { !it.own }?.let { info ->
                    val step = item.weightStepOf(info)
                    ChoiceRow(
                        label = stringResource(R.string.training_weight_step),
                        selectedLabel = weightText(step, false),
                        options = STEP_CHOICES.map { weightText(it, false) to it },
                        onSelect = { chosen -> onEvent(WorkoutEvent.SetWeightStep(item.id, chosen.takeIf { it != info.weightStepKg })) },
                        selected = step,
                        valueMono = true,
                    )
                }
                Spacer(Modifier.height(14.dp))
            }
            LedgerTextField(
                value = note,
                onValueChange = {
                    note = it.take(MAX_NOTE)
                    onEvent(WorkoutEvent.SetNote(item.id, note.trim().ifEmpty { null }))
                },
                label = stringResource(R.string.training_note),
                placeholder = stringResource(R.string.training_note_placeholder),
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(Dimens.CardGap))
            library?.let { details(it) }
        }
    }
}
