package com.bissbilanz.android.ui.components.training

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.bissbilanz.android.R
import com.bissbilanz.android.training.isLive
import com.bissbilanz.android.ui.components.LedgerDetailRow
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.SecondaryButton
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.SectionTextAction
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.TrainingViewModel
import com.bissbilanz.android.ui.viewmodels.library
import com.bissbilanz.android.util.formatIsoTime
import com.bissbilanz.training.durationMinutes
import org.koin.androidx.compose.koinViewModel
import kotlin.time.Clock

/** Dashboard card with the workouts of the day, and the one this device runs while it shows today. */
@Composable
fun TrainingWidget(
    date: String,
    isToday: Boolean,
    onViewAll: () -> Unit,
    onOpenWorkout: () -> Unit,
    onOpenSession: (String) -> Unit,
    viewModel: TrainingViewModel = koinViewModel(),
) {
    val library = viewModel.library()
    val workout by viewModel.workout.collectAsStateWithLifecycle()
    val workoutLoaded by viewModel.workoutLoaded.collectAsStateWithLifecycle()
    val stored by remember(viewModel, date) { viewModel.sessionsOn(date) }.collectAsStateWithLifecycle(null)
    var now by remember { mutableLongStateOf(Clock.System.now().toEpochMilliseconds()) }
    LifecycleResumeEffect(Unit) {
        now = Clock.System.now().toEpochMilliseconds()
        onPauseOrDispose { }
    }
    LaunchedEffect(viewModel) { viewModel.refresh() }

    Column(modifier = Modifier.fillMaxWidth()) {
        SectionHeader(stringResource(R.string.training_title)) {
            SectionTextAction(stringResource(R.string.chart_view_all), onViewAll)
        }
        if (library == null || !workoutLoaded) return@Column
        val running = workout.takeIf { isToday }
        val sessions = stored?.filter { it.id != workout?.id } ?: return@Column
        if (running != null) {
            LedgerDetailRow(
                title = exerciseNames(running.doc.items, library).ifEmpty { stringResource(R.string.training_running_empty) },
                subtitle =
                    "${stringResource(R.string.training_running)} · " +
                        stringResource(R.string.training_running_since, formatIsoTime(running.startedAt).orEmpty()),
                titleStyle = Ledger.type.body,
                onClick = onOpenWorkout,
                divider = sessions.isNotEmpty(),
            )
        }
        sessions.forEach { session ->
            LedgerDetailRow(
                title = sessionTitle(session, library),
                subtitle =
                    if (session.isLive(now)) {
                        stringResource(R.string.training_other_device)
                    } else {
                        sessionSummary(session, library)
                    },
                value = if (session.endedAt != null) durationText(session.durationMinutes) else "–",
                titleStyle = Ledger.type.body,
                onClick = { onOpenSession(session.id) },
                divider = session != sessions.last(),
            )
        }
        if (running == null && sessions.isEmpty()) {
            LedgerRow(
                label = stringResource(R.string.training_widget_empty),
                labelColor = Ledger.colors.secondary,
                divider = false,
            )
            SecondaryButton(stringResource(R.string.training_widget_log), onViewAll, Modifier.padding(top = 4.dp))
        }
    }
}
