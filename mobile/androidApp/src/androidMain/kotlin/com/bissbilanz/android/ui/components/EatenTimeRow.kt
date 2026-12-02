package com.bissbilanz.android.ui.components

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import com.bissbilanz.android.R

/**
 * The time an entry was eaten as a picker row ("Time · 12:30"); tapping it opens the
 * [LedgerTimePickerDialog].
 */
@Composable
fun EatenTimeRow(
    hour: Int,
    minute: Int,
    onChange: (hour: Int, minute: Int) -> Unit,
    modifier: Modifier = Modifier,
    divider: Boolean = true,
) {
    var showPicker by remember { mutableStateOf(false) }

    if (showPicker) {
        LedgerTimePickerDialog(
            initialHour = hour,
            initialMinute = minute,
            onConfirm = onChange,
            onDismiss = { showPicker = false },
        )
    }

    PickerRow(
        label = stringResource(R.string.entry_edit_time_label),
        value = formatTimeOfDay(hour, minute),
        onClick = { showPicker = true },
        icon = Icons.Default.Schedule,
        modifier = modifier,
        divider = divider,
    )
}
