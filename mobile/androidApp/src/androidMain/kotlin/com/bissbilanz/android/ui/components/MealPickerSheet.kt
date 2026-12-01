package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.dayLabel
import com.bissbilanz.android.util.toEditableString
import com.bissbilanz.util.formatAsInt
import com.bissbilanz.util.mealForCurrentTime
import com.bissbilanz.util.toLocalizedDoubleOrNull
import kotlinx.coroutines.launch
import kotlinx.datetime.LocalDate
import kotlinx.datetime.TimeZone
import kotlinx.datetime.toLocalDateTime
import kotlinx.datetime.todayIn
import kotlin.time.Clock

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

private const val SERVING_STEP = 0.5

/**
 * Logs a food or recipe with details: the calorie figure and macros for the amount, the meal,
 * day, time and a note as a ledger, and the amount stepper beside the log button in the
 * bottom bar. [subject] (the food's name) heads the sheet when given, under [title] as the
 * eyebrow. [gramsPerServing] (a recipe's cooked weight per serving) offers logging by grams.
 */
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
    /** What is being logged (a food's or recipe's name), shown as the sheet's title. */
    subject: String? = null,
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
    val weighable = gramsPerServing != null && gramsPerServing > 0.0
    val servings =
        if (byWeight && weighable) {
            (gramsText.toLocalizedDoubleOrNull() ?: 0.0) / gramsPerServing!!
        } else {
            servingsText.toLocalizedDoubleOrNull() ?: 0.0
        }

    if (showDatePicker) {
        FoodsDatePickerDialog(
            initialDate = selectedDate,
            onPicked = { selectedDate = it },
            onDismiss = { showDatePicker = false },
        )
    }

    fun dismiss() {
        scope.launch { sheetState.hide() }.invokeOnCompletion { onDismiss() }
    }

    fun confirm() {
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
    }

    LedgerBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState) {
        LedgerSheetLayout(
            header = {
                ScreenHeader(
                    title = subject ?: title,
                    eyebrow = if (subject != null) title else null,
                    leading =
                        imageUrl?.let { url ->
                            {
                                FoodImage(
                                    imageUrl = url,
                                    contentDescription = null,
                                    modifier = Modifier.size(Dimens.TouchTarget).clip(RoundedCornerShape(Dimens.ControlRadius)),
                                )
                                Spacer(Modifier.width(12.dp))
                            }
                        },
                ) {
                    HeaderTextAction(stringResource(R.string.action_close), { dismiss() }, dismiss = true)
                }
            },
            contentSpacing = 0.dp,
            bottomBar = {
                BottomActionBar {
                    if (byWeight && weighable) {
                        val gramsStep = gramsPerServing!! * SERVING_STEP
                        val grams = gramsText.toLocalizedDoubleOrNull() ?: 0.0
                        Stepper(
                            value = gramsText,
                            onValueChange = { gramsText = it },
                            suffix = " g",
                            onDecrement = {
                                gramsText =
                                    servingsToGramsText((grams - gramsStep).coerceAtLeast(gramsStep) / gramsPerServing, gramsPerServing)
                            },
                            onIncrement = { gramsText = servingsToGramsText((grams + gramsStep) / gramsPerServing, gramsPerServing) },
                            decrementEnabled = grams > gramsStep,
                            decrementDescription = stringResource(R.string.log_food_less),
                            incrementDescription = stringResource(R.string.log_food_more),
                            height = Dimens.BarButtonHeight,
                            valueMinWidth = 76.dp,
                        )
                    } else {
                        val current = servingsText.toLocalizedDoubleOrNull() ?: 0.0
                        Stepper(
                            value = servingsText,
                            onValueChange = { servingsText = it },
                            suffix = " ×",
                            onDecrement = { servingsText = (current - SERVING_STEP).coerceAtLeast(SERVING_STEP).toEditableString() },
                            onIncrement = { servingsText = (current + SERVING_STEP).toEditableString() },
                            decrementEnabled = current > SERVING_STEP,
                            decrementDescription = stringResource(R.string.log_food_less),
                            incrementDescription = stringResource(R.string.log_food_more),
                            height = Dimens.BarButtonHeight,
                        )
                    }
                    PrimaryButton(
                        text = stringResource(if (showMealPicker) R.string.meal_picker_log else R.string.meal_picker_confirm),
                        onClick = { confirm() },
                        enabled = !confirmed && servings > 0,
                        large = true,
                        modifier = Modifier.weight(1f),
                    )
                }
            },
        ) {
            macros?.let {
                HeroFigure(
                    value = (it.calories * servings).formatAsInt(),
                    unit = stringResource(R.string.unit_kcal),
                    style = Ledger.type.figure,
                )
                Spacer(Modifier.height(14.dp))
                CalorieSplitBar(it.protein, it.carbs, it.fat)
                Spacer(Modifier.height(10.dp))
                GramsMacroColumns(
                    protein = it.protein * servings,
                    carbs = it.carbs * servings,
                    fat = it.fat * servings,
                    fiber = it.fiber * servings,
                )
                Spacer(Modifier.height(Dimens.CardGap))
            }

            if (weighable) {
                AmountModeToggle(
                    byWeight = byWeight,
                    onServings = {
                        if (byWeight) {
                            gramsText.toLocalizedDoubleOrNull()?.let { servingsText = gramsToServingsText(it, gramsPerServing!!) }
                        }
                        byWeight = false
                    },
                    onGrams = {
                        if (!byWeight) {
                            servingsText.toLocalizedDoubleOrNull()?.let { gramsText = servingsToGramsText(it, gramsPerServing!!) }
                        }
                        byWeight = true
                    },
                )
                Spacer(Modifier.height(Dimens.CardGap))
            }

            if (showMealPicker || showDateTimeNotes) {
                SectionHeader(stringResource(R.string.ledger_foods_details))
                if (showMealPicker) {
                    MealRow(selected = selectedMeal, onSelect = { selectedMeal = it })
                }
                if (showDateTimeNotes) {
                    LedgerRow(
                        label = stringResource(R.string.entry_edit_date_label),
                        value = dayLabel(LocalDate.parse(selectedDate)),
                        valueStyle = Ledger.type.rowValueLarge,
                        valueColor = Ledger.colors.ink,
                        onClick = { showDatePicker = true },
                        minHeight = 48.dp,
                    )
                    EatenTimeRow(
                        hour = eatenHour,
                        minute = eatenMinute,
                        onChange = { hour, minute ->
                            eatenHour = hour
                            eatenMinute = minute
                        },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Spacer(Modifier.height(Dimens.CardGap))
                    LedgerLabeledField(
                        value = notes,
                        onValueChange = { notes = it },
                        label = stringResource(R.string.weight_notes_label),
                        singleLine = false,
                        minLines = 2,
                        maxLines = 4,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        }
    }
}

/** Log by servings or by grams: a two-part segmented control with word labels. */
@Composable
private fun AmountModeToggle(
    byWeight: Boolean,
    onServings: () -> Unit,
    onGrams: () -> Unit,
) {
    SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
        LedgerSegmentedButton(selected = !byWeight, onClick = onServings, index = 0, count = 2, modifier = Modifier.weight(1f)) {
            SegmentWord(stringResource(R.string.meal_picker_mode_servings), selected = !byWeight)
        }
        LedgerSegmentedButton(selected = byWeight, onClick = onGrams, index = 1, count = 2, modifier = Modifier.weight(1f)) {
            SegmentWord(stringResource(R.string.meal_picker_mode_grams), selected = byWeight)
        }
    }
}

/** A word label in a [LedgerSegmentedButton] (whose default is the mono range figure). */
@Composable
fun SegmentWord(
    text: String,
    selected: Boolean,
) {
    Text(
        text,
        style = if (selected) Ledger.type.labelStrong else Ledger.type.labelMedium,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
    )
}

/** The meal as a ledger row; tapping it opens the list of meals. */
@Composable
private fun MealRow(
    selected: String,
    onSelect: (String) -> Unit,
) {
    var expanded by remember { mutableStateOf(false) }
    Box {
        LedgerRow(
            label = stringResource(R.string.meal_picker_meal_label),
            value = mealTypeDisplayName(selected),
            valueStyle = Ledger.type.bodyDense,
            valueColor = Ledger.colors.ink,
            onClick = { expanded = true },
            minHeight = 48.dp,
            trailing = {
                Icon(
                    Icons.Default.KeyboardArrowDown,
                    contentDescription = null,
                    tint = Ledger.colors.tertiary,
                    modifier = Modifier.size(18.dp),
                )
            },
        )
        LedgerDropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            mealTypes.forEach { meal ->
                DropdownMenuItem(
                    text = { Text(mealTypeDisplayName(meal)) },
                    trailingIcon = if (meal == selected) ({ Icon(Icons.Default.Check, null) }) else null,
                    onClick = {
                        expanded = false
                        onSelect(meal)
                    },
                    colors = ledgerMenuItemColors(),
                )
            }
        }
    }
}
