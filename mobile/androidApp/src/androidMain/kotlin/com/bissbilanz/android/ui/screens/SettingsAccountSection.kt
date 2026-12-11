package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.OpenInNew
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties
import androidx.navigation.NavController
import com.bissbilanz.android.BuildConfig
import com.bissbilanz.android.R
import com.bissbilanz.android.sync.AccountDowngradeController
import com.bissbilanz.android.tips.openHelp
import com.bissbilanz.android.ui.components.CheckboxRow
import com.bissbilanz.android.ui.components.DialogAction
import com.bissbilanz.android.ui.components.DialogActionTone
import com.bissbilanz.android.ui.components.InlineSpinner
import com.bissbilanz.android.ui.components.LedgerAlertDialog
import com.bissbilanz.android.ui.components.LedgerBottomSheet
import com.bissbilanz.android.ui.components.LedgerNotice
import com.bissbilanz.android.ui.components.LedgerSheetContent
import com.bissbilanz.android.ui.components.LedgerTextField
import com.bissbilanz.android.ui.components.NoticeTone
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.SecondaryButton
import com.bissbilanz.android.ui.components.SettingActionRow
import com.bissbilanz.android.ui.components.SettingCaption
import com.bissbilanz.android.ui.components.SettingNavRow
import com.bissbilanz.android.ui.components.SettingValueRow
import com.bissbilanz.android.ui.components.SettingsSection
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.auth.AuthState
import kotlinx.coroutines.launch

@Composable
internal fun AccountSection(
    navController: NavController,
    isLocalMode: Boolean,
    authState: AuthState,
    pendingSyncCount: Long,
    exportingData: Boolean,
    signOutEnabled: Boolean,
    serverHost: String,
    serverEditable: Boolean,
    onServer: () -> Unit,
    onMoveServer: () -> Unit,
    onSignIn: () -> Unit,
    onExportData: () -> Unit,
    onSignOut: () -> Unit,
    onDeleteAccount: () -> Unit,
) {
    SettingsSection(stringResource(R.string.settings_account)) {
        if (serverEditable) {
            SettingNavRow(label = stringResource(R.string.server_label), onClick = onServer, value = serverHost)
        } else {
            SettingValueRow(label = stringResource(R.string.server_label), value = serverHost)
        }
        if (isLocalMode) {
            SettingCaption(stringResource(R.string.settings_local_mode_desc), Modifier.padding(top = 10.dp, bottom = 12.dp))
            PrimaryButton(
                text = stringResource(R.string.settings_sign_in_to_sync),
                onClick = onSignIn,
                modifier = Modifier.fillMaxWidth(),
            )
        } else {
            // A dead session leaves the app fully usable on cached data,
            // so it is stated here rather than only as a passing toast —
            // the same warning row plus sign-in action iOS shows. Keyed on
            // "not signed in" rather than on SessionExpired alone: the
            // refresh already deleted both tokens, so after a restart the
            // same stranded user reads as Unauthenticated with a Synced
            // mode, and would otherwise have no way back in.
            if (authState !is AuthState.Authenticated && authState !is AuthState.Refreshing) {
                Spacer(modifier = Modifier.height(12.dp))
                LedgerNotice(
                    text = stringResource(R.string.session_expired_message),
                    icon = Icons.Default.Warning,
                    tone = NoticeTone.Problem,
                ) {
                    PrimaryButton(
                        text = stringResource(R.string.settings_sign_in_again),
                        onClick = onSignIn,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                Spacer(modifier = Modifier.height(8.dp))
            }
            // Queued offline writes: surfaced here (and only when
            // there are any) so a stalled upload is visible instead
            // of silently sitting in the queue.
            if (pendingSyncCount > 0) {
                SettingNavRow(
                    label = stringResource(R.string.pending_sync_row, pendingSyncCount),
                    onClick = { navController.navigate("pending-sync") { launchSingleTop = true } },
                )
            }
            SettingActionRow(
                label = stringResource(R.string.settings_export_data),
                onClick = onExportData,
                busy = exportingData,
            )
            if (authState is AuthState.Authenticated || authState is AuthState.Refreshing) {
                SettingActionRow(
                    label = stringResource(R.string.settings_move_action),
                    onClick = onMoveServer,
                    enabled = signOutEnabled,
                )
            }
            SettingActionRow(
                label = stringResource(R.string.settings_sign_out),
                onClick = onSignOut,
                enabled = signOutEnabled,
                color = Ledger.colors.destructive,
            )
            SettingActionRow(
                label = stringResource(R.string.settings_delete_account),
                onClick = onDeleteAccount,
                color = Ledger.colors.destructive,
                divider = false,
            )
        }
    }
}

/** Help, tips and the privacy policy as rows, then the version in mono. */
@Composable
internal fun HelpSection(onShowTipsAgain: () -> Unit) {
    val context = LocalContext.current
    val uriHandler = LocalUriHandler.current
    SettingsSection(stringResource(R.string.settings_section_help)) {
        SettingNavRow(
            label = stringResource(R.string.settings_help_guides),
            onClick = { openHelp(context) },
            trailingIcon = Icons.AutoMirrored.Filled.OpenInNew,
        )
        SettingActionRow(
            label = stringResource(R.string.settings_show_tips_again),
            onClick = onShowTipsAgain,
        )
        SettingNavRow(
            label = stringResource(R.string.settings_privacy_policy),
            onClick = { uriHandler.openUri("https://bissbilanz.orellbuehler.ch/privacy") },
            trailingIcon = Icons.AutoMirrored.Filled.OpenInNew,
            divider = false,
        )
        Text(
            stringResource(R.string.settings_version, BuildConfig.VERSION_NAME),
            style = Ledger.type.meta,
            color = Ledger.colors.secondary,
            modifier = Modifier.padding(top = 14.dp),
        )
    }
}

/** Lets the user pick the provider their account uses; the same buttons the login screen shows. */
@Composable
internal fun SignInProviderDialog(
    enabledProviders: List<String>,
    onSelect: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    LedgerAlertDialog(
        onDismissRequest = onDismiss,
        title = stringResource(R.string.settings_sign_in_choose_provider),
        dismissButton = { DialogAction(stringResource(R.string.dialog_cancel), onDismiss, tone = DialogActionTone.Dismiss) },
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (visibleLoginProviders(enabledProviders).isEmpty()) {
                Text(stringResource(R.string.server_providers_failed), style = Ledger.type.label, color = Ledger.colors.secondary)
            }
            LoginProviderButtons(enabledProviders, onSelect)
        }
    }
}

@Composable
internal fun AddMealTypeDialog(
    onAdd: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    var newMealName by remember { mutableStateOf("") }
    LedgerAlertDialog(
        onDismissRequest = onDismiss,
        title = stringResource(R.string.settings_add_meal_type_title),
        dismissButton = { DialogAction(stringResource(R.string.dialog_cancel), onDismiss, tone = DialogActionTone.Dismiss) },
        confirmButton = {
            DialogAction(
                stringResource(R.string.action_add),
                {
                    if (newMealName.isNotBlank()) {
                        onAdd(newMealName.trim())
                    }
                    onDismiss()
                },
                enabled = newMealName.isNotBlank(),
            )
        },
    ) {
        LedgerTextField(
            value = newMealName,
            onValueChange = { newMealName = it },
            placeholder = stringResource(R.string.settings_meal_type_name),
            contentDescription = stringResource(R.string.settings_meal_type_name),
            modifier = Modifier.fillMaxWidth(),
        )
    }
}

@Composable
internal fun DeleteAccountDialog(
    exportingData: Boolean,
    onDowngrade: () -> Unit,
    onExportData: () -> Unit,
    onConfirmDelete: () -> Unit,
    onDismiss: () -> Unit,
) {
    LedgerAlertDialog(
        onDismissRequest = onDismiss,
        title = stringResource(R.string.settings_delete_account_title),
        text = stringResource(R.string.settings_delete_account_message),
        dismissButton = { DialogAction(stringResource(R.string.dialog_cancel), onDismiss, tone = DialogActionTone.Dismiss) },
        confirmButton = {
            DialogAction(stringResource(R.string.settings_delete_account_confirm), onConfirmDelete, tone = DialogActionTone.Destructive)
        },
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            SecondaryButton(
                text = stringResource(R.string.settings_downgrade_option),
                onClick = onDowngrade,
                modifier = Modifier.fillMaxWidth(),
            )
            SecondaryButton(
                onClick = onExportData,
                enabled = !exportingData,
                modifier = Modifier.fillMaxWidth(),
            ) {
                if (exportingData) {
                    InlineSpinner()
                    Spacer(modifier = Modifier.width(8.dp))
                }
                Text(stringResource(R.string.settings_export_first), maxLines = 1)
            }
        }
    }
}

@Composable
internal fun DowngradeDialog(
    downgradeState: AccountDowngradeController.State,
    onConfirm: () -> Unit,
    onClose: () -> Unit,
) {
    val downgradeInProgress = downgradeState.isInProgress
    LedgerAlertDialog(
        onDismissRequest = {
            if (!downgradeInProgress) {
                onClose()
            }
        },
        title = stringResource(R.string.settings_downgrade_title),
        properties = DialogProperties(dismissOnBackPress = !downgradeInProgress, dismissOnClickOutside = !downgradeInProgress),
        dismissButton =
            if (!downgradeInProgress && downgradeState != AccountDowngradeController.State.Done) {
                { DialogAction(stringResource(R.string.dialog_cancel), onClose, tone = DialogActionTone.Dismiss) }
            } else {
                null
            },
        confirmButton =
            when {
                downgradeState == AccountDowngradeController.State.Done -> {
                    { DialogAction(stringResource(R.string.settings_downgrade_close), onClose) }
                }
                downgradeInProgress -> null
                else -> {
                    { DialogAction(stringResource(R.string.settings_downgrade_confirm), onConfirm, tone = DialogActionTone.Destructive) }
                }
            },
    ) {
        when (val state = downgradeState) {
            AccountDowngradeController.State.Idle ->
                Text(stringResource(R.string.settings_downgrade_message))
            is AccountDowngradeController.State.Failed -> {
                Text(stringResource(R.string.settings_downgrade_message))
                Text(stringResource(state.messageRes), color = Ledger.colors.destructive)
            }
            AccountDowngradeController.State.Done ->
                Text(stringResource(R.string.settings_downgrade_done))
            else ->
                Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                    InlineSpinner(color = Ledger.colors.ink)
                    Spacer(modifier = Modifier.width(12.dp))
                    Text(
                        stringResource(
                            when (downgradeState) {
                                AccountDowngradeController.State.Syncing ->
                                    R.string.settings_downgrade_progress_sync
                                AccountDowngradeController.State.Deleting ->
                                    R.string.settings_downgrade_progress_delete
                                else -> R.string.settings_downgrade_progress_download
                            },
                        ),
                    )
                }
        }
    }
}

/**
 * Moving the account to another server: explains the steps, optionally deletes the account on the
 * old server ([serverHost]) once the data is on the device, and, when done, hands over to the
 * server sheet. Cannot be closed while the move runs.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun MoveServerSheet(
    state: AccountDowngradeController.State,
    serverHost: String,
    onConfirm: (deleteOldAccount: Boolean) -> Unit,
    onChooseServer: () -> Unit,
    onClose: () -> Unit,
) {
    var deleteOldAccount by rememberSaveable { mutableStateOf(false) }
    val running = state.isInProgress
    val done = state == AccountDowngradeController.State.Done
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()

    fun dismiss() {
        scope.launch { sheetState.hide() }.invokeOnCompletion { onClose() }
    }

    LedgerBottomSheet(
        onDismissRequest = { if (!running) onClose() },
        sheetState = sheetState,
        properties = ModalBottomSheetProperties(shouldDismissOnBackPress = !running, shouldDismissOnClickOutside = !running),
    ) {
        LedgerSheetContent(
            title = stringResource(R.string.settings_move_title),
            onClose = { dismiss() },
            closeEnabled = !running,
            contentSpacing = 14.dp,
            bottomBar =
                if (running) {
                    null
                } else {
                    {
                        if (done) {
                            PrimaryButton(
                                text = stringResource(R.string.settings_move_choose_server),
                                onClick = onChooseServer,
                                large = true,
                                modifier = Modifier.weight(1f),
                            )
                        } else {
                            PrimaryButton(
                                text = stringResource(R.string.settings_move_confirm),
                                onClick = { onConfirm(deleteOldAccount) },
                                large = true,
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                },
        ) {
            when {
                done -> Text(stringResource(R.string.settings_move_done), style = Ledger.type.body, color = Ledger.colors.ink)
                running ->
                    Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                        InlineSpinner(color = Ledger.colors.ink)
                        Spacer(modifier = Modifier.width(12.dp))
                        Text(
                            stringResource(
                                when (state) {
                                    AccountDowngradeController.State.Syncing -> R.string.settings_downgrade_progress_sync
                                    AccountDowngradeController.State.Deleting -> R.string.settings_downgrade_progress_delete
                                    else -> R.string.settings_downgrade_progress_download
                                },
                            ),
                            style = Ledger.type.body,
                            color = Ledger.colors.ink,
                        )
                    }
                else -> {
                    Text(stringResource(R.string.settings_move_message, serverHost), style = Ledger.type.body, color = Ledger.colors.ink)
                    CheckboxRow(
                        label = stringResource(R.string.settings_move_delete_account, serverHost),
                        checked = deleteOldAccount,
                        onCheckedChange = { deleteOldAccount = it },
                    )
                    if (!deleteOldAccount) {
                        SettingCaption(stringResource(R.string.settings_move_back_note, serverHost))
                    }
                    if (state is AccountDowngradeController.State.Failed) {
                        Text(stringResource(state.messageRes), style = Ledger.type.label, color = Ledger.colors.destructive)
                    }
                }
            }
        }
    }
}
