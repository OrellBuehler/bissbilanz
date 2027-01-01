package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.layout.padding
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.navigation.tabScreen
import com.bissbilanz.android.ui.components.ChoiceRow
import com.bissbilanz.android.ui.components.FormNote
import com.bissbilanz.android.ui.components.LedgerBottomSheet
import com.bissbilanz.android.ui.components.LedgerSheetContent
import com.bissbilanz.android.ui.components.SettingActionRow
import com.bissbilanz.android.ui.components.SettingToggleRow
import com.bissbilanz.android.ui.components.SettingsSection
import com.bissbilanz.android.ui.components.training.WorkoutAlertRow
import com.bissbilanz.api.generated.model.Preferences
import com.bissbilanz.api.generated.model.PreferencesUpdate
import com.bissbilanz.training.EffortPrompt
import com.bissbilanz.training.EffortScale

private const val SUGGESTED_TO_REPLACE = "favorites"

/** The switch that adds the training screens, the card on Today, and how effort is asked and shown. */
@Composable
internal fun TrainingSettingsSection(
    prefs: Preferences?,
    onEnabledChange: (Boolean) -> Unit,
    onWidgetChange: (Boolean) -> Unit,
    onPromptChange: (PreferencesUpdate.EffortPrompt) -> Unit,
    onScaleChange: (PreferencesUpdate.EffortScale) -> Unit,
) {
    val enabled = prefs?.trainingEnabled == true
    SettingsSection(stringResource(R.string.training_settings)) {
        SettingToggleRow(
            label = stringResource(R.string.training_settings_enable),
            supportingText = stringResource(R.string.training_settings_enable_desc),
            checked = enabled,
            onCheckedChange = onEnabledChange,
            divider = enabled,
        )
        if (enabled) {
            SettingToggleRow(
                label = stringResource(R.string.training_settings_widget),
                supportingText = stringResource(R.string.training_settings_widget_desc),
                checked = prefs.showTrainingWidget == true,
                onCheckedChange = onWidgetChange,
            )
            WorkoutAlertRow()
            val prompts =
                listOf(
                    stringResource(R.string.training_prompt_last) to PreferencesUpdate.EffortPrompt.last,
                    stringResource(R.string.training_prompt_every) to PreferencesUpdate.EffortPrompt.every,
                    stringResource(R.string.training_prompt_never) to PreferencesUpdate.EffortPrompt.never,
                )
            val prompt =
                when (EffortPrompt.of(prefs.effortPrompt)) {
                    EffortPrompt.LAST -> PreferencesUpdate.EffortPrompt.last
                    EffortPrompt.EVERY -> PreferencesUpdate.EffortPrompt.every
                    EffortPrompt.NEVER -> PreferencesUpdate.EffortPrompt.never
                }
            ChoiceRow(
                label = stringResource(R.string.training_settings_prompt),
                supportingText = stringResource(R.string.training_settings_prompt_desc),
                selectedLabel = prompts.first { it.second == prompt }.first,
                options = prompts,
                onSelect = onPromptChange,
                selected = prompt,
            )
            val scales =
                listOf(
                    stringResource(R.string.training_scale_left) to PreferencesUpdate.EffortScale.left,
                    stringResource(R.string.training_scale_rpe) to PreferencesUpdate.EffortScale.rpe,
                )
            val scale =
                when (EffortScale.of(prefs.effortScale)) {
                    EffortScale.LEFT -> PreferencesUpdate.EffortScale.left
                    EffortScale.RPE -> PreferencesUpdate.EffortScale.rpe
                }
            ChoiceRow(
                label = stringResource(R.string.training_settings_scale),
                selectedLabel = scales.first { it.second == scale }.first,
                options = scales,
                onSelect = onScaleChange,
                selected = scale,
                divider = false,
            )
        }
    }
}

/** Training stays under More, as before, unless the user gives it a tab: a free place or that of another one. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun TrainingTabSheet(
    tabs: List<String>,
    hasRoom: Boolean,
    onAdd: () -> Unit,
    onReplace: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    LedgerBottomSheet(onDismissRequest = onDismiss) {
        LedgerSheetContent(title = stringResource(R.string.training_tab_question), onClose = onDismiss, titleMaxLines = 2) {
            FormNote(stringResource(R.string.training_tab_question_desc), Modifier.padding(bottom = 8.dp))
            SettingActionRow(stringResource(R.string.training_tab_more), onDismiss)
            if (hasRoom) SettingActionRow(stringResource(R.string.training_tab_add), onAdd)
            val replaceable = tabs.sortedByDescending { it == SUGGESTED_TO_REPLACE }
            replaceable.forEach { id ->
                val name = stringResource(tabScreen(id).titleRes)
                SettingActionRow(
                    stringResource(R.string.training_tab_instead, name),
                    { onReplace(id) },
                    divider = id != replaceable.last(),
                )
            }
        }
    }
}
