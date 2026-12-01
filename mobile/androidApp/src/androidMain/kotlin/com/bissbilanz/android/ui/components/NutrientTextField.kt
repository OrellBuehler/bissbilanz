package com.bissbilanz.android.ui.components

import androidx.compose.runtime.Composable

/**
 * A nutrient amount typed into a ledger line: the label (with its unit, "Protein (g)") left,
 * a compact mono field right, a hairline below.
 */
@Composable
fun NutrientTextField(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
) {
    NumberFieldRow(label = label, value = value, onValueChange = onValueChange)
}
