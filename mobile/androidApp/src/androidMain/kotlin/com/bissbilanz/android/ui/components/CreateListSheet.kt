package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.UnfoldMore
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.CreateListState
import com.bissbilanz.android.ui.viewmodels.CreateListViewModel
import com.bissbilanz.mealplan.CookingRow
import com.bissbilanz.mealplan.ShoppingNeed
import kotlinx.datetime.LocalDate
import org.koin.androidx.compose.koinViewModel
import java.util.UUID

/** Makes the shopping list from the plan: the period, how much is cooked and what is still at home. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CreateListSheet(
    shownWeek: String?,
    onDismiss: () -> Unit,
    onCreated: () -> Unit,
) {
    val viewModel: CreateListViewModel = koinViewModel()
    val state by viewModel.state.collectAsStateWithLifecycle()
    var pickingFrom by rememberSaveable { mutableStateOf(false) }
    var pickingTo by rememberSaveable { mutableStateOf(false) }

    val sheet = rememberSaveable { UUID.randomUUID().toString() }
    LaunchedEffect(sheet) { viewModel.open(sheet, shownWeek) }

    if (pickingFrom || pickingTo) {
        LedgerDatePickerDialog(
            initialDate = LocalDate.parse(if (pickingFrom) state.from else state.to),
            onConfirm = { if (pickingFrom) viewModel.setFrom(it.toString()) else viewModel.setTo(it.toString()) },
            onDismiss = {
                pickingFrom = false
                pickingTo = false
            },
        )
    }

    LedgerBottomSheet(onDismissRequest = onDismiss) {
        LedgerSheetContent(
            title = stringResource(R.string.create_list_title),
            eyebrow = stringResource(R.string.create_list_eyebrow),
            onClose = onDismiss,
            modifier = Modifier.testTag("createListSheet"),
            bottomBar = {
                PrimaryButton(
                    onClick = { viewModel.create(onCreated) },
                    enabled = state.canCreate,
                    large = true,
                    modifier = Modifier.weight(1f),
                ) {
                    if (state.loading) {
                        InlineSpinner()
                    } else {
                        Text(
                            if (state.updates) {
                                stringResource(R.string.create_list_update)
                            } else {
                                pluralStringResource(R.plurals.create_list_items, state.count, state.count)
                            },
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            },
        ) {
            CreateListContent(state, viewModel, onFrom = { pickingFrom = true }, onTo = { pickingTo = true })
        }
    }
}

@Composable
private fun CreateListContent(
    state: CreateListState,
    viewModel: CreateListViewModel,
    onFrom: () -> Unit,
    onTo: () -> Unit,
) {
    SectionHeader(stringResource(R.string.create_list_period))
    PickerRow(stringResource(R.string.create_list_from), planDayLabel(state.from), onFrom, icon = Icons.Default.UnfoldMore)
    PickerRow(stringResource(R.string.create_list_to), planDayLabel(state.to), onTo, icon = Icons.Default.UnfoldMore)

    if (state.failed) Note(stringResource(R.string.create_list_failed))
    if (state.missing.isNotEmpty()) Note(stringResource(R.string.create_list_missing, state.missing.joinToString(", ")))
    if (state.loading) return
    if (state.nothingPlanned) {
        Note(stringResource(R.string.create_list_nothing))
        return
    }

    if (state.cooking.isNotEmpty()) {
        SectionHeader(stringResource(R.string.create_list_cooking), modifier = Modifier.padding(top = 22.dp)) {
            SectionStatus(stringResource(R.string.create_list_servings))
        }
        state.cooking.forEach { CookingLine(it, viewModel) }
    }
    if (state.staples.isNotEmpty()) {
        SectionHeader(stringResource(R.string.create_list_still_have), modifier = Modifier.padding(top = 22.dp)) {
            SectionStatus(stringResource(R.string.create_list_remembered))
        }
        state.staples.forEach { StapleLine(it, viewModel) }
    }
    Note(stringResource(R.string.create_list_note))
}

@Composable
private fun Note(text: String) {
    Text(text, style = Ledger.type.label, color = Ledger.colors.secondary, modifier = Modifier.padding(top = 16.dp))
}

@Composable
private fun CookingLine(
    row: CookingRow,
    viewModel: CreateListViewModel,
) {
    val eaters = row.eaten.map { "${planWeekday(it.date)} ${shortMealName(it.mealType)} ${planNumber(it.servings)}" }
    val rest = row.rest.takeIf { it > 0 }?.let { stringResource(R.string.meal_plan_left_over, planNumber(it)) }
    val eaten = row.eaten.sumOf { it.servings }
    StepperLine(
        label = row.name,
        value = planNumber(row.cooked),
        onDecrement = { viewModel.setCooked(row.mealId, row.cooked - 1) },
        onIncrement = { viewModel.setCooked(row.mealId, row.cooked + 1) },
        supporting = (eaters + listOfNotNull(rest)).joinToString(", "),
        decrementEnabled = row.cooked > eaten,
    )
}

@Composable
private fun StapleLine(
    need: ShoppingNeed,
    viewModel: CreateListViewModel,
) {
    Column {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = Dimens.TouchTarget)
                    .toggleable(need.pantry, role = Role.Checkbox) { viewModel.setPantry(need.key, it) }
                    .padding(vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            LedgerCheckbox(checked = need.pantry)
            Text(need.name, style = Ledger.type.bodyDense, color = Ledger.colors.ink, modifier = Modifier.weight(1f))
            Text(amountText(need.amount, need.unit, need.count), style = Ledger.type.rowValue, color = Ledger.colors.secondary)
        }
        HairlineRule()
    }
}
