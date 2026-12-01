package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Ledger

/**
 * Chip editor for a food's or recipe's labels — the general English nouns search matches
 * against ("banana", "bread"). Values are normalized by the caller on add so
 * what the user sees is exactly what the server will store.
 */
@Composable
fun FoodLabelsInput(
    labels: List<String>,
    input: String,
    onInputChange: (String) -> Unit,
    onAdd: () -> Unit,
    onRemove: (String) -> Unit,
    modifier: Modifier = Modifier,
    hint: String = stringResource(R.string.food_form_labels_hint),
) {
    Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        LedgerLabeledField(
            value = input,
            onValueChange = onInputChange,
            label = stringResource(R.string.food_form_labels),
            modifier = Modifier.fillMaxWidth(),
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { onAdd() }),
            trailingIcon = {
                IconButton(onClick = onAdd, enabled = input.isNotBlank()) {
                    Icon(
                        Icons.Default.Add,
                        contentDescription = stringResource(R.string.food_form_labels_add),
                        tint = if (input.isNotBlank()) Ledger.colors.accent else Ledger.colors.tertiary,
                    )
                }
            },
        )
        FormNote(hint)
        if (labels.isNotEmpty()) {
            LedgerChipFlow(modifier = Modifier.padding(top = 4.dp)) {
                labels.forEach { label ->
                    LedgerRemovableChip(
                        label = label,
                        removeDescription = stringResource(R.string.food_form_labels_remove, label),
                        onRemove = { onRemove(label) },
                    )
                }
            }
        }
    }
}
