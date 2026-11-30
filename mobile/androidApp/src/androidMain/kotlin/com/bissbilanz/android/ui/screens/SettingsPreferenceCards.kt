package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.AppLanguage
import com.bissbilanz.android.ui.components.AppCard
import com.bissbilanz.android.ui.components.CheckboxRow
import com.bissbilanz.android.ui.components.ChoiceDropdown
import com.bissbilanz.android.ui.components.LedgerSegmentedButton
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.SecondaryButton
import com.bissbilanz.android.ui.components.ToggleRow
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
 * dropdown below.
 */
@Composable
internal fun AiTaskProcessorCard(
    prefs: Preferences?,
    onProcessorChange: (GenPreferencesUpdate.AiTaskProcessor) -> Unit,
    onAutoLogChange: (Boolean) -> Unit,
    claude: ClaudeCapability? = null,
) {
    AppCard(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                stringResource(R.string.settings_ai_task_processor_title),
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
            )
            Spacer(modifier = Modifier.height(4.dp))
            Text(
                stringResource(R.string.settings_ai_task_processor_desc),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(modifier = Modifier.height(8.dp))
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
            ChoiceDropdown(
                selectedLabel =
                    when {
                        deviceSelected -> deviceOption.first
                        claudeSelected -> claudeOption.first
                        else -> assistantOption.first
                    },
                options = processorOptions,
                onSelect = { if (it.value != effective) onProcessorChange(it) },
                enabledOf = { it != GenPreferencesUpdate.AiTaskProcessor.claude || claudeAvailable },
            )
            if (deviceSelected) {
                Spacer(modifier = Modifier.height(8.dp))
                // The server cannot tell whether this account has an iPhone, so
                // this hint carries the warning that tasks wait for that app.
                Text(
                    stringResource(R.string.settings_ai_task_processor_device_hint),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (claudeAvailable || claudeSelected) {
                Spacer(modifier = Modifier.height(8.dp))
                Text(
                    stringResource(R.string.settings_ai_task_processor_claude_privacy),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (claudeSelected) {
                if (!claudeAvailable) {
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        stringResource(R.string.settings_ai_task_processor_claude_unavailable_hint),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error,
                    )
                } else {
                    claude?.remainingBudgetUsd?.let { remaining ->
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            stringResource(R.string.settings_ai_task_processor_claude_remaining, formatUsd(remaining)),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
            if (deviceSelected || claudeSelected) {
                val autoLog = prefs?.aiTaskAutoLog ?: false
                Spacer(modifier = Modifier.height(8.dp))
                ToggleRow(
                    label = stringResource(R.string.settings_ai_task_auto_log_label),
                    supportingText =
                        when {
                            deviceSelected -> stringResource(R.string.settings_ai_task_auto_log_hint)
                            claudeAvailable -> stringResource(R.string.settings_ai_task_auto_log_hint_claude)
                            else -> null
                        },
                    checked = autoLog,
                    onCheckedChange = { onAutoLogChange(it) },
                )
            }
        }
    }
}

@Composable
internal fun CustomMealTypesCard(
    customMealTypes: List<MealType>,
    onAddClick: () -> Unit,
) {
    AppCard(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(
                    stringResource(R.string.settings_custom_meal_types),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                )
                IconButton(onClick = { onAddClick() }) {
                    Icon(Icons.Default.Add, stringResource(R.string.settings_add_meal_type))
                }
            }
            if (customMealTypes.isEmpty()) {
                Text(
                    stringResource(R.string.settings_default_meals_only),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    style = MaterialTheme.typography.bodySmall,
                )
            } else {
                customMealTypes.forEach { mealType ->
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(mealType.name)
                    }
                }
            }
        }
    }
}

@Composable
internal fun FavoriteLoggingCard(
    mode: String,
    onModeChange: (GenPreferencesUpdate.FavoriteMealAssignmentMode) -> Unit,
) {
    AppCard(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                stringResource(R.string.settings_favorite_logging),
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
            )
            Spacer(modifier = Modifier.height(8.dp))
            Row(
                modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                RadioButton(
                    selected = mode == "time_based",
                    onClick = {
                        onModeChange(GenPreferencesUpdate.FavoriteMealAssignmentMode.time_based)
                    },
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(stringResource(R.string.settings_auto_assign_by_time))
            }
            Row(
                modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                RadioButton(
                    selected = mode == "ask_meal",
                    onClick = {
                        onModeChange(GenPreferencesUpdate.FavoriteMealAssignmentMode.ask_meal)
                    },
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(stringResource(R.string.settings_always_ask))
            }
        }
    }
}

@Composable
internal fun VisibleNutrientsCard(
    selected: Set<String>?,
    dirty: Boolean,
    onSelectionChange: (Set<String>) -> Unit,
    onSave: () -> Unit,
) {
    AppCard(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                stringResource(R.string.settings_visible_nutrients),
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
            )
            Spacer(modifier = Modifier.height(4.dp))
            Text(
                stringResource(R.string.settings_visible_nutrients_desc),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(modifier = Modifier.height(8.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                SecondaryButton(
                    onClick = {
                        onSelectionChange(ALL_NUTRIENT_KEYS.toSet())
                    },
                    modifier = Modifier.weight(1f),
                ) { Text(stringResource(R.string.settings_select_all)) }
                SecondaryButton(
                    onClick = {
                        onSelectionChange(emptySet())
                    },
                    modifier = Modifier.weight(1f),
                ) { Text(stringResource(R.string.settings_deselect_all)) }
            }
            Spacer(modifier = Modifier.height(8.dp))
            selected?.let { selected ->
                nutrientCategories().forEach { (category, nutrients) ->
                    Text(
                        category,
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.padding(top = 8.dp, bottom = 4.dp),
                    )
                    nutrients.forEach { (key, label) ->
                        CheckboxRow(
                            label = label,
                            checked = key in selected,
                            onCheckedChange = { checked ->
                                onSelectionChange(if (checked) selected + key else selected - key)
                            },
                        )
                    }
                }
            }
            if (dirty) {
                Spacer(modifier = Modifier.height(12.dp))
                PrimaryButton(
                    onClick = {
                        onSave()
                    },
                    modifier = Modifier.fillMaxWidth(),
                ) { Text(stringResource(R.string.action_save)) }
            }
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
internal fun LanguageCard() {
    val context = LocalContext.current
    var selected by remember { mutableStateOf(AppLanguage.current(context)) }

    AppCard(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                stringResource(R.string.settings_language),
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
            )
            Spacer(modifier = Modifier.height(8.dp))
            val options =
                listOf(
                    AppLanguage.SYSTEM to stringResource(R.string.settings_language_system),
                    "en" to stringResource(R.string.settings_language_english),
                    "de" to stringResource(R.string.settings_language_german),
                )
            SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                options.forEachIndexed { index, (tag, label) ->
                    LedgerSegmentedButton(
                        index = index,
                        count = options.size,
                        onClick = {
                            if (tag == selected) return@LedgerSegmentedButton
                            selected = tag
                            AppLanguage.applyAndRefresh(context, tag)
                        },
                        selected = selected == tag,
                    ) {
                        Text(label)
                    }
                }
            }
        }
    }
}

/** Light, dark, or the system's choice. Device-local, like the language. */
@Composable
internal fun AppearanceCard() {
    val context = LocalContext.current
    val prefs = remember(context) { ThemeMode.prefs(context) }
    val mode by rememberPreference(prefs) { ThemeMode.read(prefs) }

    AppCard(modifier = Modifier.fillMaxWidth()) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(
                stringResource(R.string.settings_appearance),
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
            )
            Spacer(modifier = Modifier.height(8.dp))
            val options =
                listOf(
                    stringResource(R.string.settings_theme_system) to ThemeMode.SYSTEM,
                    stringResource(R.string.settings_theme_light) to ThemeMode.LIGHT,
                    stringResource(R.string.settings_theme_dark) to ThemeMode.DARK,
                )
            ChoiceDropdown(
                selectedLabel = options.first { it.second == mode }.first,
                options = options,
                onSelect = { ThemeMode.save(context, it) },
                label = stringResource(R.string.settings_theme),
            )
        }
    }
}
