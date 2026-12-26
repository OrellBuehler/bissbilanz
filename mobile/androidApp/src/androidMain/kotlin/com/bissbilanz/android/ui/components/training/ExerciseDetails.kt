package com.bissbilanz.android.ui.components.training

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.FormNote
import com.bissbilanz.android.ui.components.LedgerDetailRow
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.dayLabel
import com.bissbilanz.api.generated.model.TrainingSession
import com.bissbilanz.training.ItemMode
import com.bissbilanz.training.LocalizedText
import com.bissbilanz.training.SetKind
import com.bissbilanz.training.TrainingLibrary
import com.bissbilanz.training.lastSetsOf
import kotlinx.datetime.LocalDate

private const val MAIN_SHARE = 1.0
private const val PAST_SHOWN = 5

/** How an exercise is done, which muscles it works, and its last workouts. */
@Composable
fun ExerciseDetails(
    exerciseId: String,
    library: TrainingLibrary,
    howTo: Map<String, LocalizedText>,
    sessions: List<TrainingSession>,
    onOpenSession: ((String) -> Unit)?,
    modifier: Modifier = Modifier,
) {
    val entry = library[exerciseId]
    val past =
        remember(sessions, exerciseId) {
            sessions
                .asSequence()
                .mapNotNull { it.lastSetsOf(exerciseId) }
                .take(PAST_SHOWN)
                .toList()
        }
    Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Dimens.CardGap)) {
        howTo[exerciseId]?.let { text ->
            Column {
                SectionHeader(stringResource(R.string.training_how_to))
                Text(
                    text.text(library.language),
                    style = Ledger.type.body,
                    color = Ledger.colors.ink,
                    modifier = Modifier.padding(top = 12.dp),
                )
            }
        }
        if (entry != null && entry.info.mode != ItemMode.CARDIO) Muscles(exerciseId, library)
        Column {
            SectionHeader(stringResource(R.string.training_past_sets))
            past.forEach { time ->
                LedgerDetailRow(
                    title = dayLabel(LocalDate.parse(time.date)),
                    subtitle =
                        setsText(
                            entry?.info?.mode ?: ItemMode.REPS,
                            time.sets.filter { it.kind == SetKind.WORK }.map { it.actual },
                            entry?.let { !it.info.needsWeight } ?: false,
                        ),
                    onClick = onOpenSession?.let { open -> { open(time.sessionId) } },
                )
            }
            if (past.isEmpty()) {
                FormNote(stringResource(R.string.training_never_done), Modifier.padding(vertical = 12.dp))
            }
        }
    }
}

@Composable
private fun Muscles(
    exerciseId: String,
    library: TrainingLibrary,
) {
    val entry = library[exerciseId] ?: return
    val main = library.muscleNames(entry.muscles.filterValues { it == MAIN_SHARE }.keys)
    val helpers = library.muscleNames(entry.muscles.filterValues { it != MAIN_SHARE }.keys)
    val also = library.muscleNames(entry.alsoInvolved)
    val basis =
        when (library.catalog.exerciseById[exerciseId]?.basis) {
            "study" -> stringResource(R.string.training_basis_study)
            "anatomy" -> stringResource(R.string.training_basis_anatomy)
            "convention" -> stringResource(R.string.training_basis_convention)
            else -> null
        }
    Column {
        SectionHeader(stringResource(R.string.training_muscles))
        MuscleRow(stringResource(R.string.training_main_muscles), main)
        MuscleRow(stringResource(if (main.isEmpty()) R.string.training_muscles else R.string.training_helper_muscles), helpers)
        MuscleRow(stringResource(R.string.training_also_involved), also)
        LedgerRow(
            label = stringResource(R.string.training_filter_equipment),
            value = equipmentLabel(entry.info.equipment),
            valueStyle = Ledger.type.bodyDense,
            minHeight = Dimens.FieldHeight,
        )
        basis?.let { FormNote(it, Modifier.padding(top = 10.dp)) }
    }
}

@Composable
private fun MuscleRow(
    label: String,
    names: String,
) {
    if (names.isEmpty()) return
    LedgerDetailRow(title = label, subtitle = names, subtitleMaxLines = 4)
}
