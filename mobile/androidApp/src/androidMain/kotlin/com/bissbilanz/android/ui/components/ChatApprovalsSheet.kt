package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.chat.ChatApproval
import com.bissbilanz.chat.ChatApprovals
import com.bissbilanz.model.Preferences

/** What the assistant may do in the chat without asking, one switch per kind and one for everything. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChatApprovalsSheet(
    preferences: Preferences,
    onChange: (ChatApproval, Boolean) -> Unit,
    onDismiss: () -> Unit,
) {
    LedgerBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        LedgerSheetContent(
            title = stringResource(R.string.chat_approvals),
            eyebrow = stringResource(R.string.chat_title),
            onClose = onDismiss,
        ) {
            ChatApprovalSwitches(preferences, onChange)
        }
    }
}

@Composable
internal fun ChatApprovalSwitches(
    preferences: Preferences,
    onChange: (ChatApproval, Boolean) -> Unit,
) {
    val all = ChatApprovals.isOn(ChatApproval.ALL, preferences)
    Column {
        SettingCaption(stringResource(R.string.chat_approvals_intro))
        SettingToggleRow(
            label = stringResource(R.string.chat_approvals_all),
            supportingText = stringResource(R.string.chat_approvals_all_hint),
            checked = all,
            onCheckedChange = { onChange(ChatApproval.ALL, it) },
            divider = false,
        )
        Spacer(Modifier.height(16.dp))
        SettingsSection(stringResource(R.string.chat_approvals_by_kind)) {
            ChatApprovals.kinds.forEachIndexed { index, approval ->
                val (label, hint) = approval.texts()
                SettingToggleRow(
                    label = stringResource(label),
                    supportingText = stringResource(hint),
                    checked = all || ChatApprovals.isOn(approval, preferences),
                    onCheckedChange = { onChange(approval, it) },
                    enabled = !all,
                    divider = index != ChatApprovals.kinds.lastIndex,
                )
            }
        }
    }
}

@Composable
fun chatApprovalsStatus(preferences: Preferences): String {
    val on = ChatApprovals.kinds.count { ChatApprovals.isOn(it, preferences) }
    return when {
        ChatApprovals.isOn(ChatApproval.ALL, preferences) -> stringResource(R.string.chat_approvals_status_all)
        on == 0 -> stringResource(R.string.chat_approvals_status_ask)
        else -> stringResource(R.string.chat_approvals_status_some, on, ChatApprovals.kinds.size)
    }
}

private fun ChatApproval.texts(): Pair<Int, Int> =
    when (this) {
        ChatApproval.ALL -> R.string.chat_approvals_all to R.string.chat_approvals_all_hint
        ChatApproval.DIARY_DELETES -> R.string.chat_approvals_diary_deletes to R.string.chat_approvals_diary_deletes_hint
        ChatApproval.LIBRARY_DELETES -> R.string.chat_approvals_library_deletes to R.string.chat_approvals_library_deletes_hint
        ChatApproval.LIBRARY_CHANGES -> R.string.chat_approvals_library_changes to R.string.chat_approvals_library_changes_hint
        ChatApproval.BULK_CHANGES -> R.string.chat_approvals_bulk_changes to R.string.chat_approvals_bulk_changes_hint
        ChatApproval.PREFERENCES -> R.string.chat_approvals_preferences to R.string.chat_approvals_preferences_hint
    }
