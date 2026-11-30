package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Ledger

/**
 * The time an entry was eaten as a ledger row ("Time · 12:30"); tapping it opens the
 * [LedgerTimePickerDialog].
 */
@Composable
fun EatenTimeRow(
    hour: Int,
    minute: Int,
    onChange: (hour: Int, minute: Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    var showPicker by remember { mutableStateOf(false) }

    if (showPicker) {
        LedgerTimePickerDialog(
            hour = hour,
            minute = minute,
            onPicked = onChange,
            onDismiss = { showPicker = false },
        )
    }

    LedgerRow(
        label = stringResource(R.string.entry_edit_time_label),
        value = formatTimeOfDay(hour, minute),
        valueStyle = Ledger.type.rowValueLarge,
        valueColor = Ledger.colors.ink,
        onClick = { showPicker = true },
        minHeight = 48.dp,
        modifier = modifier,
        trailing = {
            Icon(Icons.Default.Schedule, contentDescription = null, tint = Ledger.colors.tertiary, modifier = Modifier.size(18.dp))
        },
    )
}
