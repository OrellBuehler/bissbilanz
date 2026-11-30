package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CalendarToday
import androidx.compose.material3.*
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.screens.MacroRow
import com.bissbilanz.android.ui.theme.CaloriesBlue
import com.bissbilanz.android.ui.theme.CarbsOrange
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.FatYellow
import com.bissbilanz.android.ui.theme.FiberGreen
import com.bissbilanz.android.ui.theme.ProteinRed
import com.bissbilanz.android.util.dayLabel
import com.bissbilanz.android.util.toEditableString
import com.bissbilanz.util.mealForCurrentTime
import com.bissbilanz.util.toLocalizedDoubleOrNull
import kotlinx.coroutines.launch
import kotlinx.datetime.LocalDate
import kotlinx.datetime.TimeZone
import kotlinx.datetime.toLocalDateTime
import kotlinx.datetime.todayIn
import kotlin.time.Clock
import kotlin.time.Instant

/**
 * A food's or recipe's per-serving macros, scaled by the picked servings for the sheet's
 * preview. Mirrors the multiplication [AddFoodSheet] already does for its own preview.
 */
data class MealPickerMacros(
    val calories: Double,
    val protein: Double,
    val carbs: Double,
    val fat: Double,
    val fiber: Double,
)

/** Everything [MealPickerSheet] collects, handed back to the caller on confirm. */
data class MealLogDetails(
    val mealType: String,
    val servings: Double,
    val date: String,
    val eatenAt: String?,
    val notes: String?,
)

internal fun servingsToGramsText(
    servings: Double,
    gramsPerServing: Double,
): String = (Math.round(servings * gramsPerServing * 10) / 10.0).toEditableString()

internal fun gramsToServingsText(
    grams: Double,
    gramsPerServing: Double,
): String = (Math.round(grams / gramsPerServing * 1000) / 1000.0).toEditableString()

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MealPickerSheet(
    onDismiss: () -> Unit,
    onConfirm: (MealLogDetails) -> Unit,
    title: String = stringResource(R.string.meal_picker_log_food),
    showMealPicker: Boolean = true,
    showDateTimeNotes: Boolean = true,
    date: String = Clock.System.todayIn(TimeZone.currentSystemDefault()).toString(),
    macros: MealPickerMacros? = null,
    imageUrl: String? = null,
    initialServings: Double = 1.0,
    initialMeal: String? = null,
    /** Grams per serving implied by a recipe's cooked weight, if any — offers "log by grams". */
    gramsPerServing: Double? = null,
) {
    val scope = rememberCoroutineScope()
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var selectedMeal by rememberSaveable { mutableStateOf(initialMeal ?: mealForCurrentTime()) }
    var servingsText by rememberSaveable { mutableStateOf(initialServings.toEditableString()) }
    var byWeight by rememberSaveable { mutableStateOf(false) }
    var gramsText by rememberSaveable {
        mutableStateOf(gramsPerServing?.let { servingsToGramsText(initialServings, it) } ?: "")
    }
    var selectedDate by rememberSaveable { mutableStateOf(date) }
    val nowLocal = remember { Clock.System.now().toLocalDateTime(TimeZone.currentSystemDefault()) }
    var eatenHour by rememberSaveable { mutableIntStateOf(nowLocal.hour) }
    var eatenMinute by rememberSaveable { mutableIntStateOf(nowLocal.minute) }
    var notes by rememberSaveable { mutableStateOf("") }
    var showDatePicker by rememberSaveable { mutableStateOf(false) }
    var confirmed by rememberSaveable { mutableStateOf(false) }
    val servings =
        if (byWeight && gramsPerServing != null && gramsPerServing > 0.0) {
            (gramsText.toLocalizedDoubleOrNull() ?: 0.0) / gramsPerServing
        } else {
            servingsText.toLocalizedDoubleOrNull() ?: 0.0
        }

    if (showDatePicker) {
        val initialMillis =
            runCatching { LocalDate.parse(selectedDate).toEpochDays().toLong() * 86_400_000L }
                .getOrDefault(0L)
        val dateState = rememberDatePickerState(initialSelectedDateMillis = initialMillis)
        DatePickerDialog(
            onDismissRequest = { showDatePicker = false },
            confirmButton = {
                TextButton(
                    onClick = {
                        dateState.selectedDateMillis?.let { millis ->
                            selectedDate =
                                Instant
                                    .fromEpochMilliseconds(millis)
                                    .toLocalDateTime(TimeZone.UTC)
                                    .date
                                    .toString()
                        }
                        showDatePicker = false
                    },
                ) { Text(stringResource(R.string.dialog_ok)) }
            },
            dismissButton = {
                TextButton(onClick = { showDatePicker = false }) { Text(stringResource(R.string.dialog_cancel)) }
            },
        ) { DatePicker(state = dateState) }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
    ) {
        Column(
            modifier =
                Modifier
                    .padding(horizontal = Dimens.SheetHorizontalPadding)
                    .padding(bottom = Dimens.SheetBottomPadding)
                    .imePadding()
                    .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                imageUrl?.let { url ->
                    FoodImage(
                        imageUrl = url,
                        contentDescription = null,
                        modifier =
                            Modifier
                                .size(Dimens.ThumbCard)
                                .clip(MaterialTheme.shapes.small),
                    )
                }
                Text(
                    title,
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.Bold,
                )
            }

            if (showMealPicker) {
                ChoiceDropdown(
                    label = stringResource(R.string.meal_picker_meal_label),
                    selectedLabel = mealTypeDisplayName(selectedMeal),
                    options = mealTypes.map { mealTypeDisplayName(it) to it },
                    onSelect = { selectedMeal = it },
                )
            }

            if (gramsPerServing != null && gramsPerServing > 0.0) {
                SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                    LedgerSegmentedButton(
                        selected = !byWeight,
                        onClick = {
                            if (byWeight) {
                                gramsText.toLocalizedDoubleOrNull()?.let { servingsText = gramsToServingsText(it, gramsPerServing) }
                            }
                            byWeight = false
                        },
                        index = 0,
                        count = 2,
                    ) {
                        Text(stringResource(R.string.meal_picker_mode_servings), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    LedgerSegmentedButton(
                        selected = byWeight,
                        onClick = {
                            if (!byWeight) {
                                servingsText.toLocalizedDoubleOrNull()?.let { gramsText = servingsToGramsText(it, gramsPerServing) }
                            }
                            byWeight = true
                        },
                        index = 1,
                        count = 2,
                    ) {
                        Text(stringResource(R.string.meal_picker_mode_grams), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }

            if (byWeight && gramsPerServing != null && gramsPerServing > 0.0) {
                OutlinedTextField(
                    value = gramsText,
                    onValueChange = { gramsText = it },
                    label = { Text(stringResource(R.string.meal_picker_grams_label)) },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true,
                )
            } else {
                OutlinedTextField(
                    value = servingsText,
                    onValueChange = { servingsText = it },
                    label = { Text(stringResource(R.string.meal_picker_servings_label)) },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.fillMaxWidth(),
                    singleLine = true,
                )
            }

            macros?.let {
                AppCard(modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(16.dp)) {
                        Text(
                            stringResource(R.string.food_form_macros),
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.SemiBold,
                        )
                        Spacer(modifier = Modifier.height(8.dp))
                        MacroRow(stringResource(R.string.macro_calories), it.calories * servings, "kcal", CaloriesBlue)
                        MacroRow(stringResource(R.string.macro_protein), it.protein * servings, "g", ProteinRed)
                        MacroRow(stringResource(R.string.macro_carbs), it.carbs * servings, "g", CarbsOrange)
                        MacroRow(stringResource(R.string.macro_fat), it.fat * servings, "g", FatYellow)
                        MacroRow(stringResource(R.string.macro_fiber), it.fiber * servings, "g", FiberGreen)
                    }
                }
            }

            if (showDateTimeNotes) {
                Text(stringResource(R.string.entry_edit_date_label), style = MaterialTheme.typography.labelLarge)
                SecondaryButton(
                    onClick = { showDatePicker = true },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Icon(
                        Icons.Default.CalendarToday,
                        contentDescription = null,
                        modifier = Modifier.size(ButtonDefaults.IconSize),
                    )
                    Spacer(modifier = Modifier.width(ButtonDefaults.IconSpacing))
                    Text(dayLabel(LocalDate.parse(selectedDate)))
                }

                EatenTimeRow(
                    hour = eatenHour,
                    minute = eatenMinute,
                    onChange = { hour, minute ->
                        eatenHour = hour
                        eatenMinute = minute
                    },
                    modifier = Modifier.fillMaxWidth(),
                )

                OutlinedTextField(
                    value = notes,
                    onValueChange = { notes = it },
                    label = { Text(stringResource(R.string.weight_notes_label)) },
                    modifier = Modifier.fillMaxWidth(),
                    minLines = 2,
                    maxLines = 4,
                )
            }

            SheetActionRow {
                SecondaryButton(
                    onClick = {
                        scope.launch { sheetState.hide() }.invokeOnCompletion { onDismiss() }
                    },
                    modifier = Modifier.weight(1f).fillMaxHeight(),
                ) {
                    Text(stringResource(R.string.dialog_cancel), maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                PrimaryButton(
                    onClick = {
                        if (!confirmed && servings > 0) {
                            // invokeOnCompletion also fires when the hide animation is
                            // cancelled by a second tap, so guard against logging twice.
                            confirmed = true
                            scope.launch { sheetState.hide() }.invokeOnCompletion {
                                onConfirm(
                                    MealLogDetails(
                                        mealType = selectedMeal,
                                        servings = servings,
                                        date = selectedDate,
                                        eatenAt = if (showDateTimeNotes) buildEatenAt(selectedDate, eatenHour, eatenMinute) else null,
                                        notes = if (showDateTimeNotes) notes.trim().ifBlank { null } else null,
                                    ),
                                )
                            }
                        }
                    },
                    modifier = Modifier.weight(1f).fillMaxHeight(),
                    enabled = !confirmed && servings > 0,
                ) {
                    Text(
                        stringResource(if (showMealPicker) R.string.meal_picker_log else R.string.meal_picker_confirm),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}
