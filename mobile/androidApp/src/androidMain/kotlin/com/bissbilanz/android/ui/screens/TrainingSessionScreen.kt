package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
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
import com.bissbilanz.android.training.isLive
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.DestructiveButton
import com.bissbilanz.android.ui.components.EmptyState
import com.bissbilanz.android.ui.components.FormNote
import com.bissbilanz.android.ui.components.HeaderTextAction
import com.bissbilanz.android.ui.components.HeroFigure
import com.bissbilanz.android.ui.components.LedgerDetailRow
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.LinkAction
import com.bissbilanz.android.ui.components.LoadingScreen
import com.bissbilanz.android.ui.components.SecondaryButton
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.training.CardioSheet
import com.bissbilanz.android.ui.components.training.SetRow
import com.bissbilanz.android.ui.components.training.WorkoutDetailsSheet
import com.bissbilanz.android.ui.components.training.distanceText
import com.bissbilanz.android.ui.components.training.hasExtraWeight
import com.bissbilanz.android.ui.components.training.nameOf
import com.bissbilanz.android.ui.components.training.sessionTitle
import com.bissbilanz.android.ui.components.training.setLabel
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.TrainingViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.android.ui.viewmodels.library
import com.bissbilanz.android.util.formatIsoTime
import com.bissbilanz.android.util.headerDayLabel
import com.bissbilanz.api.generated.model.TrainingItem
import com.bissbilanz.api.generated.model.TrainingSession
import com.bissbilanz.training.EffortScale
import com.bissbilanz.training.SetStatus
import com.bissbilanz.training.TrainingLibrary
import com.bissbilanz.training.WorkoutEvent
import com.bissbilanz.training.canBeDone
import com.bissbilanz.training.doneSets
import com.bissbilanz.training.durationMinutes
import com.bissbilanz.training.isStrength
import kotlinx.datetime.LocalDate
import org.koin.androidx.compose.koinViewModel
import java.util.UUID
import kotlin.math.roundToInt
import kotlin.time.Clock

/** A workout of the past: its figures and every set of it, all of which can be corrected. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TrainingSessionScreen(
    sessionId: String,
    navController: NavController,
) {
    val viewModel: TrainingViewModel = koinViewModel()
    val library = viewModel.library()
    val sessions by viewModel.sessions.collectAsStateWithLifecycle()
    val running by viewModel.workout.collectAsStateWithLifecycle()
    val effort by viewModel.effort.collectAsStateWithLifecycle()
    val message by viewModel.message.collectAsStateWithLifecycle()
    val barRoutes = LocalBarRoutes.current
    val snackbarHostState = remember { SnackbarHostState() }
    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()
    var now by remember { mutableLongStateOf(Clock.System.now().toEpochMilliseconds()) }
    var editing by rememberSaveable { mutableStateOf(false) }

    // Kept while the screen slides away after a delete, instead of "not on this device".
    var deleted by remember { mutableStateOf(false) }

    UiMessageSnackbar(message, snackbarHostState, viewModel::clearMessage)
    LifecycleResumeEffect(Unit) {
        now = Clock.System.now().toEpochMilliseconds()
        onPauseOrDispose { }
    }

    val session = sessions?.firstOrNull { it.id == sessionId }
    val readOnly = session != null && session.endedAt == null && (running?.id == session.id || session.isLive(now))

    fun delete() {
        deleted = true
        viewModel.delete(sessionId) {
            editing = false
            navController.popBackStack()
        }
    }

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
        topBar = {
            AppTopBar(
                title = session?.let { sessionTitle(it, library) } ?: stringResource(R.string.training_workout),
                eyebrow = session?.let { headerDayLabel(LocalDate.parse(it.date)) },
                scrollBehavior = scrollBehavior,
                onBack = { navController.popBackStack() },
                actions = {
                    if (session != null && !readOnly) HeaderTextAction(stringResource(R.string.training_edit), { editing = true })
                },
            )
        },
    ) { padding ->
        when {
            sessions == null || library == null -> {
                LoadingScreen()
            }

            session == null -> {
                if (!deleted) EmptyState(stringResource(R.string.training_not_found))
            }

            else -> {
                Column(
                    modifier =
                        Modifier
                            .fillMaxSize()
                            .padding(padding)
                            .verticalScroll(rememberScrollState())
                            .padding(horizontal = Dimens.ScreenPadding)
                            .padding(top = 4.dp, bottom = Dimens.ScreenPadding),
                    verticalArrangement = Arrangement.spacedBy(Dimens.CardGap),
                ) {
                    Figures(session, readOnly)
                    Exercises(session, library, effort.scale, readOnly) { events -> viewModel.edit(sessionId, *events) }
                    session.doc.notes?.let { notes ->
                        Column {
                            SectionHeader(stringResource(R.string.training_notes))
                            Text(notes, style = Ledger.type.body, color = Ledger.colors.ink, modifier = Modifier.padding(top = 12.dp))
                        }
                    }
                    if (session.isStrength && session.doc.items.isNotEmpty() && running == null) {
                        SecondaryButton(
                            text = stringResource(R.string.training_repeat),
                            onClick = {
                                viewModel.start(library, session) {
                                    navController.navigate("training/workout") { launchSingleTop = true }
                                }
                            },
                            modifier = Modifier.fillMaxWidth(),
                            large = true,
                        )
                    }
                }
            }
        }
    }

    if (editing && session != null && library != null) {
        if (session.isStrength) {
            WorkoutDetailsSheet(
                session = session,
                catalog = library.catalog,
                onSave = { viewModel.save(it) { editing = false } },
                onDelete = ::delete,
                onDismiss = { editing = false },
            )
        } else {
            CardioSheet(
                library = library,
                session = session,
                last = null,
                bodyWeightOn = viewModel::bodyWeightOn,
                onSave = { viewModel.save(it) { editing = false } },
                onDelete = ::delete,
                onLogWeight = {
                    editing = false
                    navController.openDestination("weight", barRoutes)
                },
                onDismiss = { editing = false },
            )
        }
    }
}

@Composable
private fun Figures(
    session: TrainingSession,
    readOnly: Boolean,
) {
    val start = formatIsoTime(session.startedAt)
    val end = session.endedAt?.let(::formatIsoTime)
    if (end != null) {
        HeroFigure(
            value = session.durationMinutes.toString(),
            unit = stringResource(R.string.training_minutes_unit),
            style = Ledger.type.display,
            color = Ledger.colors.ink,
        )
    } else {
        FormNote(stringResource(if (readOnly) R.string.training_other_device else R.string.training_not_finished))
    }
    Column {
        SectionHeader(stringResource(R.string.training_summary))
        LedgerRow(
            label = stringResource(R.string.training_time),
            value = if (end != null) "$start – $end" else start,
            valueColor = Ledger.colors.ink,
        )
        if (session.isStrength) {
            LedgerRow(
                label = stringResource(R.string.training_sets),
                value = session.doneSets.size.toString(),
                valueColor = Ledger.colors.ink,
            )
        }
        session.doc.distanceM?.takeIf { it > 0 }?.let {
            LedgerRow(label = stringResource(R.string.training_distance), value = distanceText(it), valueColor = Ledger.colors.ink)
        }
        CardioMinutesRow(session)
        session.netKcal?.let { kcal ->
            LedgerRow(
                label = stringResource(R.string.training_kcal),
                suffix = if (session.doc.energy?.source == "manual") null else stringResource(R.string.training_estimated),
                value = "$kcal kcal",
                valueColor = Ledger.colors.ink,
            )
        }
    }
}

@Composable
private fun CardioMinutesRow(session: TrainingSession) {
    val cardio = session.doc.cardio ?: return
    val parts =
        listOf(
            stringResource(R.string.training_easy) to cardio.easyMin,
            stringResource(R.string.training_moderate) to cardio.moderateMin,
            stringResource(R.string.training_hard) to cardio.hardMin,
        ).filter { it.second > 0 }
    if (parts.isEmpty()) return
    val source =
        when (cardio.source) {
            "rating" -> stringResource(R.string.training_from_rating)
            "type" -> stringResource(R.string.training_from_type)
            "heart" -> stringResource(R.string.training_from_heart)
            else -> null
        }
    LedgerDetailRow(
        title = stringResource(R.string.training_cardio_minutes),
        subtitle = source,
        value = parts.joinToString(", ") { (label, minutes) -> "$label ${minutes.roundToInt()}" },
        valueStyle = Ledger.type.bodyDense,
    )
}

@Composable
private fun Exercises(
    session: TrainingSession,
    library: TrainingLibrary,
    scale: EffortScale,
    readOnly: Boolean,
    onEdit: (Array<WorkoutEvent>) -> Unit,
) {
    var openSet by rememberSaveable { mutableStateOf<String?>(null) }
    session.doc.items.forEach { item ->
        Column {
            SectionHeader(library.nameOf(item)) {
                if (item.group != null) {
                    Text(stringResource(R.string.training_superset), style = Ledger.type.caption, color = Ledger.colors.secondary)
                }
            }
            item.note?.let { FormNote(it, Modifier.padding(top = 10.dp)) }
            item.sets.forEach { set ->
                SetRow(
                    set = set,
                    label = setLabel(item, set),
                    mode = item.mode,
                    perSide = item.perSide,
                    extraWeight = library.hasExtraWeight(item),
                    scale = scale,
                    open = !readOnly && openSet == set.id,
                    onToggle = if (readOnly) null else ({ openSet = if (openSet == set.id) null else set.id }),
                    onEdit = { field, value -> onEdit(arrayOf(WorkoutEvent.Edit(set.id, mapOf(field to value)))) },
                    onEffort = { onEdit(arrayOf(WorkoutEvent.Effort(set.id, it))) },
                ) {
                    if (set.status == SetStatus.DONE) {
                        // It stays listed as skipped, so a slip can be taken back.
                        SecondaryButton(
                            stringResource(R.string.training_not_done),
                            { onEdit(arrayOf(WorkoutEvent.Undo(set.id), WorkoutEvent.SkipSet(set.id))) },
                        )
                    } else {
                        SecondaryButton(
                            stringResource(R.string.training_done),
                            {
                                val done = WorkoutEvent.Done(set.id)
                                onEdit(if (set.status == SetStatus.SKIPPED) arrayOf(WorkoutEvent.Undo(set.id), done) else arrayOf(done))
                            },
                            enabled = item.canBeDone(set),
                        )
                        DestructiveButton(stringResource(R.string.training_remove_set), { onEdit(arrayOf(WorkoutEvent.RemoveSet(set.id))) })
                    }
                }
            }
            if (!readOnly) AddSet(item) { events, setId -> onEdit(events).also { openSet = setId } }
        }
    }
}

@Composable
private fun AddSet(
    item: TrainingItem,
    onAdd: (Array<WorkoutEvent>, String) -> Unit,
) {
    LinkAction(
        text = stringResource(R.string.training_add_set),
        onClick = {
            val setId = UUID.randomUUID().toString()
            onAdd(arrayOf(WorkoutEvent.AddSet(item.id, setId), WorkoutEvent.Done(setId)), setId)
        },
    )
}
