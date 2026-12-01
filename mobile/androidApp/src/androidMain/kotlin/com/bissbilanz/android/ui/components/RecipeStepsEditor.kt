package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.util.MAX_RECIPE_STEPS
import com.bissbilanz.util.MAX_RECIPE_STEP_TEXT
import com.bissbilanz.util.RecipeStepDraft
import com.bissbilanz.util.moved
import com.bissbilanz.util.newTempId

/**
 * The "Steps" section of the recipe form: a section header with its add action, then per
 * step a numbered eyebrow with reorder and remove actions, the multi-line text and an
 * optional photo, hairlines between steps. The list itself is owned by the caller so the
 * form can send it along with the rest of the recipe; [onStepUploadingChange] reports a
 * step photo upload in flight by step key.
 */
@Composable
fun RecipeStepsEditor(
    steps: List<RecipeStepDraft>,
    onStepsChange: (List<RecipeStepDraft>) -> Unit,
    modifier: Modifier = Modifier,
    onStepUploadingChange: (String, Boolean) -> Unit = { _, _ -> },
) {
    Column(modifier = modifier.fillMaxWidth()) {
        SectionHeader(stringResource(R.string.recipe_edit_steps_count, steps.size)) {
            SectionAddAction(
                text = stringResource(R.string.action_add),
                onClick = { onStepsChange(steps + RecipeStepDraft(key = newTempId())) },
                enabled = steps.size < MAX_RECIPE_STEPS,
            )
        }

        steps.forEachIndexed { index, step ->
            key(step.key) {
                val number = index + 1
                Column(
                    modifier = Modifier.fillMaxWidth().padding(top = 4.dp, bottom = 14.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Eyebrow(
                            stringResource(R.string.recipe_edit_step_label, number),
                            color = Ledger.colors.ink,
                            modifier = Modifier.weight(1f),
                        )
                        HeaderIconAction(
                            Icons.Default.KeyboardArrowUp,
                            stringResource(R.string.recipe_edit_step_move_up, number),
                            { onStepsChange(steps.moved(index, -1)) },
                            enabled = index > 0,
                        )
                        HeaderIconAction(
                            Icons.Default.KeyboardArrowDown,
                            stringResource(R.string.recipe_edit_step_move_down, number),
                            { onStepsChange(steps.moved(index, 1)) },
                            enabled = index < steps.lastIndex,
                        )
                        HeaderIconAction(
                            Icons.Default.Close,
                            stringResource(R.string.recipe_edit_step_remove, number),
                            { onStepsChange(steps.filterIndexed { i, _ -> i != index }) },
                            tint = Ledger.colors.destructive,
                        )
                    }
                    LedgerLabeledField(
                        value = step.text,
                        onValueChange = { text ->
                            if (text.length <= MAX_RECIPE_STEP_TEXT) {
                                onStepsChange(steps.map { if (it.key == step.key) it.copy(text = text) else it })
                            }
                        },
                        label = stringResource(R.string.recipe_edit_step_hint),
                        singleLine = false,
                        minLines = 3,
                        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    RecipeStepPhotoField(
                        stepNumber = number,
                        imageUrl = step.imageUrl,
                        onImageUrlChange = { url ->
                            onStepsChange(steps.map { if (it.key == step.key) it.copy(imageUrl = url) else it })
                        },
                        onUploadingChange = { onStepUploadingChange(step.key, it) },
                    )
                }
                HairlineRule()
            }
        }

        if (steps.isEmpty()) {
            FormNote(stringResource(R.string.recipe_edit_no_steps), modifier = Modifier.padding(vertical = 12.dp))
        }
    }
}
