package com.bissbilanz.android.ui.screens

import android.content.Context
import android.net.Uri
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.FullScreenState
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.SecondaryButton
import com.bissbilanz.android.ui.components.TertiaryButton
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.auth.AuthManager
import com.bissbilanz.mode.AppMode
import com.bissbilanz.mode.AppModeManager

/** Providers offered on the login screen, in display order. */
val loginProviders =
    listOf(
        "infomaniak" to R.string.login_with_infomaniak,
        "google" to R.string.login_with_google,
        "apple" to R.string.login_with_apple,
    )

/**
 * Shown until /api/auth/providers answers (or when it fails): the providers
 * known to be configured in production. A failed fetch must never hide a
 * working sign-in button.
 */
val defaultEnabledProviders = listOf("infomaniak", "google")

/** The login buttons to show, in display order, given the server's enabled provider ids. */
fun visibleLoginProviders(enabled: List<String>): List<Pair<String, Int>> = loginProviders.filter { (id, _) -> id in enabled }

/** Opens the OIDC login page in a Custom Tab. Shared with the Settings "Sign in to sync" flow. */
fun launchLoginFlow(
    context: Context,
    authManager: AuthManager,
    provider: String = "infomaniak",
) {
    val state =
        java.util.UUID
            .randomUUID()
            .toString()
    val url = authManager.buildLoginUrl(state, provider)
    val customTabsIntent = CustomTabsIntent.Builder().build()
    customTabsIntent.launchUrl(context, Uri.parse(url))
}

/**
 * Whether the login screen may offer the anonymous "Continue without account" option.
 *
 * It is only for users who have not chosen a mode yet (`null`). A SYNCED user reaching
 * the login screen is the session-expired re-login case: offering Local mode there
 * would turn the leftover account cache into "local data" and duplicate everything on
 * the next sign-in.
 */
fun showContinueWithoutAccount(mode: AppMode?): Boolean = mode != AppMode.SYNCED

/** One full-width button per enabled provider, the first one solid ink, the rest outlined. */
@Composable
fun LoginProviderButtons(
    enabledProviders: List<String>,
    onSelect: (String) -> Unit,
    large: Boolean = false,
) {
    visibleLoginProviders(enabledProviders).forEachIndexed { index, (provider, labelRes) ->
        if (index == 0) {
            PrimaryButton(
                text = stringResource(labelRes),
                onClick = { onSelect(provider) },
                large = large,
                modifier = Modifier.fillMaxWidth(),
            )
        } else {
            SecondaryButton(
                text = stringResource(labelRes),
                onClick = { onSelect(provider) },
                large = large,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}

/**
 * The app's mark in ink, taken from the launcher icon's monochrome layer so a new logo drops
 * in with the icon. That layer is a 108dp adaptive canvas with the mark centred in its safe
 * zone, so it is drawn larger than the box and the box is sized to the mark itself.
 */
@Composable
internal fun AppMark(modifier: Modifier = Modifier) {
    Box(modifier = modifier.size(width = 44.dp, height = 34.dp), contentAlignment = Alignment.Center) {
        Icon(
            painter = painterResource(R.drawable.ic_launcher_monochrome),
            contentDescription = null,
            tint = Ledger.colors.ink,
            modifier = Modifier.requiredSize(95.dp),
        )
    }
}

@Composable
fun LoginScreen(
    authManager: AuthManager,
    appModeManager: AppModeManager,
) {
    val context = LocalContext.current
    val mode by appModeManager.mode.collectAsStateWithLifecycle()
    val enabledProviders by produceState(defaultEnabledProviders, authManager) {
        authManager.fetchLoginProviders()?.let { value = it }
    }

    Surface(modifier = Modifier.fillMaxSize(), color = Ledger.colors.ground) {
        FullScreenState(
            title = stringResource(R.string.app_name),
            body = stringResource(R.string.login_tagline),
            mark = { AppMark() },
            modifier = Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing),
            actions = {
                LoginProviderButtons(enabledProviders, onSelect = { provider ->
                    launchLoginFlow(context, authManager, provider)
                }, large = true)
                if (showContinueWithoutAccount(mode)) {
                    TertiaryButton(
                        text = stringResource(R.string.login_continue_without_account),
                        onClick = { appModeManager.setMode(AppMode.LOCAL) },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Text(
                        text = stringResource(R.string.login_local_mode_description),
                        style = Ledger.type.label,
                        color = Ledger.colors.secondary,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            },
        )
    }
}
