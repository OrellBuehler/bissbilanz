package com.bissbilanz.android.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenu
import androidx.compose.material3.ExposedDropdownMenuAnchorType
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.rememberHaptic

/**
 * A settings row whose whole width toggles a [Switch].
 *
 * Replaces the hand-rolled `Row { Text; Switch }` rows, which only responded to a tap
 * on the switch itself, were roughly 36dp tall (under the 48dp minimum target), and
 * read out to TalkBack as an unrelated label and control rather than one switch.
 */
@Composable
fun ToggleRow(
    label: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
    supportingText: String? = null,
    enabled: Boolean = true,
) {
    val haptic = rememberHaptic()
    Row(
        modifier =
            modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
                .toggleable(
                    value = checked,
                    enabled = enabled,
                    role = Role.Switch,
                    onValueChange = {
                        haptic(HapticFeedbackType.LongPress)
                        onCheckedChange(it)
                    },
                ).padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        RowLabel(label, supportingText, enabled, Modifier.weight(1f))
        Switch(checked = checked, onCheckedChange = null, enabled = enabled)
    }
}

/** Label and optional supporting line of a [ToggleRow] or [CheckboxRow]. */
@Composable
private fun RowLabel(
    label: String,
    supportingText: String?,
    enabled: Boolean,
    modifier: Modifier = Modifier,
) {
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(
            label,
            style = Ledger.type.bodyDense,
            color = if (enabled) Ledger.colors.ink else Ledger.colors.tertiary,
        )
        supportingText?.let {
            Text(it, style = Ledger.type.label, color = Ledger.colors.secondary)
        }
    }
}

/** [ToggleRow]'s checkbox sibling, for the multi-select settings lists. */
@Composable
fun CheckboxRow(
    label: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val haptic = rememberHaptic()
    Row(
        modifier =
            modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
                .toggleable(
                    value = checked,
                    enabled = enabled,
                    role = Role.Checkbox,
                    onValueChange = {
                        haptic(HapticFeedbackType.LongPress)
                        onCheckedChange(it)
                    },
                ),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Checkbox(checked = checked, onCheckedChange = null, enabled = enabled)
        RowLabel(label, null, enabled, Modifier.weight(1f))
    }
}

/**
 * Read-only exposed dropdown for picking one of a few options.
 *
 * Choices with long or translatable labels go here rather than into a segmented button
 * row: German labels wrap inside segments, a dropdown always shows one clean line.
 * [enabledOf] greys out an option that is listed but not currently pickable.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun <T> ChoiceDropdown(
    selectedLabel: String,
    options: List<Pair<String, T>>,
    onSelect: (T) -> Unit,
    modifier: Modifier = Modifier,
    label: String? = null,
    enabledOf: (T) -> Boolean = { true },
) {
    var expanded by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(
        expanded = expanded,
        onExpandedChange = { expanded = it },
        modifier = modifier.fillMaxWidth(),
    ) {
        OutlinedTextField(
            value = selectedLabel,
            onValueChange = {},
            readOnly = true,
            singleLine = true,
            label = label?.let { { Text(it) } },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) },
            modifier = Modifier.menuAnchor(ExposedDropdownMenuAnchorType.PrimaryNotEditable).fillMaxWidth(),
        )
        ExposedDropdownMenu(
            expanded = expanded,
            onDismissRequest = { expanded = false },
            shape = RoundedCornerShape(Dimens.ControlRadius),
            containerColor = Ledger.colors.ground,
            tonalElevation = 0.dp,
            shadowElevation = 0.dp,
            border = BorderStroke(Dimens.StrongRule, Ledger.colors.ink),
        ) {
            options.forEach { (optionLabel, value) ->
                DropdownMenuItem(
                    text = { Text(optionLabel) },
                    enabled = enabledOf(value),
                    onClick = {
                        expanded = false
                        onSelect(value)
                    },
                )
            }
        }
    }
}
