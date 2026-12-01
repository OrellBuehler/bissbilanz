package com.bissbilanz.android.ui.screens

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.FullScreenState
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.api.UpdateRequired

/**
 * Full-screen, non-dismissable gate shown app-wide once any API call answers 426: this
 * install is older than the server will serve. Takes over ahead of auth/navigation in
 * [com.bissbilanz.android.ui.BissbilanzApp] so there is no way to reach a screen that
 * would just fail again.
 */
@Composable
fun UpdateRequiredScreen(updateRequired: UpdateRequired) {
    val context = LocalContext.current

    Surface(modifier = Modifier.fillMaxSize(), color = Ledger.colors.ground) {
        FullScreenState(
            title = stringResource(R.string.update_required_title),
            body =
                updateRequired.minVersion?.let {
                    stringResource(R.string.update_required_body_with_version, it)
                } ?: stringResource(R.string.update_required_body),
            mark = { AppMark() },
            modifier = Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing),
            actions = {
                PrimaryButton(
                    text = stringResource(R.string.update_required_button),
                    onClick = { openPlayStoreListing(context) },
                    large = true,
                    modifier = Modifier.fillMaxWidth(),
                )
            },
        )
    }
}

private fun openPlayStoreListing(context: Context) {
    val packageName = context.packageName
    try {
        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$packageName")))
    } catch (e: ActivityNotFoundException) {
        context.startActivity(
            Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=$packageName")),
        )
    }
}
