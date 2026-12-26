package com.bissbilanz.android.ui.components.training

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.FormNote
import com.bissbilanz.android.ui.components.HeroFigure
import com.bissbilanz.android.ui.components.LedgerDetailRow
import com.bissbilanz.android.ui.components.LedgerTextArea
import com.bissbilanz.android.ui.components.LinkAction
import com.bissbilanz.android.ui.components.SecondaryButton
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.SettingActionRow
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.EffortSettings
import com.bissbilanz.api.generated.model.TrainingItem
import com.bissbilanz.training.EffortScale
import com.bissbilanz.training.SetKind
import com.bissbilanz.training.SetStatus
import com.bissbilanz.training.TrainingLibrary
import com.bissbilanz.training.WorkoutEvent
import com.bissbilanz.training.WorkoutState
import com.bissbilanz.training.findSet
import com.bissbilanz.training.unansweredEffort
import java.util.UUID

private const val MAX_NOTES = 4000

/** What was done so far, the effort questions still open, and the notes; shown before finishing. */
@Composable
fun WorkoutSummary(
    workout: WorkoutState,
    library: TrainingLibrary?,
    elapsedSeconds: () -> Int,
    effort: EffortSettings,
    onEvent: (WorkoutEvent) -> Unit,
    onNotes: (String) -> Unit,
    onAdd: () -> Unit,
    onPick: (String) -> Unit,
) {
    val sets = workout.doc.items.flatMap { it.sets }
    val done = sets.count { it.status == SetStatus.DONE }
    val open = sets.count { it.status == SetStatus.OPEN }

    // Answered ones stay listed until the summary is left, so a tap can be corrected.
    var asked by rememberSaveable { mutableStateOf(emptyList<String>()) }
    val missing = workout.unansweredEffort(effort.prompt).filter { it !in asked }
    LaunchedEffect(missing) { if (missing.isNotEmpty()) asked = asked + missing }
    val questions = asked.mapNotNull { workout.findSet(it) }.filter { (_, set) -> set.status == SetStatus.DONE }
    var notes by rememberSaveable { mutableStateOf(workout.doc.notes.orEmpty()) }

    // An exercise without open sets unfolds here, so its last set can be corrected too.
    var unfolded by rememberSaveable { mutableStateOf<String?>(null) }

    Column(verticalArrangement = Arrangement.spacedBy(Dimens.CardGap)) {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            HeroFigure(
                value = clockText(elapsedSeconds()),
                unit = null,
                style = Ledger.type.display,
                color = Ledger.colors.ink,
            )
            Text(setCount(done), style = Ledger.type.meta, color = Ledger.colors.secondary)
            if (done == 0) {
                FormNote(stringResource(R.string.training_nothing_done))
            } else if (open > 0) {
                FormNote(pluralStringResource(R.plurals.training_open_sets, open, open))
            }
        }

        if (questions.isNotEmpty()) {
            Column {
                SectionHeader(stringResource(if (effort.scale == EffortScale.RPE) R.string.training_rpe else R.string.training_reps_left))
                Column(modifier = Modifier.padding(top = 14.dp), verticalArrangement = Arrangement.spacedBy(20.dp)) {
                    questions.forEach { (item, set) ->
                        EffortPicker(
                            value = set.effort,
                            scale = effort.scale,
                            onPick = { onEvent(WorkoutEvent.Effort(set.id, it)) },
                            context = "${library.nameOf(item)}, ${setLabel(item, set)}",
                        )
                    }
                }
            }
        }

        Column {
            SectionHeader(stringResource(R.string.training_exercises))
            workout.doc.items.forEach { item ->
                val closed = item.sets.filter { it.status == SetStatus.DONE && it.actual != null }
                val hasOpen = item.sets.any { it.status == SetStatus.OPEN }
                LedgerDetailRow(
                    title = library.nameOf(item),
                    subtitle =
                        if (closed.isEmpty()) {
                            stringResource(R.string.training_status_open)
                        } else {
                            setsText(item.mode, closed.mapNotNull { it.actual }, library.hasExtraWeight(item))
                        },
                    value = "${closed.size} / ${item.sets.size}",
                    onClick = {
                        if (hasOpen) {
                            onPick(item.id)
                        } else {
                            unfolded = if (unfolded == item.id) null else item.id
                        }
                    },
                )
                if (unfolded == item.id && !hasOpen) ClosedSets(item, library.hasExtraWeight(item), effort.scale, onEvent)
            }
            SettingActionRow(stringResource(R.string.training_add_exercise), onAdd, color = Ledger.colors.accent, divider = false)
        }

        LedgerTextArea(
            value = notes,
            onValueChange = {
                notes = it.take(MAX_NOTES)
                onNotes(notes)
            },
            label = stringResource(R.string.training_notes),
            minLines = 2,
            modifier = Modifier.fillMaxWidth(),
        )
    }
}

@Composable
private fun ClosedSets(
    item: TrainingItem,
    extraWeight: Boolean,
    scale: EffortScale,
    onEvent: (WorkoutEvent) -> Unit,
) {
    var openSet by rememberSaveable { mutableStateOf<String?>(null) }
    Column(modifier = Modifier.padding(start = 16.dp, bottom = 12.dp)) {
        item.sets.forEach { set ->
            SetRow(
                set = set,
                label = setLabel(item, set),
                mode = item.mode,
                perSide = item.perSide,
                extraWeight = extraWeight,
                scale = scale,
                open = openSet == set.id,
                onToggle = { openSet = if (openSet == set.id) null else set.id },
                onEdit = { field, value -> onEvent(WorkoutEvent.Edit(set.id, mapOf(field to value))) },
                onEffort = { onEvent(WorkoutEvent.Effort(set.id, it)) },
            ) {
                SecondaryButton(stringResource(R.string.training_not_done), { onEvent(WorkoutEvent.Undo(set.id)) })
            }
        }
        LinkAction(
            stringResource(R.string.training_add_set),
            { onEvent(WorkoutEvent.AddSet(item.id, UUID.randomUUID().toString(), SetKind.WORK)) },
        )
    }
}
