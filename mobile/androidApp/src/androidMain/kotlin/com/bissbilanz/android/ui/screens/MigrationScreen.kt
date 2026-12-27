package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.DialogAction
import com.bissbilanz.android.ui.components.DialogActionTone
import com.bissbilanz.android.ui.components.FullScreenState
import com.bissbilanz.android.ui.components.InlineSpinner
import com.bissbilanz.android.ui.components.LedgerAlertDialog
import com.bissbilanz.android.ui.components.LedgerProgressBar
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.SecondaryButton
import com.bissbilanz.android.ui.components.TertiaryButton
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.MigrationUiState
import com.bissbilanz.android.ui.viewmodels.MigrationViewModel
import com.bissbilanz.migration.LocalDataMigrator
import org.koin.androidx.compose.koinViewModel
import java.util.UUID

/**
 * Shown when a user signs in while in Local mode: uploads the local data to the account
 * (or lets the user discard it when the account already has data). Routing leaves this
 * screen automatically once the app mode flips to Synced.
 */
@Composable
fun MigrationScreen() {
    // The screen sits outside the nav host, so a plain koinViewModel() is Activity-scoped and
    // a later sign-in would get the finished (or failed) attempt back. One key per visit:
    // kept across rotation, new once the screen has left the composition.
    val attemptKey = rememberSaveable { UUID.randomUUID().toString() }
    val viewModel: MigrationViewModel = koinViewModel(key = attemptKey)
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    var showDiscardDialog by rememberSaveable { mutableStateOf(false) }

    if (showDiscardDialog) {
        LedgerAlertDialog(
            onDismissRequest = { showDiscardDialog = false },
            title = stringResource(R.string.migration_discard_title),
            text = stringResource(R.string.migration_discard_text),
            dismissButton = {
                DialogAction(stringResource(R.string.dialog_cancel), { showDiscardDialog = false }, tone = DialogActionTone.Dismiss)
            },
            confirmButton = {
                DialogAction(
                    stringResource(R.string.action_discard),
                    {
                        showDiscardDialog = false
                        viewModel.startFresh()
                    },
                    tone = DialogActionTone.Destructive,
                )
            },
        )
    }

    Surface(modifier = Modifier.fillMaxSize(), color = Ledger.colors.ground) {
        val insets = Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing)
        when (val state = uiState) {
            is MigrationUiState.Loading ->
                Box(modifier = insets, contentAlignment = Alignment.Center) {
                    InlineSpinner(color = Ledger.colors.ink, size = 22.dp)
                }

            is MigrationUiState.Choice ->
                FullScreenState(
                    title = stringResource(R.string.migration_account_has_data),
                    body =
                        stringResource(
                            if (state.movedBack) R.string.migration_moved_back_body else R.string.migration_upload_or_discard,
                        ),
                    mark = { AppMark() },
                    modifier = insets,
                    actions = {
                        val upload = pluralStringResource(R.plurals.migration_upload_button, state.localItemCount, state.localItemCount)
                        if (state.movedBack) {
                            // Merging would upload the copy of this very account again: the server's data is the one to take.
                            PrimaryButton(
                                text = stringResource(R.string.migration_use_server_data),
                                onClick = { showDiscardDialog = true },
                                large = true,
                                modifier = Modifier.fillMaxWidth(),
                            )
                            SecondaryButton(
                                text = upload,
                                onClick = viewModel::startUpload,
                                large = true,
                                modifier = Modifier.fillMaxWidth(),
                            )
                        } else {
                            PrimaryButton(
                                text = upload,
                                onClick = viewModel::startUpload,
                                large = true,
                                modifier = Modifier.fillMaxWidth(),
                            )
                            // Discarding is confirmed in a dialog, so the button only says what it leads to.
                            SecondaryButton(
                                text = stringResource(R.string.migration_start_fresh),
                                onClick = { showDiscardDialog = true },
                                large = true,
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                    },
                )

            is MigrationUiState.InProgress ->
                FullScreenState(
                    title = stringResource(R.string.migration_uploading_title),
                    mark = { AppMark() },
                    modifier = insets,
                    extra = {
                        LedgerProgressBar(
                            progress = if (state.total > 0) state.done.toFloat() / state.total else 0f,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Text(
                                stepLabel(state.step),
                                style = Ledger.type.label,
                                color = Ledger.colors.secondary,
                                modifier = Modifier.weight(1f),
                            )
                            Text(
                                "${state.done} / ${state.total}",
                                style = Ledger.type.meta,
                                color = Ledger.colors.secondary,
                                maxLines = 1,
                            )
                        }
                    },
                )

            is MigrationUiState.Failed ->
                FullScreenState(
                    title = stringResource(R.string.migration_upload_failed_title),
                    body = stringResource(R.string.migration_upload_failed_body),
                    mark = { AppMark() },
                    modifier = insets,
                    extra = {
                        Text(
                            state.message ?: stringResource(R.string.migration_server_unreachable),
                            style = Ledger.type.label,
                            color = Ledger.colors.destructive,
                        )
                    },
                    actions = {
                        PrimaryButton(
                            text = stringResource(R.string.action_retry),
                            onClick = viewModel::retry,
                            large = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        TertiaryButton(
                            text = stringResource(R.string.login_continue_without_account),
                            onClick = viewModel::cancelToLocal,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    },
                )
        }
    }
}

@Composable
private fun stepLabel(step: String): String =
    when (step) {
        LocalDataMigrator.STEP_PREPARE -> stringResource(R.string.migration_step_preparing)
        LocalDataMigrator.STEP_FOODS -> stringResource(R.string.migration_step_uploading_foods)
        LocalDataMigrator.STEP_RECIPES -> stringResource(R.string.migration_step_uploading_recipes)
        LocalDataMigrator.STEP_MEAL_PLAN -> stringResource(R.string.migration_step_uploading_meal_plan)
        LocalDataMigrator.STEP_SHOPPING -> stringResource(R.string.migration_step_uploading_shopping)
        LocalDataMigrator.STEP_ENTRIES -> stringResource(R.string.migration_step_uploading_entries)
        LocalDataMigrator.STEP_WEIGHTS -> stringResource(R.string.migration_step_uploading_weights)
        LocalDataMigrator.STEP_SLEEP -> stringResource(R.string.migration_step_uploading_sleep)
        LocalDataMigrator.STEP_SUPPLEMENTS -> stringResource(R.string.migration_step_uploading_supplements)
        LocalDataMigrator.STEP_SUPPLEMENT_LOGS -> stringResource(R.string.migration_step_uploading_supplement_logs)
        LocalDataMigrator.STEP_GOALS -> stringResource(R.string.migration_step_uploading_goals)
        LocalDataMigrator.STEP_PREFERENCES -> stringResource(R.string.migration_step_uploading_preferences)
        LocalDataMigrator.STEP_DAY_PROPERTIES -> stringResource(R.string.migration_step_uploading_day_properties)
        LocalDataMigrator.STEP_TRAINING -> stringResource(R.string.migration_step_uploading_training)
        else -> stringResource(R.string.migration_step_uploading)
    }
