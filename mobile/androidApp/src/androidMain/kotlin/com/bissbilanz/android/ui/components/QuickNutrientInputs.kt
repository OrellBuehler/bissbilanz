package com.bissbilanz.android.ui.components

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.screens.ALL_NUTRIENT_KEYS
import com.bissbilanz.android.ui.screens.nutrientCategories
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger

/**
 * The extra nutrients of a quick entry: a "More nutrients" line that folds out the added
 * nutrients as ledger lines (each removable) and an accent "Add nutrient" that offers the
 * visible nutrients not yet on the list, grouped by category.
 */
@Composable
fun QuickNutrientInputs(
    nutrients: Map<String, String>,
    onNutrientsChange: (Map<String, String>) -> Unit,
    visibleNutrientKeys: Set<String>?,
    modifier: Modifier = Modifier,
) {
    var expanded by remember { mutableStateOf(nutrients.isNotEmpty()) }
    var showNutrientPicker by remember { mutableStateOf(false) }
    val catalog = nutrientCategories()
    val labels = remember(catalog) { catalog.flatMap { (_, entries) -> entries }.toMap() }
    val allowedKeys = visibleNutrientKeys?.takeIf { it.isNotEmpty() } ?: ALL_NUTRIENT_KEYS.toSet()
    val expandedState = stringResource(if (expanded) R.string.ledger_expanded else R.string.ledger_collapsed)

    Column(modifier = modifier.fillMaxWidth()) {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = Dimens.TouchTarget)
                    .clickable(role = Role.Button) { expanded = !expanded }
                    .semantics { stateDescription = expandedState },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(
                stringResource(R.string.quick_add_more_nutrients),
                style = Ledger.type.labelMedium,
                color = Ledger.colors.ink,
                modifier = Modifier.weight(1f),
            )
            if (nutrients.isNotEmpty()) {
                Text(nutrients.size.toString(), style = Ledger.type.meta, color = Ledger.colors.secondary)
            }
            Icon(
                Icons.Default.ExpandMore,
                contentDescription = null,
                tint = Ledger.colors.secondary,
                modifier = Modifier.size(18.dp).rotate(if (expanded) 180f else 0f),
            )
        }
        AnimatedVisibility(visible = expanded) {
            Column {
                nutrients.keys.sorted().forEach { key ->
                    Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Box(modifier = Modifier.weight(1f)) {
                            NutrientTextField(labels[key] ?: key, nutrients[key] ?: "") { value ->
                                onNutrientsChange(nutrients + (key to value))
                            }
                        }
                        HeaderIconAction(
                            Icons.Default.Close,
                            stringResource(R.string.food_form_remove_nutrient),
                            { onNutrientsChange(nutrients - key) },
                            tint = Ledger.colors.secondary,
                        )
                    }
                }
                Box {
                    Row(
                        modifier =
                            Modifier
                                .heightIn(min = Dimens.TouchTarget)
                                .clickable(role = Role.Button) { showNutrientPicker = true }
                                .padding(end = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Icon(Icons.Default.Add, contentDescription = null, tint = Ledger.colors.accent, modifier = Modifier.size(18.dp))
                        Text(stringResource(R.string.food_form_add_nutrient), style = Ledger.type.labelMedium, color = Ledger.colors.accent)
                    }
                    LedgerDropdownMenu(
                        expanded = showNutrientPicker,
                        onDismissRequest = { showNutrientPicker = false },
                    ) {
                        catalog.forEach { (category, entries) ->
                            val available =
                                entries.filter { (key, _) -> key in allowedKeys && key !in nutrients }
                            if (available.isEmpty()) return@forEach
                            DropdownMenuItem(
                                text = { Eyebrow(category) },
                                onClick = {},
                                enabled = false,
                                colors = ledgerMenuItemColors(),
                            )
                            available.forEach { (key, label) ->
                                DropdownMenuItem(
                                    text = { Text(label) },
                                    onClick = {
                                        onNutrientsChange(nutrients + (key to ""))
                                        showNutrientPicker = false
                                    },
                                    colors = ledgerMenuItemColors(),
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
