package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.FullScreenState
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.SecondaryButton
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.server.ServerCheckResult

/**
 * Shown to a signed-in user while the custom server this app is set to runs a version older than
 * the app supports. Only ever reached with a custom server; [onRetry] asks the server again, so a
 * server that was updated lets the app continue without a restart, and [onOpenSettings] lets the
 * user into Settings (sign out, export, move to another server).
 */
@Composable
fun ServerTooOldScreen(
    tooOld: ServerCheckResult.TooOld,
    onRetry: () -> Unit,
    onOpenSettings: () -> Unit,
) {
    Surface(modifier = Modifier.fillMaxSize(), color = Ledger.colors.ground) {
        FullScreenState(
            title = stringResource(R.string.server_too_old_title),
            body = stringResource(R.string.server_too_old_body, tooOld.version.removePrefix("v"), tooOld.minimum.removePrefix("v")),
            mark = { AppMark() },
            modifier = Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing),
            actions = {
                PrimaryButton(
                    text = stringResource(R.string.server_too_old_retry),
                    onClick = onRetry,
                    large = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                SecondaryButton(
                    text = stringResource(R.string.server_too_old_open_settings),
                    onClick = onOpenSettings,
                    large = true,
                    modifier = Modifier.fillMaxWidth(),
                )
            },
        )
    }
}
