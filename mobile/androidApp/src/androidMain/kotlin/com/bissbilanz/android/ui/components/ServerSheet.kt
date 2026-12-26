package com.bissbilanz.android.ui.components

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.ServerViewModel
import com.bissbilanz.auth.LoginProvidersResponse
import com.bissbilanz.server.ServerCheckResult
import com.bissbilanz.server.ServerUrlError
import kotlinx.coroutines.launch
import org.koin.androidx.compose.koinViewModel

/** "Server · host": the quiet footer of the login screen that opens the [ServerSheet]. */
@Composable
fun ServerFooterRow(
    host: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier =
            modifier
                .fillMaxWidth()
                .heightIn(min = Dimens.TouchTarget)
                .clickable(role = Role.Button, onClick = onClick),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(stringResource(R.string.server_label) + " · ", style = Ledger.type.label, color = Ledger.colors.secondary, maxLines = 1)
        Text(host, style = Ledger.type.meta, color = Ledger.colors.secondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/**
 * Where the user picks a self-hosted server: the address, a check of that server (reachable, a
 * supported version, sign-in providers) and, only after a passing check, "Use this server". The
 * default server is one tap away while a custom one is set. [onUsed] runs once a choice was made.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ServerSheet(
    onDismiss: () -> Unit,
    onUsed: () -> Unit = {},
    viewModel: ServerViewModel = koinViewModel(),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    val canChange = viewModel.canChange
    val result = state.result
    val usable = result as? ServerCheckResult.Usable

    LaunchedEffect(Unit) { viewModel.open() }

    fun dismiss() {
        scope.launch { sheetState.hide() }.invokeOnCompletion { onDismiss() }
    }

    LaunchedEffect(state.done) {
        if (state.done) {
            onUsed()
            dismiss()
        }
    }

    LedgerBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState) {
        LedgerSheetContent(
            title = stringResource(R.string.server_sheet_title),
            onClose = { dismiss() },
            contentSpacing = 14.dp,
            bottomBar =
                if (canChange) {
                    {
                        if (usable != null) {
                            PrimaryButton(
                                text = stringResource(R.string.server_use),
                                onClick = viewModel::useServer,
                                large = true,
                                modifier = Modifier.weight(1f),
                            )
                        } else {
                            PrimaryButton(
                                text = stringResource(if (state.checking) R.string.server_checking else R.string.server_check),
                                onClick = viewModel::check,
                                enabled = !state.checking && state.input.isNotBlank(),
                                large = true,
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                } else {
                    null
                },
        ) {
            SettingCaption(stringResource(if (canChange) R.string.server_sheet_description else R.string.server_locked))
            LedgerTextField(
                value = state.input,
                onValueChange = viewModel::onInputChange,
                modifier = Modifier.fillMaxWidth(),
                label = stringResource(R.string.server_field_label),
                placeholder = stringResource(R.string.server_field_placeholder),
                enabled = canChange,
                isError = state.inputError != null,
                supportingText = state.inputError?.let { stringResource(it.messageRes()) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go),
                keyboardActions = KeyboardActions(onGo = { viewModel.check() }),
            )
            if (usable != null) {
                Column {
                    HairlineRule()
                    ServerResultRow(stringResource(R.string.server_result_server), usable.host)
                    ServerResultRow(
                        stringResource(R.string.server_result_version),
                        usable.version.takeIf { it.isNotBlank() }?.let { "v" + it.removePrefix("v") }
                            ?: stringResource(R.string.server_version_unknown),
                    )
                    ServerResultRow(
                        stringResource(R.string.server_result_sign_in),
                        usable.providers.map { providerName(it) }.joinToString(", "),
                    )
                }
            } else if (result != null) {
                LedgerNotice(text = result.message(), tone = NoticeTone.Problem)
            }
            if (canChange && viewModel.isCustom) {
                TertiaryButton(
                    text = stringResource(R.string.server_use_default),
                    onClick = viewModel::useDefault,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
    }
}

@Composable
private fun ServerResultRow(
    label: String,
    value: String,
) {
    Column {
        Row(
            modifier = Modifier.fillMaxWidth().heightIn(min = Dimens.RowHeight).padding(vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(label, style = Ledger.type.bodyDense, color = Ledger.colors.ink, maxLines = 1)
            Text(
                value,
                style = Ledger.type.rowValueLarge,
                color = Ledger.colors.ink,
                textAlign = TextAlign.End,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
        }
        HairlineRule()
    }
}

private fun ServerUrlError.messageRes(): Int =
    when (this) {
        ServerUrlError.EMPTY -> R.string.server_error_empty
        ServerUrlError.INVALID -> R.string.server_error_invalid
        ServerUrlError.INSECURE -> R.string.server_error_insecure
    }

@Composable
private fun ServerCheckResult.message(): String =
    when (this) {
        ServerCheckResult.Unreachable -> stringResource(R.string.server_error_unreachable)
        ServerCheckResult.Redirects -> stringResource(R.string.server_error_redirects)
        is ServerCheckResult.NotBissbilanz -> stringResource(R.string.server_error_not_bissbilanz)
        ServerCheckResult.NoProviders -> stringResource(R.string.server_error_no_providers)
        is ServerCheckResult.TooOld -> stringResource(R.string.server_error_too_old, version.removePrefix("v"), minimum.removePrefix("v"))
        is ServerCheckResult.Usable -> ""
    }

/** The sign-in provider ids the server knows, as the login buttons name them. */
@Composable
private fun providerName(id: String): String =
    when (id) {
        LoginProvidersResponse.LOCAL -> stringResource(R.string.server_sign_in_password)
        LoginProvidersResponse.PASSKEY -> stringResource(R.string.server_sign_in_passkey)
        "infomaniak" -> "Infomaniak"
        "google" -> "Google"
        "apple" -> "Apple"
        else -> id.replaceFirstChar { it.uppercase() }
    }
