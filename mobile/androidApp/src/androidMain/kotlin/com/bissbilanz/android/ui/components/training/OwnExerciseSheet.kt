package com.bissbilanz.android.ui.components.training

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.ChoiceRow
import com.bissbilanz.android.ui.components.FormNote
import com.bissbilanz.android.ui.components.LedgerBottomSheet
import com.bissbilanz.android.ui.components.LedgerSheetContent
import com.bissbilanz.android.ui.components.LedgerTextField
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.SettingToggleRow
import com.bissbilanz.android.ui.components.rememberJsonValueSaver
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.api.generated.model.TrainingExercise
import com.bissbilanz.api.generated.model.TrainingExerciseDoc
import com.bissbilanz.training.ItemMode
import com.bissbilanz.training.TRAINING_SCHEMA_VERSION
import com.bissbilanz.training.TrainingLibrary
import java.util.UUID

private const val MAX_NAME = 100
private const val MAX_WEIGHT_STEP = 100.0
private const val MAIN_SHARE = 1.0
private const val HELPER_SHARE = 0.5

/** Makes an exercise the catalogue does not have, or changes [exercise]. */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun OwnExerciseSheet(
    library: TrainingLibrary,
    exercise: TrainingExercise?,
    initialName: String,
    onSave: (TrainingExercise) -> Unit,
    onDismiss: () -> Unit,
) {
    var name by rememberSaveable { mutableStateOf(exercise?.name ?: initialName) }
    var equipment by rememberSaveable { mutableStateOf(exercise?.doc?.equipment ?: "barbell") }
    var mode by rememberSaveable { mutableStateOf(exercise?.doc?.mode ?: ItemMode.REPS) }
    var perSide by rememberSaveable { mutableStateOf(exercise?.doc?.perSide ?: false) }
    var weightStep by rememberSaveable { mutableStateOf(exercise?.doc?.weightStepKg) }
    var shares by rememberSaveable(stateSaver = rememberJsonValueSaver<Map<String, Double>>()) {
        mutableStateOf(exercise?.doc?.contributions ?: emptyMap())
    }
    var nameMissing by rememberSaveable { mutableStateOf(false) }

    fun save() {
        nameMissing = name.isBlank()
        if (nameMissing) return
        onSave(
            TrainingExercise(
                id = exercise?.id ?: UUID.randomUUID().toString(),
                name = name.trim().take(MAX_NAME),
                archived = false,
                doc =
                    TrainingExerciseDoc(
                        schemaVersion = TRAINING_SCHEMA_VERSION,
                        equipment = equipment,
                        mode = mode,
                        perSide = perSide,
                        contributions = shares,
                        alsoInvolved = exercise?.doc?.alsoInvolved ?: emptyList(),
                        weightStepKg = weightStep?.takeIf { it > 0 }?.coerceAtMost(MAX_WEIGHT_STEP),
                    ),
            ),
        )
    }

    LedgerBottomSheet(onDismissRequest = onDismiss) {
        LedgerSheetContent(
            title = stringResource(if (exercise == null) R.string.training_new_exercise else R.string.training_edit_exercise),
            onClose = onDismiss,
            bottomBar = {
                PrimaryButton(stringResource(R.string.training_save), ::save, Modifier.weight(1f), large = true)
            },
        ) {
            LedgerTextField(
                value = name,
                onValueChange = {
                    name = it.take(MAX_NAME)
                    nameMissing = false
                },
                label = stringResource(R.string.training_name),
                isError = nameMissing,
                keyboardOptions =
                    androidx.compose.foundation.text
                        .KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                modifier = Modifier.fillMaxWidth(),
            )
            if (nameMissing) FormNote(stringResource(R.string.training_name_missing), Modifier.padding(top = 6.dp), isError = true)
            Spacer(Modifier.height(8.dp))
            ChoiceRow(
                label = stringResource(R.string.training_filter_equipment),
                selectedLabel = equipmentLabel(equipment),
                options = EQUIPMENT.map { equipmentLabel(it) to it },
                onSelect = { equipment = it },
                selected = equipment,
            )
            val modes =
                listOf(
                    stringResource(R.string.training_mode_reps) to ItemMode.REPS,
                    stringResource(R.string.training_mode_seconds) to ItemMode.SECONDS,
                )
            ChoiceRow(
                label = stringResource(R.string.training_measured_in),
                selectedLabel = modes.firstOrNull { it.second == mode }?.first ?: modes.first().first,
                options = modes,
                onSelect = { mode = it },
                selected = mode,
            )
            SettingToggleRow(stringResource(R.string.training_per_side), perSide, { perSide = it })
            NumberRow(
                label = stringResource(R.string.training_weight_step),
                value = weightStep,
                onValue = { weightStep = it },
                suffix = "kg",
                placeholder =
                    library.catalog.rules
                        .weightStep(equipment)
                        .let {
                            com.bissbilanz.android.util
                                .formatLocalizedNumber(it, 2)
                        },
            )
            Spacer(Modifier.height(Dimens.CardGap))
            SectionHeader(stringResource(R.string.training_muscles))
            FormNote(stringResource(R.string.training_muscles_hint), Modifier.padding(top = 10.dp, bottom = 12.dp))
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                library.catalog.muscles.filter { it.parent == null }.forEach { muscle ->
                    MuscleChip(muscle.name.text(library.language), shares[muscle.id]) {
                        shares =
                            when (shares[muscle.id]) {
                                null -> shares + (muscle.id to MAIN_SHARE)
                                MAIN_SHARE -> shares + (muscle.id to HELPER_SHARE)
                                else -> shares - muscle.id
                            }
                    }
                }
            }
        }
    }
}

/** A muscle to tap: nothing, then a main one in solid ink, then a helper on the raised colour. */
@Composable
private fun MuscleChip(
    name: String,
    share: Double?,
    onClick: () -> Unit,
) {
    val shape = RoundedCornerShape(Dimens.ControlRadius)
    val main = share == MAIN_SHARE
    val content =
        if (main) {
            Ledger.colors.onInk
        } else if (share != null) {
            Ledger.colors.ink
        } else {
            Ledger.colors.secondary
        }
    Row(
        modifier =
            Modifier
                .clip(shape)
                .background(
                    if (main) {
                        Ledger.colors.ink
                    } else if (share != null) {
                        Ledger.colors.raised
                    } else {
                        Color.Transparent
                    },
                ).border(Dimens.StrongRule, if (share == null) Ledger.colors.hairline else Ledger.colors.ink, shape)
                .clickable(role = Role.Button, onClick = onClick)
                .heightIn(min = Dimens.TouchTarget)
                .padding(horizontal = 12.dp)
                .semantics { selected = share != null },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(name, style = Ledger.type.tab, color = content)
        if (share != null) {
            Text(
                stringResource(if (main) R.string.training_main else R.string.training_helper),
                style = Ledger.type.caption,
                color = content,
            )
        }
    }
}
