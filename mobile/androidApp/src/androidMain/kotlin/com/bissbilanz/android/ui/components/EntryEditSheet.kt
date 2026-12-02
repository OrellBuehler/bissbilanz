package com.bissbilanz.android.ui.components

import android.util.Log
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CalendarToday
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.SheetState
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.dayLabel
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.android.util.toEditableString
import com.bissbilanz.model.Entry
import com.bissbilanz.model.EntryCreate
import com.bissbilanz.model.EntryUpdate
import com.bissbilanz.model.Recipe
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.PreferencesRepository
import com.bissbilanz.repository.RecipeRepository
import com.bissbilanz.util.EntryField
import com.bissbilanz.util.RecipeServingAmount
import com.bissbilanz.util.formatAsInt
import com.bissbilanz.util.mealForCurrentTime
import com.bissbilanz.util.mealTypes
import com.bissbilanz.util.normalizeMealType
import com.bissbilanz.util.recipeServingAmount
import com.bissbilanz.util.resolvedName
import com.bissbilanz.util.toLocalizedDoubleOrNull
import com.bissbilanz.util.toNutrientDoubles
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.datetime.LocalDate
import kotlinx.datetime.LocalDateTime
import kotlinx.datetime.LocalTime
import kotlinx.datetime.TimeZone
import kotlinx.datetime.toInstant
import kotlinx.datetime.toLocalDateTime
import kotlinx.datetime.todayIn
import org.koin.compose.koinInject
import kotlin.time.Clock
import kotlin.time.Instant

/** How far the servings stepper moves per tap, the same step as Log food's. */
private const val SERVINGS_STEP = 0.5

/**
 * Edits a logged entry, or (with a null [entryId]) adds a quick entry to [date]. A Ledger
 * form sheet: the food's name as the title, meal, day and time as picker lines, a quick
 * entry's nutrition as number lines, and the servings stepper beside Save in the bottom bar.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EntryEditSheet(
    entryId: String?,
    date: String?,
    onDismiss: () -> Unit,
    onSaved: () -> Unit,
    onMoved: (String) -> Unit = {},
    // The caller usually has the entry already; passing it seeds the form on the first frame.
    initialEntry: Entry? = null,
) {
    val entryRepo: EntryRepository = koinInject()
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val isEditing = entryId != null
    var entry by remember(entryId) { mutableStateOf(initialEntry?.takeIf { it.id == entryId }) }
    val today = Clock.System.todayIn(TimeZone.currentSystemDefault()).toString()

    LaunchedEffect(entryId) {
        if (entryId != null && entry == null) {
            // The list may still hold the temp id of an entry whose upload has since
            // swapped it for the server record.
            val currentId = entryRepo.resolveId(entryId)
            val entries = entryRepo.entriesByDate(date ?: today).first()
            val found = entries.find { it.id == currentId }
            if (found != null) entry = found else onDismiss()
        }
    }

    if (isEditing && entry == null) {
        LedgerBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState) {
            LedgerSheetContent(
                title = stringResource(R.string.entry_edit_title),
                onClose = onDismiss,
            ) {
                Box(
                    modifier = Modifier.fillMaxWidth().heightIn(min = 320.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    LedgerLoadingRow()
                }
            }
        }
    } else {
        EntryEditForm(entry, entryId, date, sheetState, onDismiss, onSaved, onMoved)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun EntryEditForm(
    entry: Entry?,
    entryId: String?,
    date: String?,
    sheetState: SheetState,
    onDismiss: () -> Unit,
    onSaved: () -> Unit,
    onMoved: (String) -> Unit,
) {
    val entryRepo: EntryRepository = koinInject()
    val prefsRepo: PreferencesRepository = koinInject()
    val recipeRepo: RecipeRepository = koinInject()
    val errorReporter: ErrorReporter = koinInject()
    val scope = rememberCoroutineScope()
    var isSaving by remember { mutableStateOf(false) }
    val isEditing = entryId != null
    val preferencesFlow = remember(prefsRepo) { prefsRepo.preferences() }
    val prefs by preferencesFlow.collectAsStateWithLifecycle(null)
    val visibleNutrientKeys = prefs?.visibleNutrients?.toSet()

    val today = Clock.System.todayIn(TimeZone.currentSystemDefault()).toString()

    // The recipe list is cached without ingredients; without a cooked weight the serving
    // amount needs them, so the detail is fetched once and the row appears when it lands.
    val recipeId = entry?.recipeId
    var recipe by remember(recipeId) { mutableStateOf<Recipe?>(null) }
    LaunchedEffect(recipeId) {
        if (recipeId == null) return@LaunchedEffect
        val cached = withContext(Dispatchers.IO) { recipeRepo.getRecipeCached(recipeId) }
        recipe = cached
        if ((cached?.cookedWeight ?: 0.0) > 0.0 || !cached?.ingredients.isNullOrEmpty()) return@LaunchedEffect
        try {
            recipe = recipeRepo.getRecipe(recipeId)
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            Log.e("EntryEditSheet", "Failed to load recipe", e)
            errorReporter.captureException(e)
        }
    }

    val seedTime =
        entry
            ?.let { it.eatenAt ?: it.createdAt }
            ?.let { runCatching { Instant.parse(it) }.getOrNull() }
            ?.toLocalDateTime(TimeZone.currentSystemDefault())

    // Form state, seeded from the entry on the first frame
    var servings by rememberSaveable { mutableStateOf(entry?.servings?.toEditableString() ?: "1") }
    var mealType by rememberSaveable { mutableStateOf(entry?.let { normalizeMealType(it.mealType) } ?: mealForCurrentTime()) }
    var notes by rememberSaveable { mutableStateOf(entry?.notes ?: "") }
    var eatenDate by rememberSaveable { mutableStateOf(entry?.date) }
    var eatenHour by rememberSaveable { mutableStateOf(seedTime?.hour) }
    var eatenMinute by rememberSaveable { mutableStateOf(seedTime?.minute) }
    var showDatePicker by rememberSaveable { mutableStateOf(false) }
    var showTimePicker by rememberSaveable { mutableStateOf(false) }
    var quickName by rememberSaveable { mutableStateOf(entry?.quickName ?: "") }
    var quickCalories by rememberSaveable { mutableStateOf(entry?.quickCalories?.toEditableString() ?: "") }
    var quickProtein by rememberSaveable { mutableStateOf(entry?.quickProtein?.toEditableString() ?: "") }
    var quickCarbs by rememberSaveable { mutableStateOf(entry?.quickCarbs?.toEditableString() ?: "") }
    var quickFat by rememberSaveable { mutableStateOf(entry?.quickFat?.toEditableString() ?: "") }
    var quickFiber by rememberSaveable { mutableStateOf(entry?.quickFiber?.toEditableString() ?: "") }
    var quickNutrients by rememberSaveable {
        mutableStateOf<Map<String, String>>(
            entry?.quickNutrients.orEmpty().mapValues { (_, value) -> value.toEditableString() },
        )
    }
    var showDeleteDialog by rememberSaveable { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    // A quick entry carries its own nutrition; a food- or recipe-backed one takes it
    // from the record behind it, which is edited in that record's own sheet.
    val isQuickEntry = entry?.let { it.foodId == null && it.recipeId == null } == true
    val showQuickFields = !isEditing || isQuickEntry
    // The server requires foodId, recipeId or positive quickCalories. For a quick entry
    // that hasn't uploaded yet the edit is merged into the still-queued create
    // (coalesceQueuedCreate); an emptied calorie field would drop quickCalories from
    // that create, the POST would 400, and the sync queue dead-letters client errors,
    // stranding the entry as a local temp_ row forever.
    // The same rule holds for a new quick add, which is always a quick entry.
    val caloriesValid = !showQuickFields || (quickCalories.toLocalizedDoubleOrNull() ?: 0.0) > 0.0
    val servingsValue = servings.toLocalizedDoubleOrNull()
    val servingsValid = !isEditing || (servingsValue ?: 0.0) > 0.0
    val canSave = caloriesValid && servingsValid
    val unknownName = stringResource(R.string.entry_edit_unknown)
    val deleteFailedMessage = stringResource(R.string.entry_edit_delete_failed)
    val saveFailedMessage = stringResource(R.string.entry_edit_save_failed)
    val selectedDayLabel = dayLabel(LocalDate.parse(eatenDate ?: date ?: today))
    val movedMessage = stringResource(R.string.entry_edit_moved, selectedDayLabel)

    if (showDeleteDialog && entry != null) {
        val name = entry.resolvedName()
        LedgerAlertDialog(
            onDismissRequest = { showDeleteDialog = false },
            title = stringResource(R.string.entry_edit_delete_title),
            body = { Text(stringResource(R.string.entry_edit_delete_text, name)) },
            confirmButton = {
                DialogAction(
                    stringResource(R.string.action_delete),
                    tone = DialogActionTone.Destructive,
                    onClick = {
                        val id = entry.id
                        scope.launch {
                            try {
                                entryRepo.deleteEntry(id)
                                showDeleteDialog = false
                                sheetState.hide()
                                onSaved()
                            } catch (e: Exception) {
                                if (e is kotlinx.coroutines.CancellationException) throw e
                                Log.e("EntryEditSheet", "Failed to delete entry", e)
                                errorReporter.captureException(e)
                                showDeleteDialog = false
                                errorMessage = deleteFailedMessage
                            }
                        }
                    },
                )
            },
            dismissButton = {
                DialogAction(
                    stringResource(R.string.dialog_cancel),
                    { showDeleteDialog = false },
                    tone = DialogActionTone.Dismiss,
                )
            },
        )
    }

    if (showDatePicker) {
        LedgerDatePickerDialog(
            initialDate = LocalDate.parse(eatenDate ?: date ?: today),
            onDismiss = { showDatePicker = false },
            onConfirm = { eatenDate = it.toString() },
            yearRange = 1900..2100,
        )
    }

    if (showTimePicker) {
        val nowLocal = Clock.System.now().toLocalDateTime(TimeZone.currentSystemDefault())
        LedgerTimePickerDialog(
            initialHour = eatenHour ?: nowLocal.hour,
            initialMinute = eatenMinute ?: nowLocal.minute,
            onDismiss = { showTimePicker = false },
            onConfirm = { hour, minute ->
                eatenHour = hour
                eatenMinute = minute
                showTimePicker = false
            },
        )
    }

    val save: () -> Unit = {
        isSaving = true
        scope.launch {
            try {
                if (isEditing) {
                    val id = entry?.id ?: return@launch
                    entryRepo.updateEntry(
                        id,
                        EntryUpdate(
                            mealType = mealType,
                            servings = servings.toLocalizedDoubleOrNull(),
                            notes = notes.ifBlank { null },
                            date = eatenDate,
                            eatenAt =
                                buildEatenAt(eatenDate, eatenHour, eatenMinute),
                            quickName =
                                if (isQuickEntry) quickName.trim().ifBlank { null } else null,
                            quickCalories =
                                if (isQuickEntry) quickCalories.toLocalizedDoubleOrNull() else null,
                            quickProtein =
                                if (isQuickEntry) quickProtein.toLocalizedDoubleOrNull() else null,
                            quickCarbs =
                                if (isQuickEntry) quickCarbs.toLocalizedDoubleOrNull() else null,
                            quickFat =
                                if (isQuickEntry) quickFat.toLocalizedDoubleOrNull() else null,
                            quickFiber =
                                if (isQuickEntry) quickFiber.toLocalizedDoubleOrNull() else null,
                            quickNutrients =
                                if (isQuickEntry) {
                                    quickNutrients.toNutrientDoubles().ifEmpty { null }
                                } else {
                                    null
                                },
                        ),
                        // A field the user emptied has to travel as an
                        // explicit clear: `EntryUpdate` encodes both
                        // "unchanged" and "cleared" as null.
                        clearedEntryFields(
                            isQuickEntry = isQuickEntry,
                            notes = notes,
                            quickName = quickName,
                            quickCalories = quickCalories,
                            quickProtein = quickProtein,
                            quickCarbs = quickCarbs,
                            quickFat = quickFat,
                            quickFiber = quickFiber,
                            quickNutrients = quickNutrients,
                        ),
                    )
                } else {
                    entryRepo.createEntry(
                        EntryCreate(
                            mealType = mealType,
                            servings = 1.0,
                            date = date ?: today,
                            quickName =
                                quickName.trim().ifBlank { null },
                            quickCalories =
                                quickCalories.toLocalizedDoubleOrNull(),
                            quickProtein =
                                quickProtein.toLocalizedDoubleOrNull(),
                            quickCarbs =
                                quickCarbs.toLocalizedDoubleOrNull(),
                            quickFat = quickFat.toLocalizedDoubleOrNull(),
                            quickFiber =
                                quickFiber.toLocalizedDoubleOrNull(),
                            quickNutrients =
                                quickNutrients.toNutrientDoubles().ifEmpty { null },
                            notes = notes.ifBlank { null },
                        ),
                    )
                }
                sheetState.hide()
                if (isEditing && eatenDate != null && eatenDate != entry?.date) {
                    onMoved(movedMessage)
                }
                onSaved()
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                Log.e("EntryEditSheet", "Failed to save entry", e)
                errorReporter.captureException(e)
                errorMessage = saveFailedMessage
            } finally {
                isSaving = false
            }
        }
    }

    // A logged food or recipe is titled by its name; a quick entry by what the sheet does.
    val title =
        when {
            isEditing && entry != null && !isQuickEntry -> entry.resolvedName()
            isEditing -> stringResource(R.string.entry_edit_title)
            else -> stringResource(R.string.entry_edit_quick_add_title)
        }
    val eyebrow =
        if (isEditing && !isQuickEntry) {
            stringResource(R.string.entry_edit_title)
        } else {
            dayLabel(LocalDate.parse(eatenDate ?: date ?: today))
        }

    LedgerBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState) {
        LedgerSheetContent(
            title = title,
            onClose = onDismiss,
            eyebrow = eyebrow,
            titleMaxLines = 2,
            actions = {
                if (isEditing && entry != null) {
                    HeaderIconAction(
                        Icons.Default.Delete,
                        stringResource(R.string.action_delete),
                        { showDeleteDialog = true },
                        tint = Ledger.colors.destructive,
                    )
                }
            },
            bottomBar = {
                if (isEditing) {
                    Stepper(
                        value = servings,
                        onValueChange = { servings = it },
                        suffix = " ×",
                        onDecrement = {
                            val next = ((servingsValue ?: 1.0) - SERVINGS_STEP).coerceAtLeast(SERVINGS_STEP)
                            servings = formatLocalizedNumber(next, 2)
                        },
                        onIncrement = { servings = formatLocalizedNumber((servingsValue ?: 0.0) + SERVINGS_STEP, 2) },
                        decrementEnabled = (servingsValue ?: 0.0) > SERVINGS_STEP,
                        decrementDescription = stringResource(R.string.log_food_less),
                        incrementDescription = stringResource(R.string.log_food_more),
                        height = Dimens.BarButtonHeight,
                        valueMinWidth = 70.dp,
                    )
                }
                PrimaryButton(
                    text = stringResource(R.string.action_save),
                    onClick = save,
                    large = true,
                    enabled = !isSaving && canSave,
                    modifier = Modifier.weight(1f),
                )
            },
        ) {
            entry?.food?.brand?.takeIf { isEditing && !isQuickEntry && it.isNotBlank() }?.let { brand ->
                Text(brand, style = Ledger.type.label, color = Ledger.colors.secondary, modifier = Modifier.padding(bottom = 12.dp))
            }

            val servingAmount = if (isEditing && entry != null && !isQuickEntry) entryServingAmount(entry, recipe) else null
            SectionHeader(stringResource(R.string.ledger_entry_details_section))
            ChoiceRow(
                label = stringResource(R.string.entry_edit_meal_type_label),
                selectedLabel = mealTypeDisplayName(mealType),
                options = mealTypes.map { mealTypeDisplayName(it) to it },
                selected = mealType,
                onSelect = { mealType = it },
                divider = isEditing,
            )

            // Date (edit mode) — lets a wrong-day AI log get moved to the right day.
            if (isEditing) {
                PickerRow(
                    label = stringResource(R.string.entry_edit_date_label),
                    value = selectedDayLabel,
                    onClick = { showDatePicker = true },
                    icon = Icons.Default.CalendarToday,
                )
                PickerRow(
                    label = stringResource(R.string.entry_edit_time_label),
                    value = formatTimeOfDay(eatenHour, eatenMinute),
                    onClick = { showTimePicker = true },
                    icon = Icons.Default.Schedule,
                    divider = servingAmount != null,
                )
                if (servingAmount != null) {
                    ServingAmountRow(
                        text = servingAmountText(servingAmount, servingsValue),
                        isEstimated = servingAmount.isEstimated,
                    )
                }
                if (!servingsValid) {
                    Text(
                        stringResource(R.string.entry_edit_servings_invalid),
                        style = Ledger.type.label,
                        color = Ledger.colors.destructive,
                        modifier = Modifier.padding(top = 8.dp),
                    )
                }
            }

            // Quick add fields
            if (showQuickFields) {
                Spacer(Modifier.height(Dimens.CardGap))
                SectionHeader(stringResource(R.string.ledger_entry_nutrition_section))
                Spacer(Modifier.height(12.dp))
                LedgerTextField(
                    value = quickName,
                    onValueChange = { quickName = it },
                    label = stringResource(R.string.food_form_name),
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(4.dp))
                NumberFieldRow(
                    label = stringResource(R.string.add_food_quick_calories),
                    value = quickCalories,
                    onValueChange = { quickCalories = it },
                    isError = !caloriesValid && quickName.isNotBlank(),
                )
                NutrientTextField(stringResource(R.string.add_food_quick_protein), quickProtein) { quickProtein = it }
                NutrientTextField(stringResource(R.string.add_food_quick_carbs), quickCarbs) { quickCarbs = it }
                NutrientTextField(stringResource(R.string.add_food_quick_fat), quickFat) { quickFat = it }
                NutrientTextField(stringResource(R.string.food_form_fiber_optional), quickFiber) { quickFiber = it }
                QuickNutrientInputs(
                    nutrients = quickNutrients,
                    onNutrientsChange = { quickNutrients = it },
                    visibleNutrientKeys = visibleNutrientKeys,
                )
            }

            // Notes
            Spacer(Modifier.height(Dimens.CardGap))
            LedgerTextArea(
                value = notes,
                onValueChange = { notes = it },
                label = stringResource(R.string.weight_notes_label),
                modifier = Modifier.fillMaxWidth(),
                minLines = 2,
                maxLines = 4,
            )

            errorMessage?.let {
                Text(it, style = Ledger.type.label, color = Ledger.colors.destructive, modifier = Modifier.padding(top = 12.dp))
            }

            if (!caloriesValid) {
                Text(
                    stringResource(R.string.entry_edit_calories_required),
                    style = Ledger.type.label,
                    color = Ledger.colors.secondary,
                    modifier = Modifier.padding(top = 12.dp),
                )
            }

            if (isSaving) {
                Spacer(Modifier.height(12.dp))
                LedgerProgressBar(progress = null)
            }
        }
    }
}

/** The entry's serving amount ("0.75 × 50 g = 37.5 g") as a ledger line, flagged when estimated. */
@Composable
private fun ServingAmountRow(
    text: String,
    isEstimated: Boolean,
) {
    LedgerRow(
        label = stringResource(R.string.food_form_serving_size),
        value = text,
        valueStyle = Ledger.type.rowValueLarge,
        minHeight = Dimens.FieldHeight,
        divider = false,
    )
    if (isEstimated) {
        Text(
            stringResource(R.string.entry_edit_serving_estimated),
            style = Ledger.type.label,
            color = Ledger.colors.secondary,
            modifier = Modifier.padding(top = 6.dp),
        )
    }
}

/**
 * What one serving of the entry's food or recipe weighs or measures: the food's serving
 * size, or for a recipe its cooked-weight or ingredient-based amount. Null when unknown.
 */
internal fun entryServingAmount(
    entry: Entry,
    recipe: Recipe?,
): RecipeServingAmount? {
    val size = entry.servingSize ?: entry.food?.servingSize
    val unit = entry.servingUnit ?: entry.food?.servingUnit?.value
    if (size != null && unit != null) return RecipeServingAmount(size, unit.replace('_', ' '), isEstimated = false)
    return recipe?.let { recipeServingAmount(it.cookedWeight, it.totalServings, it.ingredients) }
}

/**
 * "0.75 × 50 g = 37.5 g", or just the per-serving amount while the servings field holds
 * no usable number. An estimate is rounded to whole numbers.
 */
internal fun servingAmountText(
    amount: RecipeServingAmount,
    servings: Double?,
): String {
    val format: (Double) -> String = if (amount.isEstimated) ({ it.formatAsInt() }) else ({ formatLocalizedNumber(it, 1) })
    val perServing = "${format(amount.amount)} ${amount.unit}"
    if (servings == null || servings <= 0.0) return perServing
    return "${formatLocalizedNumber(servings, 2)} × $perServing = ${format(amount.amount * servings)} ${amount.unit}"
}

/** Locale-aware short time-of-day (e.g. "1:30 PM" / "13:30"), or a placeholder when unset. */
internal fun formatTimeOfDay(
    hour: Int?,
    minute: Int?,
): String {
    if (hour == null || minute == null) return "--:--"
    return java.time.LocalTime
        .of(hour, minute)
        .format(
            java.time.format.DateTimeFormatter
                .ofLocalizedTime(java.time.format.FormatStyle.SHORT),
        )
}

/**
 * Combines the entry's [date] (yyyy-MM-dd) with the picked [hour]/[minute] in the device
 * timezone and serializes it to a UTC ISO-8601 `eatenAt` instant. The day is preserved from
 * [date] so editing the time never moves the entry to another day. Returns null when any
 * input is missing, in which case the server keeps the existing eaten time.
 */
internal fun buildEatenAt(
    date: String?,
    hour: Int?,
    minute: Int?,
): String? {
    if (date.isNullOrBlank() || hour == null || minute == null) return null
    val localDate = runCatching { LocalDate.parse(date) }.getOrNull() ?: return null
    val tz = TimeZone.currentSystemDefault()
    return LocalDateTime(localDate, LocalTime(hour, minute))
        .toInstant(tz)
        .toString()
}

/**
 * The fields the editor is deliberately emptying.
 *
 * A blank input means "remove this value", but the generated `EntryUpdate` cannot tell
 * that apart from "leave it alone" — both are null — so the repository is told
 * explicitly. Quick fields only count for a quick entry: a food- or recipe-backed entry
 * takes its nutrition from the record behind it and never owns them. An unparseable
 * (but non-blank) number is left untouched rather than cleared, matching what the sheet
 * did before: the user is mid-typing, not removing the value.
 */
internal fun clearedEntryFields(
    isQuickEntry: Boolean,
    notes: String,
    quickName: String,
    quickCalories: String,
    quickProtein: String,
    quickCarbs: String,
    quickFat: String,
    quickFiber: String,
    quickNutrients: Map<String, String>,
): Set<EntryField> =
    buildSet {
        if (notes.isBlank()) add(EntryField.NOTES)
        if (!isQuickEntry) return@buildSet
        if (quickName.isBlank()) add(EntryField.QUICK_NAME)
        if (quickCalories.isBlank()) add(EntryField.QUICK_CALORIES)
        if (quickProtein.isBlank()) add(EntryField.QUICK_PROTEIN)
        if (quickCarbs.isBlank()) add(EntryField.QUICK_CARBS)
        if (quickFat.isBlank()) add(EntryField.QUICK_FAT)
        if (quickFiber.isBlank()) add(EntryField.QUICK_FIBER)
        if (quickNutrients.toNutrientDoubles().isEmpty()) add(EntryField.QUICK_NUTRIENTS)
    }
