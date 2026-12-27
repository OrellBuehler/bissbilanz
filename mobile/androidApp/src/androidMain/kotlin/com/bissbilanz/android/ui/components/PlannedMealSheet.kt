package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.UnfoldMore
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.PlannedMealEdit
import com.bissbilanz.android.ui.viewmodels.PlannedMealState
import com.bissbilanz.android.ui.viewmodels.PlanningViewModel
import com.bissbilanz.android.ui.viewmodels.shiftDay
import com.bissbilanz.android.ui.viewmodels.todayString
import com.bissbilanz.api.generated.model.PlannedMeal
import com.bissbilanz.util.formatAsInt
import com.bissbilanz.util.mealTypes
import kotlinx.datetime.LocalDate

private const val MAX_PEOPLE = 50

/** A planned meal: when, how much, for how many, and what to do with it. "Done" saves the changes. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PlannedMealSheet(
    mealId: String,
    viewModel: PlanningViewModel,
    onDismiss: () -> Unit,
    onPlan: (PlanTarget) -> Unit,
    onLog: (PlannedMeal) -> Unit,
    onOpenSource: (route: String) -> Unit,
    onRemove: (PlannedMeal) -> Unit,
) {
    var loaded by remember(mealId) { mutableStateOf<PlannedMealState?>(null) }
    LaunchedEffect(mealId) {
        val state = viewModel.load(mealId)
        if (state == null) onDismiss() else loaded = state
    }
    val state = loaded ?: return
    val meal = state.meal

    var date by rememberSaveable(mealId) { mutableStateOf(meal.date) }
    var mealType by rememberSaveable(mealId) { mutableStateOf(meal.mealType) }
    var servings by rememberSaveable(mealId) { mutableStateOf(meal.servings) }
    var people by rememberSaveable(mealId) { mutableStateOf(meal.people) }
    var cooked by rememberSaveable(mealId) { mutableStateOf(meal.cookedServings) }
    var showDate by rememberSaveable(mealId) { mutableStateOf(false) }

    val quick = meal.foodId == null && meal.recipeId == null
    val eaten = servings * people + state.eatenElsewhere
    val canCook = !quick && meal.leftoverOfId == null
    val cookedShown = maxOf(cooked ?: 0.0, eaten)
    val edit = PlannedMealEdit(date, mealType, servings, people, cooked.takeIf { canCook && (it ?: 0.0) > eaten })
    val before =
        PlannedMealEdit(
            meal.date,
            meal.mealType,
            meal.servings,
            meal.people,
            meal.cookedServings?.takeIf { canCook && it > meal.servings * meal.people + state.eatenElsewhere },
        )
    val rest = if (canCook) cookedShown - eaten else 0.0
    val edited = meal.copy(date = date, mealType = mealType, servings = servings, people = people, cookedServings = edit.cooked)
    val canLog = date <= todayString() && !meal.logged

    fun save(then: () -> Unit) = viewModel.save(mealId, before, edit, then)

    if (showDate) {
        LedgerDatePickerDialog(
            initialDate = LocalDate.parse(date),
            onConfirm = { date = it.toString() },
            onDismiss = { showDate = false },
        )
    }

    LedgerBottomSheet(onDismissRequest = onDismiss) {
        LedgerSheetContent(
            title = meal.name,
            titleMaxLines = 2,
            onClose = onDismiss,
            modifier = Modifier.testTag("plannedMealSheet"),
            bottomBar = {
                if (canLog) {
                    SecondaryButton(onClick = { save(onDismiss) }, large = true, modifier = Modifier.weight(1f)) {
                        Text(stringResource(R.string.planned_done), maxLines = 1)
                    }
                    PrimaryButton(onClick = { save { onLog(edited) } }, large = true, modifier = Modifier.weight(1f)) {
                        Text(stringResource(R.string.planned_log), maxLines = 1)
                    }
                } else {
                    PrimaryButton(onClick = { save(onDismiss) }, large = true, modifier = Modifier.weight(1f)) {
                        Text(stringResource(R.string.planned_done), maxLines = 1)
                    }
                }
            },
        ) {
            PickerRow(
                label = stringResource(R.string.planned_day),
                value = planDayLabel(date),
                onClick = { showDate = true },
                icon = Icons.Default.UnfoldMore,
            )
            ChoiceRow(
                label = stringResource(R.string.planned_meal),
                selectedLabel = mealTypeDisplayName(mealType),
                options = (mealTypes + mealType).distinct().map { mealTypeDisplayName(it) to it },
                onSelect = { mealType = it },
                selected = mealType,
            )
            StepperLine(
                label = stringResource(R.string.planned_servings),
                value = planNumber(servings),
                onDecrement = { servings = maxOf(0.5, servings - 0.5) },
                onIncrement = { servings += 0.5 },
                decrementEnabled = servings > 0.5,
            )
            StepperLine(
                label = stringResource(R.string.planned_people),
                value = people.toString(),
                onDecrement = { people = maxOf(1, people - 1) },
                onIncrement = { people = minOf(MAX_PEOPLE, people + 1) },
                decrementEnabled = people > 1,
                incrementEnabled = people < MAX_PEOPLE,
            )
            if (canCook) {
                StepperLine(
                    label = stringResource(R.string.planned_cooked),
                    value = planNumber(cookedShown),
                    onDecrement = { cooked = maxOf(eaten, cookedShown - 0.5) },
                    onIncrement = { cooked = cookedShown + 0.5 },
                    decrementEnabled = cookedShown > eaten,
                )
            }
            meal.calories?.let {
                LedgerRow(
                    label = stringResource(R.string.planned_calories),
                    value = (it * servings).formatAsInt(),
                    minHeight = Dimens.FieldHeight,
                )
            }
            LedgerRow(
                label = stringResource(R.string.planned_swap),
                minHeight = Dimens.FieldHeight,
                onClick = { save { onPlan(PlanTarget(date, mealType, swapMealId = mealId)) } },
            )
            if (rest > 0) {
                LedgerRow(
                    label = stringResource(R.string.planned_leftovers),
                    value = planNumber(rest),
                    minHeight = Dimens.FieldHeight,
                    onClick = { save { onPlan(PlanTarget(shiftDay(date, 1), mealType)) } },
                )
            }
            meal.recipeId?.let { id ->
                LedgerRow(
                    label = stringResource(R.string.planned_open_recipe),
                    minHeight = Dimens.FieldHeight,
                    onClick = { save { onOpenSource("recipe/$id") } },
                )
            }
            meal.foodId?.let { id ->
                LedgerRow(
                    label = stringResource(R.string.planned_open_food),
                    minHeight = Dimens.FieldHeight,
                    onClick = { save { onOpenSource("food/$id") } },
                )
            }
            LedgerRow(
                label = stringResource(R.string.planned_remove),
                minHeight = Dimens.FieldHeight,
                labelColor = Ledger.colors.destructive,
                divider = false,
                onClick = { onRemove(meal) },
            )
        }
    }
}

@Composable
internal fun StepperLine(
    label: String,
    value: String,
    onDecrement: () -> Unit,
    onIncrement: () -> Unit,
    modifier: Modifier = Modifier,
    supporting: String? = null,
    decrementEnabled: Boolean = true,
    incrementEnabled: Boolean = true,
) {
    Column(modifier = modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(label, style = Ledger.type.bodyDense, color = Ledger.colors.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
                supporting?.let { Text(it, style = Ledger.type.label, color = Ledger.colors.secondary) }
            }
            Stepper(
                value = value,
                onDecrement = onDecrement,
                onIncrement = onIncrement,
                decrementDescription = stringResource(R.string.log_food_less) + " " + label,
                incrementDescription = stringResource(R.string.log_food_more) + " " + label,
                decrementEnabled = decrementEnabled,
                incrementEnabled = incrementEnabled,
                valueMinWidth = 44.dp,
            )
        }
        HairlineRule()
    }
}
