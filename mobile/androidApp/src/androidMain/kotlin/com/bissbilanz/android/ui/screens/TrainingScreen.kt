package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.android.R
import com.bissbilanz.android.navigation.LocalBarRoutes
import com.bissbilanz.android.navigation.openDestination
import com.bissbilanz.android.training.WorkoutStore
import com.bissbilanz.android.training.isLive
import com.bissbilanz.android.training.quietFor
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.HeaderTextAction
import com.bissbilanz.android.ui.components.LedgerBottomSheet
import com.bissbilanz.android.ui.components.LedgerDetailRow
import com.bissbilanz.android.ui.components.LedgerSheetContent
import com.bissbilanz.android.ui.components.LinkAction
import com.bissbilanz.android.ui.components.LoadingScreen
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.SecondaryButton
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.training.CardioSheet
import com.bissbilanz.android.ui.components.training.WorkoutDetailsSheet
import com.bissbilanz.android.ui.components.training.distanceText
import com.bissbilanz.android.ui.components.training.durationText
import com.bissbilanz.android.ui.components.training.exerciseCount
import com.bissbilanz.android.ui.components.training.exerciseNames
import com.bissbilanz.android.ui.components.training.sessionTitle
import com.bissbilanz.android.ui.components.training.setCount
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.TrainingViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.android.ui.viewmodels.library
import com.bissbilanz.android.util.dayLabel
import com.bissbilanz.android.util.formatIsoTime
import com.bissbilanz.api.generated.model.TrainingSession
import com.bissbilanz.training.SetStatus
import com.bissbilanz.training.TrainingLibrary
import com.bissbilanz.training.WorkoutState
import com.bissbilanz.training.distinctWorkouts
import com.bissbilanz.training.doneSets
import com.bissbilanz.training.durationMinutes
import com.bissbilanz.training.isStrength
import com.bissbilanz.training.lastDoneAt
import com.bissbilanz.training.suggestedEnd
import kotlinx.datetime.LocalDate
import org.koin.androidx.compose.koinViewModel
import kotlin.time.Clock

private const val REPEATABLE_SHOWN = 6

/** Training: the running workout, start one or log a run, and every workout of the past. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TrainingScreen(
    navController: NavController,
    showBack: Boolean = false,
) {
    val viewModel: TrainingViewModel = koinViewModel()
    val library = viewModel.library()
    val sessions by viewModel.sessions.collectAsStateWithLifecycle()
    val running by viewModel.workout.collectAsStateWithLifecycle()
    val loaded by viewModel.workoutLoaded.collectAsStateWithLifecycle()
    val message by viewModel.message.collectAsStateWithLifecycle()
    val barRoutes = LocalBarRoutes.current
    val snackbarHostState = remember { SnackbarHostState() }
    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()
    var now by remember { mutableLongStateOf(Clock.System.now().toEpochMilliseconds()) }
    var startOpen by rememberSaveable { mutableStateOf(false) }
    var cardioOpen by rememberSaveable { mutableStateOf(false) }
    var pastOpen by rememberSaveable { mutableStateOf(false) }

    UiMessageSnackbar(message, snackbarHostState, viewModel::clearMessage)
    LifecycleResumeEffect(Unit) {
        now = Clock.System.now().toEpochMilliseconds()
        viewModel.closeForgotten()
        onPauseOrDispose { }
    }

    LaunchedEffect(viewModel) { viewModel.refresh() }

    fun openWorkout() = navController.navigate("training/workout") { launchSingleTop = true }

    fun openSession(id: String) = navController.navigate("training/session/$id") { launchSingleTop = true }

    fun start(from: TrainingSession? = null) =
        viewModel.start(library, from) {
            startOpen = false
            openWorkout()
        }

    val others = remember(sessions, running?.id) { sessions.orEmpty().filter { it.id != running?.id } }
    val (elsewhere, history) = remember(others, now) { others.partition { it.isLive(now) } }
    val repeatable = remember(history) { history.distinctWorkouts().take(REPEATABLE_SHOWN) }

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
        topBar = {
            AppTopBar(
                title = stringResource(R.string.training_title),
                scrollBehavior = scrollBehavior,
                onBack = if (showBack) ({ navController.popBackStack() }) else null,
                actions = {
                    HeaderTextAction(stringResource(R.string.training_exercises), { navController.navigate("training/exercises") })
                },
            )
        },
    ) { padding ->
        if (sessions == null || library == null || !loaded) {
            LoadingScreen()
            return@Scaffold
        }
        PullToRefreshWrapper(onRefresh = viewModel::refresh, modifier = Modifier.padding(padding)) {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding =
                    PaddingValues(
                        start = Dimens.ScreenPadding,
                        top = 4.dp,
                        end = Dimens.ScreenPadding,
                        bottom = Dimens.ScreenPadding,
                    ),
            ) {
                running?.let { workout ->
                    item(key = "running") {
                        RunningWorkout(workout, library, now, onOpen = ::openWorkout, onFinish = viewModel::finishForgotten)
                    }
                }
                item(key = "actions") {
                    Column(
                        modifier = Modifier.fillMaxWidth().padding(bottom = Dimens.CardGap),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        PrimaryButton(
                            text = stringResource(if (running != null) R.string.training_continue else R.string.training_start),
                            onClick = {
                                when {
                                    running != null -> openWorkout()
                                    repeatable.isEmpty() -> start()
                                    else -> startOpen = true
                                }
                            },
                            modifier = Modifier.fillMaxWidth(),
                            large = true,
                        )
                        SecondaryButton(
                            text = stringResource(R.string.training_log_cardio),
                            onClick = { cardioOpen = true },
                            modifier = Modifier.fillMaxWidth(),
                            large = true,
                        )
                        LinkAction(stringResource(R.string.training_enter_past), { pastOpen = true })
                    }
                }
                elsewhere(elsewhere, library, ::openSession)
                item(key = "history") {
                    SectionHeader(stringResource(R.string.training_history), if (history.isEmpty()) "" else history.size.toString())
                }
                items(history, key = { it.id }) { session -> WorkoutRow(session, library) { openSession(session.id) } }
                if (history.isEmpty()) {
                    item(key = "empty") {
                        Column(modifier = Modifier.padding(vertical = 14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                stringResource(R.string.training_history_empty_title),
                                style = Ledger.type.bodyDense,
                                color = Ledger.colors.ink,
                            )
                            Text(
                                stringResource(R.string.training_history_empty),
                                style = Ledger.type.label,
                                color = Ledger.colors.secondary,
                            )
                        }
                    }
                }
            }
        }
    }

    if (startOpen) {
        StartSheet(repeatable, library, onStart = ::start, onDismiss = { startOpen = false })
    }
    if (pastOpen && library != null) {
        WorkoutDetailsSheet(
            session = null,
            catalog = library.catalog,
            onSave = { workout ->
                viewModel.enterPast(workout) {
                    pastOpen = false
                    openSession(workout.id)
                }
            },
            onDelete = null,
            onDismiss = { pastOpen = false },
        )
    }
    if (cardioOpen && library != null) {
        CardioSheet(
            library = library,
            session = null,
            last = history.firstOrNull { !it.isStrength },
            bodyWeightOn = viewModel::bodyWeightOn,
            onSave = { viewModel.save(it) { cardioOpen = false } },
            onDelete = null,
            onLogWeight = {
                cardioOpen = false
                navController.openDestination("weight", barRoutes)
            },
            onDismiss = { cardioOpen = false },
        )
    }
}

/** The workout this device runs, and the question whether it still does after hours without a set. */
@Composable
private fun RunningWorkout(
    workout: WorkoutState,
    library: TrainingLibrary,
    now: Long,
    onOpen: () -> Unit,
    onFinish: () -> Unit,
) {
    val done = workout.doc.items.sumOf { item -> item.sets.count { it.status == SetStatus.DONE } }
    val nothingDone = workout.lastDoneAt() == null
    val lastSet = formatIsoTime(workout.suggestedEnd()).orEmpty()
    Column(modifier = Modifier.padding(bottom = 18.dp)) {
        SectionHeader(stringResource(R.string.training_running))
        LedgerDetailRow(
            title = exerciseNames(workout.doc.items, library).ifEmpty { stringResource(R.string.training_running_empty) },
            subtitle = "${stringResource(R.string.training_running_since, formatIsoTime(workout.startedAt).orEmpty())} · ${setCount(done)}",
            titleStyle = Ledger.type.body,
            onClick = onOpen,
        )
        if (workout.quietFor(now) > WorkoutStore.FORGOTTEN_AFTER) {
            Column(modifier = Modifier.padding(top = 12.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(
                    stringResource(R.string.training_still_training) + " " +
                        if (nothingDone) {
                            stringResource(R.string.training_no_set_yet)
                        } else {
                            stringResource(R.string.training_last_set_at, lastSet)
                        },
                    style = Ledger.type.bodyDense,
                    color = Ledger.colors.ink,
                )
                Row {
                    SecondaryButton(
                        text =
                            if (nothingDone) {
                                stringResource(R.string.training_discard)
                            } else {
                                stringResource(R.string.training_finish_at, lastSet)
                            },
                        onClick = onFinish,
                    )
                }
            }
        }
    }
}

private fun LazyListScope.elsewhere(
    sessions: List<TrainingSession>,
    library: TrainingLibrary,
    onOpen: (String) -> Unit,
) {
    if (sessions.isEmpty()) return
    item(key = "elsewhere") { SectionHeader(stringResource(R.string.training_other_device)) }
    items(sessions, key = { it.id }) { session ->
        LedgerDetailRow(
            title = sessionTitle(session, library),
            subtitle = "${setCount(session.doneSets.size)} · ${formatIsoTime(session.updatedAt ?: session.startedAt)}",
            titleStyle = Ledger.type.body,
            onClick = { onOpen(session.id) },
        )
    }
    item(key = "elsewhere-gap") { Spacer(Modifier.height(Dimens.CardGap)) }
}

@Composable
private fun WorkoutRow(
    session: TrainingSession,
    library: TrainingLibrary,
    onClick: () -> Unit,
) {
    val summary =
        if (session.isStrength) {
            exerciseNames(session.doc.items, library).ifEmpty { "${exerciseCount(0)} · ${setCount(0)}" }
        } else {
            session.doc.distanceM
                ?.takeIf { it > 0 }
                ?.let(::distanceText)
        }
    LedgerDetailRow(
        title = sessionTitle(session, library),
        titleSuffix = dayLabel(LocalDate.parse(session.date)),
        subtitle = summary,
        value = if (session.endedAt != null) durationText(session.durationMinutes) else "–",
        titleStyle = Ledger.type.body,
        onClick = onClick,
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun StartSheet(
    repeatable: List<TrainingSession>,
    library: TrainingLibrary?,
    onStart: (TrainingSession?) -> Unit,
    onDismiss: () -> Unit,
) {
    LedgerBottomSheet(onDismissRequest = onDismiss) {
        LedgerSheetContent(title = stringResource(R.string.training_start), onClose = onDismiss) {
            LedgerDetailRow(
                title = stringResource(R.string.training_start_empty),
                subtitle = stringResource(R.string.training_start_empty_hint),
                titleStyle = Ledger.type.body,
                onClick = { onStart(null) },
            )
            Spacer(Modifier.height(Dimens.CardGap))
            SectionHeader(stringResource(R.string.training_start_again))
            repeatable.forEach { session ->
                val day = dayLabel(LocalDate.parse(session.date))
                LedgerDetailRow(
                    title = exerciseNames(session.doc.items, library),
                    subtitle = listOfNotNull(session.doc.name, day, exerciseCount(session.doc.items.size)).joinToString(" · "),
                    titleStyle = Ledger.type.body,
                    onClick = { onStart(session) },
                )
            }
        }
    }
}
