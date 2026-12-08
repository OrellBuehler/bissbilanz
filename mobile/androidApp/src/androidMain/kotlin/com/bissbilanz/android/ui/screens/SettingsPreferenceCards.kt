package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.todayHeroFigure
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.AppLanguage
import com.bissbilanz.android.ui.components.CheckboxRow
import com.bissbilanz.android.ui.components.ChoiceRow
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.LinkAction
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.SectionIconAction
import com.bissbilanz.android.ui.components.SettingCaption
import com.bissbilanz.android.ui.components.SettingSubheader
import com.bissbilanz.android.ui.components.SettingToggleRow
import com.bissbilanz.android.ui.components.SettingsSection
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.ThemeMode
import com.bissbilanz.android.ui.util.rememberPreference
import com.bissbilanz.android.util.formatUsd
import com.bissbilanz.api.generated.model.ClaudeCapability
import com.bissbilanz.model.MealType
import com.bissbilanz.model.Preferences
import com.bissbilanz.util.effectiveAiTaskProcessor
import com.bissbilanz.util.isClaudeAvailable
import com.bissbilanz.api.generated.model.PreferencesUpdate as GenPreferencesUpdate

/**
 * AI task processor: who resolves the meal-logging tasks queued from the AI meal sheet,
 * the MCP assistant, Claude on the server, or the user's own iPhone running Foundation
 * Models on-device (or Private Cloud Compute). The iPhone cannot be chosen here; see the
 * options below.
 */
@Composable
internal fun AiTaskProcessorCard(
    prefs: Preferences?,
    onProcessorChange: (GenPreferencesUpdate.AiTaskProcessor) -> Unit,
    onAutoLogChange: (Boolean) -> Unit,
    claude: ClaudeCapability? = null,
) {
    SettingsSection(
        title = stringResource(R.string.settings_ai_task_processor_title),
        description = stringResource(R.string.settings_ai_task_processor_desc),
    ) {
        // The legacy aiTaskProcessor reads "assistant" while Claude is stored, so the
        // selection is compared against the effective processor, never the legacy field.
        val effective = prefs?.effectiveAiTaskProcessor()
        // The device processor is iPhone-only, so Android never offers it. An account
        // that already has it set still lists it, so the stored value stays visible
        // and is only replaced by an explicit pick of the assistant.
        val deviceSelected = effective == GenPreferencesUpdate.AiTaskProcessor.device.value
        val claudeSelected = effective == GenPreferencesUpdate.AiTaskProcessor.claude.value
        val claudeAvailable = claude.isClaudeAvailable()
        val assistantOption =
            stringResource(R.string.settings_ai_task_processor_assistant) to
                GenPreferencesUpdate.AiTaskProcessor.assistant
        val deviceOption =
            stringResource(R.string.settings_ai_task_processor_device) to
                GenPreferencesUpdate.AiTaskProcessor.device
        val claudeOption =
            stringResource(
                if (claudeAvailable) {
                    R.string.settings_ai_task_processor_claude
                } else {
                    R.string.settings_ai_task_processor_claude_unavailable
                },
            ) to GenPreferencesUpdate.AiTaskProcessor.claude
        val processorOptions =
            buildList {
                add(assistantOption)
                if (deviceSelected) add(deviceOption)
                if (claudeAvailable || claudeSelected) add(claudeOption)
            }
        val notes =
            buildList {
                // The server cannot tell whether this account has an iPhone, so
                // this hint carries the warning that tasks wait for that app.
                if (deviceSelected) add(stringResource(R.string.settings_ai_task_processor_device_hint) to false)
                if (claudeAvailable || claudeSelected) add(stringResource(R.string.settings_ai_task_processor_claude_privacy) to false)
                if (claudeSelected && !claudeAvailable) {
                    add(stringResource(R.string.settings_ai_task_processor_claude_unavailable_hint) to true)
                } else if (claudeSelected) {
                    claude?.remainingBudgetUsd?.let { remaining ->
                        add(stringResource(R.string.settings_ai_task_processor_claude_remaining, formatUsd(remaining)) to false)
                    }
                }
            }
        ChoiceRow(
            label = stringResource(R.string.settings_ai_task_processor_label),
            selectedLabel =
                when {
                    deviceSelected -> deviceOption.first
                    claudeSelected -> claudeOption.first
                    else -> assistantOption.first
                },
            options = processorOptions,
            onSelect = { if (it.value != effective) onProcessorChange(it) },
            enabledOf = { it != GenPreferencesUpdate.AiTaskProcessor.claude || claudeAvailable },
            divider = notes.isEmpty() && (deviceSelected || claudeSelected),
        )
        if (notes.isNotEmpty()) {
            Column(modifier = Modifier.padding(bottom = 10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                notes.forEach { (text, problem) ->
                    SettingCaption(text, color = if (problem) Ledger.colors.destructive else Ledger.colors.secondary)
                }
            }
            if (deviceSelected || claudeSelected) HairlineRule()
        }
        if (deviceSelected || claudeSelected) {
            SettingToggleRow(
                label = stringResource(R.string.settings_ai_task_auto_log_label),
                supportingText =
                    when {
                        deviceSelected -> stringResource(R.string.settings_ai_task_auto_log_hint)
                        claudeAvailable -> stringResource(R.string.settings_ai_task_auto_log_hint_claude)
                        else -> null
                    },
                checked = prefs?.aiTaskAutoLog ?: false,
                onCheckedChange = { onAutoLogChange(it) },
                divider = false,
            )
        }
    }
}

/** The user's own meal types, with "+" in the section header to add one. */
@Composable
internal fun CustomMealTypesSection(
    customMealTypes: List<MealType>,
    onAddClick: () -> Unit,
) {
    SettingsSection(
        title = stringResource(R.string.settings_custom_meal_types),
        trailing = {
            SectionIconAction(
                icon = Icons.Default.Add,
                contentDescription = stringResource(R.string.settings_add_meal_type),
                onClick = onAddClick,
                tint = Ledger.colors.accent,
            )
        },
    ) {
        if (customMealTypes.isEmpty()) {
            SettingCaption(stringResource(R.string.settings_default_meals_only), Modifier.padding(vertical = 10.dp))
        } else {
            customMealTypes.forEachIndexed { index, mealType ->
                LedgerRow(label = mealType.name, divider = index != customMealTypes.lastIndex)
            }
        }
    }
}

/** Which meal a favorite is logged to: picked by the time of day, or asked every time. */
@Composable
internal fun FavoriteLoggingRow(
    mode: String,
    onModeChange: (GenPreferencesUpdate.FavoriteMealAssignmentMode) -> Unit,
    divider: Boolean = true,
) {
    val options =
        listOf(
            stringResource(R.string.settings_auto_assign_by_time) to GenPreferencesUpdate.FavoriteMealAssignmentMode.time_based,
            stringResource(R.string.settings_always_ask) to GenPreferencesUpdate.FavoriteMealAssignmentMode.ask_meal,
        )
    ChoiceRow(
        label = stringResource(R.string.settings_favorite_logging),
        selectedLabel = (options.firstOrNull { it.second.value == mode } ?: options.first()).first,
        options = options,
        onSelect = onModeChange,
        divider = divider,
    )
}

@Composable
internal fun TodayFigureRow(
    prefs: Preferences?,
    onSelect: (GenPreferencesUpdate.TodayHeroFigure) -> Unit,
    divider: Boolean = true,
) {
    val options =
        listOf(
            stringResource(R.string.settings_today_figure_remaining) to GenPreferencesUpdate.TodayHeroFigure.remaining,
            stringResource(R.string.settings_today_figure_eaten) to GenPreferencesUpdate.TodayHeroFigure.eaten,
            stringResource(R.string.settings_today_figure_budget) to GenPreferencesUpdate.TodayHeroFigure.budget,
        )
    val selected = todayHeroFigure(prefs?.todayHeroFigure)
    ChoiceRow(
        label = stringResource(R.string.settings_today_figure),
        supportingText = stringResource(R.string.settings_today_figure_desc),
        selectedLabel = options.first { it.second == selected }.first,
        options = options,
        onSelect = onSelect,
        selected = selected,
        divider = divider,
    )
}

@Composable
internal fun VisibleNutrientsSection(
    selected: Set<String>?,
    dirty: Boolean,
    onSelectionChange: (Set<String>) -> Unit,
    onSave: () -> Unit,
) {
    SettingsSection(
        title = stringResource(R.string.settings_visible_nutrients),
        description = stringResource(R.string.settings_visible_nutrients_desc),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(24.dp)) {
            LinkAction(stringResource(R.string.settings_select_all), { onSelectionChange(ALL_NUTRIENT_KEYS.toSet()) })
            LinkAction(stringResource(R.string.settings_deselect_all), { onSelectionChange(emptySet()) })
        }
        selected?.let { selected ->
            val categories = nutrientCategories()
            categories.forEachIndexed { categoryIndex, (category, nutrients) ->
                SettingSubheader(category)
                HairlineRule()
                nutrients.forEachIndexed { nutrientIndex, (key, label) ->
                    CheckboxRow(
                        label = label,
                        checked = key in selected,
                        onCheckedChange = { checked ->
                            onSelectionChange(if (checked) selected + key else selected - key)
                        },
                    )
                    if (categoryIndex != categories.lastIndex || nutrientIndex != nutrients.lastIndex) HairlineRule()
                }
            }
        }
        if (dirty) {
            Spacer(modifier = Modifier.height(16.dp))
            PrimaryButton(
                text = stringResource(R.string.action_save),
                onClick = onSave,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}

/**
 * In-app language override, the Android counterpart of the iOS English/Deutsch picker.
 *
 * Device-local, not a server preference: which language the phone speaks is a property of
 * the phone. On API 33+ the choice is handed to the platform's per-app language and also
 * appears in Android's own app settings; below that it is stored locally and applied by
 * rebuilding the activity, which is why picking a language restarts this screen there.
 */
@Composable
internal fun LanguageRow(divider: Boolean = true) {
    val context = LocalContext.current
    var selected by remember { mutableStateOf(AppLanguage.current(context)) }
    val options =
        listOf(
            stringResource(R.string.settings_language_system) to AppLanguage.SYSTEM,
            stringResource(R.string.settings_language_english) to "en",
            stringResource(R.string.settings_language_german) to "de",
        )
    ChoiceRow(
        label = stringResource(R.string.settings_language),
        selectedLabel = (options.firstOrNull { it.second == selected } ?: options.first()).first,
        options = options,
        onSelect = { tag ->
            if (tag != selected) {
                selected = tag
                AppLanguage.applyAndRefresh(context, tag)
            }
        },
        divider = divider,
    )
}

/** Light, dark, or the system's choice. Device-local, like the language. */
@Composable
internal fun AppearanceRow(divider: Boolean = true) {
    val context = LocalContext.current
    val prefs = remember(context) { ThemeMode.prefs(context) }
    val mode by rememberPreference(prefs) { ThemeMode.read(prefs) }
    val options =
        listOf(
            stringResource(R.string.settings_theme_system) to ThemeMode.SYSTEM,
            stringResource(R.string.settings_theme_light) to ThemeMode.LIGHT,
            stringResource(R.string.settings_theme_dark) to ThemeMode.DARK,
        )
    ChoiceRow(
        label = stringResource(R.string.settings_appearance),
        selectedLabel = options.first { it.second == mode }.first,
        options = options,
        onSelect = { ThemeMode.save(context, it) },
        divider = divider,
    )
}
