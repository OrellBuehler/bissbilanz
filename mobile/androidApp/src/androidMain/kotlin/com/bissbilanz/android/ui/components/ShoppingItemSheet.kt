package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.mealplan.DEPARTMENTS
import com.bissbilanz.mealplan.PlanItem
import com.bissbilanz.mealplan.orderBrand
import com.bissbilanz.util.toLocalizedDoubleOrNull

private const val UNIT_PIECES = ""
private const val ORDER_CHOICE = "order"

/** Editing an item: its name, amount with unit (or a count) and department. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ShoppingItemSheet(
    item: PlanItem,
    departments: Map<String, String>,
    onDismiss: () -> Unit,
    onSave: (name: String, amount: Double?, unit: String?, count: Double?, category: String) -> Unit,
) {
    var name by rememberSaveable(item.id) { mutableStateOf(item.name) }
    var unit by rememberSaveable(item.id) { mutableStateOf(item.unit ?: UNIT_PIECES) }
    var amount by rememberSaveable(item.id) {
        mutableStateOf((item.amount ?: item.count)?.let { formatLocalizedNumber(it, 2) }.orEmpty())
    }
    var department by rememberSaveable(item.id) {
        mutableStateOf(if (orderBrand(item.category) != null) ORDER_CHOICE else item.category)
    }
    var shop by rememberSaveable(item.id) { mutableStateOf(orderBrand(item.category).orEmpty()) }
    val pieces = stringResource(R.string.shopping_unit_pieces)
    val order = stringResource(R.string.shopping_order_choice)
    val category = if (department == ORDER_CHOICE) "order:${shop.trim().lowercase()}" else department
    val canSave = name.isNotBlank() && (department != ORDER_CHOICE || shop.isNotBlank())

    LedgerBottomSheet(onDismissRequest = onDismiss) {
        LedgerSheetContent(
            title = stringResource(R.string.action_edit),
            onClose = onDismiss,
            contentSpacing = 12.dp,
            bottomBar = {
                PrimaryButton(
                    onClick = {
                        val number = amount.toLocalizedDoubleOrNull()?.takeIf { it > 0 }
                        // A pack count ("2 × 450 g") stays while the total and unit are untouched.
                        val untouched = unit == (item.unit ?: UNIT_PIECES) && number == (item.amount ?: item.count)
                        if (unit == UNIT_PIECES) {
                            onSave(name, null, null, number, category)
                        } else {
                            onSave(name, number, unit, item.count.takeIf { untouched }, category)
                        }
                    },
                    enabled = canSave,
                    large = true,
                    modifier = Modifier.weight(1f),
                ) {
                    Text(stringResource(R.string.action_save), maxLines = 1)
                }
            },
        ) {
            LedgerTextField(
                value = name,
                onValueChange = { name = it.take(NAME_INPUT_LIMIT) },
                label = stringResource(R.string.shopping_name),
                modifier = Modifier.fillMaxWidth(),
            )
            LedgerTextField(
                value = amount,
                onValueChange = { amount = it },
                label = stringResource(R.string.shopping_amount),
                numeric = true,
                modifier = Modifier.fillMaxWidth(),
            )
            ChoiceRow(
                label = stringResource(R.string.shopping_unit),
                selectedLabel = if (unit == UNIT_PIECES) pieces else unit,
                options = listOf(pieces to UNIT_PIECES, "g" to "g", "ml" to "ml"),
                selected = unit,
                onSelect = { unit = it },
            )
            ChoiceRow(
                label = stringResource(R.string.shopping_department),
                selectedLabel = if (department == ORDER_CHOICE) order else departments[department] ?: department,
                options = DEPARTMENTS.map { (departments[it] ?: it) to it } + (order to ORDER_CHOICE),
                selected = department,
                onSelect = { department = it },
            )
            if (department == ORDER_CHOICE) {
                LedgerTextField(
                    value = shop,
                    onValueChange = { shop = it },
                    label = stringResource(R.string.shopping_shop),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
    }
}
