package com.bissbilanz.android.ui.components

import android.Manifest
import android.os.Build
import android.util.Log
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MultiChoiceSegmentedButtonRow
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.app.NotificationManagerCompat
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.reminders.SupplementReminderNotifier
import com.bissbilanz.android.ui.openNotificationSettings
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.api.generated.model.FoodCreate
import com.bissbilanz.api.generated.model.ServingUnit
import com.bissbilanz.model.*
import com.bissbilanz.repository.SupplementRepository
import com.bissbilanz.util.SupplementField
import com.bissbilanz.util.SupplementSchedule
import com.bissbilanz.util.toLocalizedDoubleOrNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import org.koin.compose.koinInject
import com.bissbilanz.api.generated.model.SupplementCreate as GenSupplementCreate

private data class SupplementIngredientRow(
    val name: String = "",
    val dosage: String = "",
    val dosageUnit: String = "mg",
    // Original ingredientsText preserved when it's not a simple "<number> <unit>" label,
    // so edits round-trip without losing richer free-form text.
    val originalText: String? = null,
) : java.io.Serializable

// Parses "42 mg" / "1,5 mg" out of an existing ingredientsText so it round-trips.
// The number comes back as the text the user typed ("1000", not "1000.0"). Returns
// a non-null dosage when the text is ENTIRELY "<number> <unit>" — otherwise we
// preserve the original verbatim to avoid lossy rebuilds.
private fun parseDosage(text: String?): Triple<String?, String, String?> {
    if (text.isNullOrBlank()) return Triple(null, "mg", null)
    val match =
        Regex("""^\s*([\d.,]+)\s*(\S+)\s*$""").matchEntire(text)
            ?: return Triple(null, "mg", text)
    val number = match.groupValues[1]
    if (number.toLocalizedDoubleOrNull() == null) return Triple(null, "mg", text)
    return Triple(number, match.groupValues[2], null)
}

/**
 * Adds or edits a supplement as a Ledger form sheet: its name and whether it is active, the
 * schedule (frequency, weekdays, time of day, reminder times) and its ingredients with their
 * dosage, then Save in the bottom bar.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SupplementEditSheet(
    supplementId: String?,
    onDismiss: () -> Unit,
    onSaved: () -> Unit,
) {
    val supplementRepo: SupplementRepository = koinInject()
    val errorReporter: ErrorReporter = koinInject()
    val scope = rememberCoroutineScope()
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var loaded by rememberSaveable { mutableStateOf(supplementId == null) }
    var isLoading by remember { mutableStateOf(!loaded) }
    var isSaving by remember { mutableStateOf(false) }
    var errorMessage by rememberSaveable { mutableStateOf<String?>(null) }
    val isEditing = supplementId != null

    var name by rememberSaveable { mutableStateOf("") }
    var scheduleType by rememberSaveable { mutableStateOf(ScheduleType.daily) }
    // Server encoding: 0 = Sunday .. 6 = Saturday. Required (and non-empty) for the
    // weekly and specific-days schedules, ignored for the other two.
    var scheduleDays by rememberSaveable { mutableStateOf(setOf<Int>()) }
    // The anchor an every_other_day schedule counts from. Purely carried through: the
    // sheet never edits it, but dropping it made every edit — a rename included — reset
    // the anchor locally, and `SupplementSchedule` then treated the supplement as due
    // every day until the next server refresh put the real date back.
    var scheduleStartDate by rememberSaveable { mutableStateOf<String?>(null) }
    var timeOfDay by rememberSaveable { mutableStateOf("morning") }
    var reminderTimes by rememberSaveable { mutableStateOf(listOf<String>()) }
    var isActive by rememberSaveable { mutableStateOf(true) }

    // Always at least one ingredient — matches server's minItems: 1 rule.
    var ingredients by rememberSaveable {
        mutableStateOf(listOf(SupplementIngredientRow()))
    }

    val loadFailedMessage = stringResource(R.string.supplement_edit_load_failed)
    val saveFailedMessage = stringResource(R.string.supplement_edit_save_failed)

    LaunchedEffect(supplementId) {
        if (supplementId != null && !loaded) {
            try {
                val supplements = supplementRepo.supplements().first()
                val found = supplements.find { it.id == supplementId }
                if (found != null) {
                    name = found.name
                    scheduleType = found.scheduleType
                    scheduleDays = found.scheduleDays?.toSet().orEmpty()
                    scheduleStartDate = found.scheduleStartDate
                    timeOfDay = found.timeOfDay?.value ?: "morning"
                    reminderTimes = found.reminderTimes.orEmpty()
                    isActive = found.isActive
                    val rows =
                        found.ingredients.map { ing ->
                            val (dose, unit, original) = parseDosage(ing.food.ingredientsText)
                            SupplementIngredientRow(
                                name = ing.food.name,
                                dosage = dose.orEmpty(),
                                dosageUnit = unit,
                                originalText = original,
                            )
                        }
                    ingredients = rows.ifEmpty { listOf(SupplementIngredientRow()) }
                    loaded = true
                }
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                Log.e("SupplementEditSheet", "Failed to load supplement", e)
                errorReporter.captureException(e)
                errorMessage = loadFailedMessage
            }
            isLoading = false
        }
    }

    val timeOptions = listOf("morning", "noon", "evening", "anytime")
    val unitOptions = listOf("mg", "mcg", "g", "IU", "ml", "drops", "capsules", "tablets")
    val needsScheduleDays =
        scheduleType == ScheduleType.weekly || scheduleType == ScheduleType.specific_days
    val isValid =
        name.isNotBlank() &&
            (!needsScheduleDays || scheduleDays.isNotEmpty()) &&
            ingredients.isNotEmpty() &&
            ingredients.all { row ->
                row.name.isNotBlank() &&
                    ((row.dosage.toLocalizedDoubleOrNull() ?: 0.0) > 0.0 || !row.originalText.isNullOrBlank())
            }

    val save: () -> Unit = save@{
        if (!isValid) return@save
        isSaving = true
        scope.launch {
            try {
                val ingredientInputs =
                    ingredients.mapIndexed { idx, row ->
                        val dose = row.dosage.toLocalizedDoubleOrNull() ?: 0.0
                        // Prefer a rebuilt "<dosage> <unit>" label; fall back to
                        // the preserved originalText for free-form labels.
                        val label =
                            when {
                                dose > 0.0 -> "${row.dosage.trim()} ${row.dosageUnit}"
                                !row.originalText.isNullOrBlank() -> row.originalText
                                else -> ""
                            }
                        SupplementIngredientInput(
                            food =
                                FoodCreate(
                                    name = row.name.trim(),
                                    servingSize = 1.0,
                                    servingUnit = ServingUnit.g,
                                    calories = 0.0,
                                    protein = 0.0,
                                    carbs = 0.0,
                                    fat = 0.0,
                                    fiber = 0.0,
                                    ingredientsText = label,
                                ),
                            servings = 1.0,
                            sortOrder = idx,
                        )
                    }
                val create =
                    SupplementCreate(
                        name = name.trim(),
                        scheduleType =
                            GenSupplementCreate.ScheduleType.entries.first {
                                it.value == scheduleType.value
                            },
                        ingredients = ingredientInputs,
                        scheduleDays =
                            if (needsScheduleDays) scheduleDays.sorted() else null,
                        scheduleStartDate = scheduleStartDate,
                        timeOfDay =
                            GenSupplementCreate.TimeOfDay.entries.firstOrNull { tod ->
                                tod.value == timeOfDay
                            },
                        reminderTimes = reminderTimes.sorted(),
                        isActive = isActive,
                    )
                if (isEditing) {
                    val id = supplementId ?: return@launch
                    // Switching weekly/specific-days back to daily has
                    // to null `scheduleDays` server-side; an omitted
                    // field would leave the stale days behind.
                    supplementRepo.updateSupplement(
                        id,
                        create,
                        cleared =
                            if (needsScheduleDays) {
                                emptySet()
                            } else {
                                setOf(SupplementField.SCHEDULE_DAYS)
                            },
                    )
                } else {
                    supplementRepo.createSupplement(create)
                }
                sheetState.hide()
                onSaved()
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                Log.e("SupplementEditSheet", "Failed to save supplement", e)
                errorReporter.captureException(e)
                errorMessage = saveFailedMessage
            }
            isSaving = false
        }
    }

    LedgerFormSheet(
        onDismiss = onDismiss,
        title = stringResource(if (isEditing) R.string.supplement_edit_edit_title else R.string.supplement_edit_add_title),
        sheetState = sheetState,
        titleMaxLines = 2,
        footer =
            if (isLoading) {
                null
            } else {
                {
                    PrimaryButton(
                        text = stringResource(R.string.action_save),
                        onClick = save,
                        large = true,
                        enabled = !isSaving && isValid,
                        modifier = Modifier.weight(1f),
                    )
                }
            },
    ) {
        if (isLoading) {
            Box(
                modifier = Modifier.fillMaxWidth().heightIn(min = 240.dp),
                contentAlignment = Alignment.Center,
            ) {
                CircularProgressIndicator(color = Ledger.colors.ink, strokeWidth = 2.dp)
            }
            return@LedgerFormSheet
        }

        OutlinedTextField(
            value = name,
            onValueChange = { name = it },
            label = { Text(stringResource(R.string.food_form_name)) },
            modifier = Modifier.fillMaxWidth(),
            singleLine = true,
        )
        Spacer(Modifier.height(4.dp))
        ToggleRow(
            label = stringResource(R.string.supplement_edit_active),
            checked = isActive,
            onCheckedChange = { isActive = it },
        )
        HairlineRule()

        // Schedule
        Spacer(Modifier.height(Dimens.CardGap))
        SectionHeader(stringResource(R.string.supplement_edit_schedule))
        // A dropdown rather than a segmented row: four options with translated
        // labels don't fit side by side, and it matches the iOS frequency picker.
        val frequencyOptions =
            listOf(
                stringResource(R.string.supplement_edit_daily) to ScheduleType.daily,
                stringResource(R.string.supplement_edit_every_2_days) to ScheduleType.every_other_day,
                stringResource(R.string.supplement_edit_weekly) to ScheduleType.weekly,
                stringResource(R.string.supplement_edit_specific_days) to ScheduleType.specific_days,
            )
        ChoiceRow(
            label = stringResource(R.string.supplement_edit_frequency),
            selectedLabel = frequencyOptions.first { it.second == scheduleType }.first,
            options = frequencyOptions,
            selected = scheduleType,
            onSelect = { scheduleType = it },
        )

        if (needsScheduleDays) {
            Text(
                stringResource(R.string.supplement_edit_days),
                style = Ledger.type.bodyDense,
                color = Ledger.colors.ink,
                modifier = Modifier.padding(top = 12.dp, bottom = 8.dp),
            )
            val dayLabels = weekdayLabels()
            MultiChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                dayLabels.forEachIndexed { day, label ->
                    LedgerToggleSegment(
                        checked = day in scheduleDays,
                        onCheckedChange = { checked ->
                            scheduleDays = if (checked) scheduleDays + day else scheduleDays - day
                        },
                        index = day,
                        count = dayLabels.size,
                        modifier = Modifier.weight(1f),
                    ) {
                        Text(label, maxLines = 1, overflow = TextOverflow.Clip)
                    }
                }
            }
            if (scheduleDays.isEmpty()) {
                Text(
                    stringResource(R.string.supplement_edit_days_required),
                    style = Ledger.type.label,
                    color = Ledger.colors.destructive,
                    modifier = Modifier.padding(top = 6.dp),
                )
            }
            Spacer(Modifier.height(12.dp))
            HairlineRule()
        }

        ChoiceRow(
            label = stringResource(R.string.supplement_edit_time_of_day),
            selectedLabel = timeOfDayDisplayName(timeOfDay),
            options = timeOptions.map { timeOfDayDisplayName(it) to it },
            selected = timeOfDay,
            onSelect = { timeOfDay = it },
        )

        Spacer(Modifier.height(Dimens.CardGap))
        ReminderTimesSection(
            times = reminderTimes,
            timeOfDay = timeOfDay,
            onTimesChanged = { reminderTimes = it },
        )

        // Ingredients — every supplement must have at least one.
        Spacer(Modifier.height(Dimens.CardGap))
        SectionHeader(stringResource(R.string.recipe_edit_ingredients_count, ingredients.size)) {
            SectionIconAction(
                Icons.Default.Add,
                stringResource(R.string.action_add),
                { ingredients = ingredients + SupplementIngredientRow() },
                tint = Ledger.colors.accent,
            )
        }

        ingredients.forEachIndexed { index, ingredient ->
            Column(modifier = Modifier.fillMaxWidth().padding(top = 8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Eyebrow(
                        stringResource(R.string.supplement_edit_ingredient_number, index + 1),
                        modifier = Modifier.weight(1f),
                    )
                    HeaderIconAction(
                        Icons.Default.Close,
                        stringResource(R.string.recipe_edit_remove),
                        {
                            if (ingredients.size > 1) {
                                ingredients = ingredients.toMutableList().apply { removeAt(index) }
                            }
                        },
                        enabled = ingredients.size > 1,
                        tint = Ledger.colors.secondary,
                    )
                }
                OutlinedTextField(
                    value = ingredient.name,
                    onValueChange = { newName ->
                        ingredients =
                            ingredients.toMutableList().apply {
                                set(index, ingredient.copy(name = newName))
                            }
                    },
                    label = { Text(stringResource(R.string.supplement_edit_ingredient_name)) },
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true,
                )
                Row(
                    modifier =
                        Modifier
                            .fillMaxWidth()
                            .heightIn(min = 56.dp)
                            .padding(vertical = 6.dp)
                            .semantics(mergeDescendants = true) {},
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        stringResource(R.string.supplement_edit_dosage),
                        style = Ledger.type.bodyDense,
                        color = Ledger.colors.ink,
                        modifier = Modifier.weight(1f),
                    )
                    LedgerNumberInput(
                        value = ingredient.dosage,
                        onValueChange = { newDosage ->
                            ingredients =
                                ingredients.toMutableList().apply {
                                    set(index, ingredient.copy(dosage = newDosage))
                                }
                        },
                        modifier = Modifier.width(96.dp),
                    )
                    UnitMenuField(
                        selectedLabel = dosageUnitDisplayName(ingredient.dosageUnit),
                        options = unitOptions.map { dosageUnitDisplayName(it) to it },
                        contentDescription = stringResource(R.string.food_form_unit),
                        onSelect = { unit ->
                            ingredients =
                                ingredients.toMutableList().apply {
                                    set(index, ingredient.copy(dosageUnit = unit))
                                }
                        },
                    )
                }
                HairlineRule()
            }
        }

        errorMessage?.let {
            Text(it, style = Ledger.type.label, color = Ledger.colors.destructive, modifier = Modifier.padding(top = 12.dp))
        }

        if (isSaving) {
            Spacer(Modifier.height(12.dp))
            LedgerLinearProgress()
        }
    }
}

/** A dosage unit picked from a compact outlined menu field (44dp, 1.5dp ink, radius 10). */
@Composable
private fun UnitMenuField(
    selectedLabel: String,
    options: List<Pair<String, String>>,
    contentDescription: String,
    onSelect: (String) -> Unit,
) {
    var expanded by remember { mutableStateOf(false) }
    Box {
        Row(
            modifier =
                Modifier
                    .width(112.dp)
                    .heightIn(min = Dimens.ButtonHeight)
                    .border(Dimens.StrongRule, Ledger.colors.ink, RoundedCornerShape(Dimens.ControlRadius))
                    .clickable(role = Role.DropdownList, onClickLabel = contentDescription) { expanded = true }
                    .padding(start = 12.dp, end = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                selectedLabel,
                style = Ledger.type.bodyDense,
                color = Ledger.colors.ink,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Icon(Icons.Default.ExpandMore, contentDescription = null, tint = Ledger.colors.secondary, modifier = Modifier.size(18.dp))
        }
        LedgerDropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            options.forEach { (label, value) ->
                DropdownMenuItem(
                    text = { Text(label) },
                    onClick = {
                        expanded = false
                        onSelect(value)
                    },
                    colors = ledgerMenuItemColors(),
                )
            }
        }
    }
}

private const val MAX_REMINDER_TIMES = 6

/** The label is only a grouping header, but it's the best hint we have for what clock
 *  time the user actually means, so it seeds the first row. */
private fun defaultReminderTime(timeOfDay: String): String =
    when (timeOfDay) {
        "noon" -> "12:00"
        "evening" -> "20:00"
        else -> "08:00"
    }

/**
 * Editor for a supplement's optional reminder times. Adding the first one is the moment
 * of intent for POST_NOTIFICATIONS: asking at launch, before the user has expressed any
 * interest in notifications, is the surest way to a permanent deny.
 *
 * Reminder times save regardless of the permission — they are server-side data that the
 * other devices still act on; only this phone's delivery is gated.
 */
@Composable
private fun ReminderTimesSection(
    times: List<String>,
    timeOfDay: String,
    onTimesChanged: (List<String>) -> Unit,
) {
    val context = LocalContext.current
    var notificationsEnabled by remember {
        mutableStateOf(NotificationManagerCompat.from(context).areNotificationsEnabled())
    }
    val permissionLauncher =
        rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            notificationsEnabled = granted
        }
    var editingIndex by remember { mutableStateOf<Int?>(null) }

    val addTime = {
        // Prefer the label's time, then the other presets, so a second row doesn't
        // silently collide with the first.
        val candidates = listOf(defaultReminderTime(timeOfDay), "08:00", "12:00", "20:00")
        val next = candidates.firstOrNull { it !in times } ?: "08:00"
        if (times.isEmpty() &&
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            !SupplementReminderNotifier.hasPermission(context)
        ) {
            permissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        onTimesChanged((times + next).sorted())
    }

    editingIndex?.let { index ->
        val parsed = times.getOrNull(index)?.let { SupplementSchedule.parseReminderTime(it) }
        LedgerTimePickerDialog(
            initialHour = parsed?.hour ?: 8,
            initialMinute = parsed?.minute ?: 0,
            is24Hour = true,
            onDismiss = { editingIndex = null },
            onConfirm = { hour, minute ->
                editingIndex = null
                val picked = "%02d:%02d".format(hour, minute)
                // Distinct + sorted: the server stores them that way, and
                // duplicates would arm two alarms on the same slot key.
                onTimesChanged(
                    (times.filterIndexed { i, _ -> i != index } + picked)
                        .distinct()
                        .sorted(),
                )
            },
        )
    }

    SectionHeader(stringResource(R.string.supplement_reminders)) {
        if (times.size < MAX_REMINDER_TIMES) {
            SectionIconAction(
                Icons.Default.Add,
                stringResource(R.string.supplement_add_reminder),
                addTime,
                tint = Ledger.colors.accent,
            )
        }
    }

    if (times.isEmpty()) {
        LedgerRow(label = stringResource(R.string.supplement_reminders_none), labelColor = Ledger.colors.secondary)
    } else {
        times.forEachIndexed { index, time ->
            LedgerRow(
                label = time,
                labelStyle = Ledger.type.rowValueLarge,
                onClick = { editingIndex = index },
                minHeight = Dimens.FieldHeight,
                trailing = {
                    HeaderIconAction(
                        Icons.Default.Close,
                        stringResource(R.string.supplement_remove_reminder),
                        { onTimesChanged(times.filterIndexed { i, _ -> i != index }) },
                        tint = Ledger.colors.secondary,
                    )
                },
            )
        }

        if (!notificationsEnabled) {
            // A twice-denied permission can never be re-requested from a launcher, so the
            // only remaining route is the system settings page.
            Text(
                stringResource(R.string.settings_reminders_permission_missing),
                style = Ledger.type.label,
                color = Ledger.colors.destructive,
                modifier = Modifier.padding(top = 10.dp),
            )
            TertiaryButton(
                stringResource(R.string.settings_reminders_permission_grant),
                { openNotificationSettings(context) },
                color = Ledger.colors.accent,
            )
        }

        ExactAlarmPrompt()
    }
}
