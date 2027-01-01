package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Cancel
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.ChoiceRow
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.LedgerBar
import com.bissbilanz.android.ui.components.MonoValue
import com.bissbilanz.android.ui.components.NumberFieldRow
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.SettingSliderRow
import com.bissbilanz.android.ui.components.SettingToggleRow
import com.bissbilanz.android.ui.components.SettingsSection
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.model.Goals
import com.bissbilanz.model.Preferences
import kotlin.math.roundToInt
import com.bissbilanz.api.generated.model.PreferencesUpdate as GenPreferencesUpdate

private fun calcGrams(
    pct: Int,
    cals: Int,
    calsPerGram: Int,
): Int = ((pct / 100.0) * cals / calsPerGram).roundToInt()

private fun calcPct(
    grams: Double,
    cals: Double,
    calsPerGram: Int,
): Int = if (cals <= 0) 0 else ((grams * calsPerGram) / cals * 100).roundToInt()

/**
 * The calorie goal and the macro split as ledger rows: the calories typed in mono, protein,
 * carbs and fiber on sliders whose thin track carries the macro colour, fat derived from the
 * rest, then the split's total and Save.
 */
@Composable
internal fun DailyGoalRows(
    goals: Goals?,
    onSave: (Goals) -> Unit,
) {
    var editCalories by rememberSaveable(goals) {
        mutableStateOf(goals?.calorieGoal?.toInt()?.toString() ?: "")
    }
    var editProteinPct by rememberSaveable(goals) {
        mutableIntStateOf(goals?.let { g -> calcPct(g.proteinGoal, g.calorieGoal, 4).coerceIn(5, 80) } ?: 30)
    }
    var editCarbsPct by rememberSaveable(goals) {
        mutableIntStateOf(goals?.let { g -> calcPct(g.carbGoal, g.calorieGoal, 4).coerceIn(5, 80) } ?: 40)
    }
    var editFiberG by rememberSaveable(goals) {
        mutableIntStateOf(goals?.fiberGoal?.toInt() ?: 30)
    }

    // "1.800" / "1'800": thousands separators people type out of habit.
    val parsedCals =
        editCalories
            .trim()
            .filterNot { it == '.' || it == '\'' }
            .toIntOrNull()
            ?.takeIf { it > 0 }
    val caloriesInvalid = parsedCals == null && editCalories.isNotBlank()
    val cals = parsedCals ?: 0
    val fatPct = (100 - editProteinPct - editCarbsPct).coerceAtLeast(0)
    val totalPct = editProteinPct + editCarbsPct + fatPct
    val isValid = totalPct == 100

    val proteinG = calcGrams(editProteinPct, cals, 4)
    val carbsG = calcGrams(editCarbsPct, cals, 4)
    val fatG = calcGrams(fatPct, cals, 9)
    val maxFiberG = carbsG.coerceAtLeast(1)

    NumberFieldRow(
        label = stringResource(R.string.macro_calories),
        value = editCalories,
        onValueChange = { editCalories = it },
        suffix = stringResource(R.string.unit_kcal),
        isError = caloriesInvalid,
        note = if (caloriesInvalid) stringResource(R.string.settings_calorie_goal_invalid) else null,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
    )
    SettingSliderRow(
        label = stringResource(R.string.macro_protein),
        value = "$proteinG g",
        valueSuffix = "$editProteinPct%",
        sliderValue = editProteinPct.toFloat(),
        onValueChange = { editProteinPct = it.roundToInt() },
        valueRange = 5f..80f,
        steps = 74,
        color = Ledger.colors.protein,
    )
    SettingSliderRow(
        label = stringResource(R.string.macro_carbs),
        value = "$carbsG g",
        valueSuffix = "$editCarbsPct%",
        sliderValue = editCarbsPct.toFloat(),
        onValueChange = { editCarbsPct = it.roundToInt() },
        valueRange = 5f..80f,
        steps = 74,
        color = Ledger.colors.carbs,
    )
    DerivedGoalRow(
        label = stringResource(R.string.settings_fat_auto),
        value = "$fatG g",
        valueSuffix = "$fatPct%",
        share = fatPct / 100f,
        color = Ledger.colors.fat,
    )
    SettingSliderRow(
        label = stringResource(R.string.macro_fiber),
        value = "$editFiberG g",
        sliderValue = editFiberG.toFloat(),
        onValueChange = { editFiberG = it.roundToInt() },
        valueRange = 0f..maxFiberG.toFloat(),
        steps = (maxFiberG - 1).coerceAtLeast(0),
        color = Ledger.colors.fiber,
    )

    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        val statusColor = if (isValid) Ledger.colors.positive else Ledger.colors.destructive
        Row(
            modifier = Modifier.weight(1f),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Icon(
                imageVector = if (isValid) Icons.Default.CheckCircle else Icons.Default.Cancel,
                contentDescription = null,
                tint = statusColor,
                modifier = Modifier.size(16.dp),
            )
            Text(stringResource(R.string.settings_total_pct, totalPct), style = Ledger.type.rowValue, color = statusColor)
        }
        PrimaryButton(
            text = stringResource(R.string.action_save),
            onClick = {
                onSave(
                    Goals(
                        calorieGoal = cals.toDouble(),
                        proteinGoal = proteinG.toDouble(),
                        carbGoal = carbsG.toDouble(),
                        fatGoal = fatG.toDouble(),
                        fiberGoal = editFiberG.toDouble(),
                        // Preserved: this form only edits calories/macros, but Goals is
                        // saved as a whole object — omitting these would silently wipe
                        // the sodium/sugar/weight-target goals set elsewhere.
                        sodiumGoal = goals?.sodiumGoal,
                        sugarGoal = goals?.sugarGoal,
                        targetWeightKg = goals?.targetWeightKg,
                        targetDate = goals?.targetDate,
                    ),
                )
            },
            enabled = isValid && parsedCals != null,
        )
    }
    HairlineRule()
}

/** A goal that follows from the others: label, mono value, its share as a thin static bar. */
@Composable
private fun DerivedGoalRow(
    label: String,
    value: String,
    valueSuffix: String,
    share: Float,
    color: Color,
) {
    Column(modifier = Modifier.fillMaxWidth().padding(top = 12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(label, style = Ledger.type.bodyDense, color = Ledger.colors.ink, modifier = Modifier.weight(1f))
            MonoValue(value, suffix = valueSuffix)
        }
        // Aligned with the sliders' tracks, which sit in a 48dp touch row.
        Box(modifier = Modifier.fillMaxWidth().height(Dimens.FieldHeight), contentAlignment = Alignment.Center) {
            LedgerBar(progress = share, color = color)
        }
        HairlineRule()
    }
}

/**
 * Biological sex sits with the goals because that is what it feeds: the nutrient-gap
 * analytics pick sex-specific reference intakes.
 */
@Composable
internal fun BiologicalSexRow(
    prefs: Preferences?,
    onSelect: (GenPreferencesUpdate.BiologicalSex?) -> Unit,
    divider: Boolean = true,
) {
    val sexOptions =
        listOf(
            stringResource(R.string.settings_biological_sex_unset) to null,
            stringResource(R.string.settings_biological_sex_male) to GenPreferencesUpdate.BiologicalSex.male,
            stringResource(R.string.settings_biological_sex_female) to GenPreferencesUpdate.BiologicalSex.female,
        )
    ChoiceRow(
        label = stringResource(R.string.settings_biological_sex),
        supportingText = stringResource(R.string.settings_biological_sex_desc),
        selectedLabel = (sexOptions.firstOrNull { it.second?.value == prefs?.biologicalSex?.value } ?: sexOptions.first()).first,
        options = sexOptions,
        onSelect = onSelect,
        divider = divider,
    )
}

/**
 * Activity goal adjustment: raises the day's calorie/macro goals by a share of
 * activityCalories, whether logged manually or imported from Health Connect.
 */
@Composable
internal fun ActivityGoalAdjustmentSection(
    prefs: Preferences?,
    onAdjustmentChange: (Boolean) -> Unit,
    onCreditPercentChange: (Int) -> Unit,
) {
    SettingsSection(stringResource(R.string.settings_activity_goal_adjustment_title)) {
        SettingToggleRow(
            label = stringResource(R.string.settings_activity_goal_adjustment),
            supportingText = stringResource(R.string.settings_activity_goal_adjustment_desc),
            checked = prefs?.activityGoalAdjustment ?: false,
            onCheckedChange = { onAdjustmentChange(it) },
            divider = prefs?.activityGoalAdjustment == true,
        )
        if (prefs?.activityGoalAdjustment == true) {
            var creditDraft by
                remember(prefs.activityCreditPercent) {
                    mutableIntStateOf(prefs.activityCreditPercent ?: 100)
                }
            SettingSliderRow(
                label = stringResource(R.string.settings_activity_credit_label),
                value = "$creditDraft%",
                sliderValue = creditDraft.toFloat(),
                onValueChange = { creditDraft = it.roundToInt() },
                onValueChangeFinished = { onCreditPercentChange(creditDraft) },
                valueRange = 0f..100f,
                steps = 19,
                caption = stringResource(R.string.settings_activity_credit_example, (400 * creditDraft / 100.0).roundToInt()),
                divider = false,
            )
        }
    }
}

/** Water goal: the daily target shown as a progress bar on the day log. */
@Composable
internal fun WaterGoalRow(
    waterGoalMl: Int?,
    onUpdate: (Int) -> Unit,
) {
    var waterGoalDraft by
        rememberSaveable(waterGoalMl) {
            mutableStateOf(waterGoalMl?.toString() ?: "")
        }
    // onFocusChanged also fires once, unfocused, when the field is first laid out;
    // only a real focused -> unfocused transition commits the draft.
    var wasFocused by remember { mutableStateOf(false) }
    NumberFieldRow(
        label = stringResource(R.string.settings_water_goal),
        description = stringResource(R.string.settings_water_goal_desc),
        value = waterGoalDraft,
        onValueChange = { waterGoalDraft = it },
        suffix = "ml",
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
        fieldModifier =
            Modifier.onFocusChanged { focus ->
                if (focus.isFocused) {
                    wasFocused = true
                } else if (wasFocused) {
                    wasFocused = false
                    val parsed = waterGoalDraft.trim().toIntOrNull()?.coerceIn(250, 10000)
                    waterGoalDraft = (parsed ?: waterGoalMl)?.toString() ?: ""
                    if (parsed != null && parsed != waterGoalMl) onUpdate(parsed)
                }
            },
    )
}
