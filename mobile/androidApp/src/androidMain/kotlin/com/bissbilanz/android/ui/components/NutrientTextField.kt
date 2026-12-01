package com.bissbilanz.android.ui.components

import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

/**
 * A nutrient amount typed into a ledger line: the label (with its unit, "Protein (g)") left,
 * a compact mono field right, a hairline below. Macro colours stay on bars in Ledger, so
 * [color] is kept for call sites and not drawn.
 */
@Composable
fun NutrientTextField(
    label: String,
    value: String,
    @Suppress("UNUSED_PARAMETER") color: Color = MaterialTheme.colorScheme.primary,
    onValueChange: (String) -> Unit,
) {
    NumberFieldRow(label = label, value = value, onValueChange = onValueChange)
}
