package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.model.Entry
import com.bissbilanz.util.formatAsInt
import com.bissbilanz.util.resolvedCalories
import com.bissbilanz.util.resolvedName

/**
 * One meal of a day as a ledger: the meal name and its kcal total over a rule (with an
 * accent "+" that logs to this meal), then one 40dp row per entry with its servings suffix
 * ("1.2×") and calories. A meal with nothing logged is just its header.
 */
@Composable
fun MealLedger(
    mealType: String,
    entries: List<Entry>,
    onEntryClick: (Entry) -> Unit,
    onAddClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val name = mealTypeDisplayName(mealType)
    Column(modifier = modifier.fillMaxWidth()) {
        val total = entries.sumOf { it.resolvedCalories() }
        val add: @Composable () -> Unit = {
            SectionIconAction(
                Icons.Default.Add,
                stringResource(R.string.dashboard_add_to_meal, name),
                onAddClick,
                tint = Ledger.colors.accent,
            )
        }
        if (entries.isEmpty()) {
            SectionHeader(title = name) { add() }
        } else {
            SectionHeader(title = name, value = total.formatAsInt()) { add() }
        }
        entries.forEachIndexed { index, entry ->
            // Keyed so a delete or an insert moves each row's remembered state with
            // it instead of leaving it behind in a slot the next entry now occupies.
            key(entry.id) {
                LedgerRow(
                    label = entry.resolvedName(),
                    suffix = entry.servings.takeIf { it != 1.0 }?.let { "${formatServings(it)}×" },
                    value = entry.resolvedCalories().formatAsInt(),
                    onClick = { onEntryClick(entry) },
                    divider = index != entries.lastIndex,
                )
            }
        }
    }
}

/** Servings as a short number ("1.5", "0.25"), in the UI locale. */
private fun formatServings(servings: Double): String = formatLocalizedNumber(servings, 2)
