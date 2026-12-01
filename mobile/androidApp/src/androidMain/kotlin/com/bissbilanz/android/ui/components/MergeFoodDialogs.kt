package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger

/**
 * Final confirmation before an irreversible merge: [message] names what will be
 * deleted and where its references move. Shared by the food detail screen's "merge
 * into…" action and the duplicates screen's per-group resolve action.
 */
@Composable
fun MergeConfirmDialog(
    message: String,
    isSubmitting: Boolean,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
) {
    LedgerAlertDialog(
        onDismissRequest = { if (!isSubmitting) onDismiss() },
        title = stringResource(R.string.food_merge_confirm_title),
        body = { Text(message) },
        confirmButton = {
            if (isSubmitting) {
                Box(
                    modifier = Modifier.heightIn(min = Dimens.ButtonHeight).padding(horizontal = 24.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    CircularProgressIndicator(modifier = Modifier.size(18.dp), color = Ledger.colors.destructive, strokeWidth = 2.dp)
                }
            } else {
                TertiaryButton(
                    text = stringResource(R.string.food_merge_confirm),
                    onClick = onConfirm,
                    color = Ledger.colors.destructive,
                )
            }
        },
        dismissButton = {
            DialogAction(stringResource(R.string.dialog_cancel), onDismiss, enabled = !isSubmitting, tone = DialogActionTone.Dismiss)
        },
    )
}
