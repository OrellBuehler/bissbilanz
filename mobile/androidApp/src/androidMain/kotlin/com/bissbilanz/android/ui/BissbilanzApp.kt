package com.bissbilanz.android.ui

import android.util.Base64
import android.widget.Toast
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.navigation.AppNavigation
import com.bissbilanz.android.navigation.NavTabs
import com.bissbilanz.android.navigation.PendingChatShare
import com.bissbilanz.android.navigation.PendingNavigation
import com.bissbilanz.android.ui.components.InlineSpinner
import com.bissbilanz.android.ui.screens.LoginScreen
import com.bissbilanz.android.ui.screens.MigrationScreen
import com.bissbilanz.android.ui.screens.ServerTooOldScreen
import com.bissbilanz.android.ui.screens.UpdateRequiredScreen
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.SystemBarsForTheme
import com.bissbilanz.android.ui.theme.isAppInDarkTheme
import com.bissbilanz.api.UpdateGate
import com.bissbilanz.auth.AuthManager
import com.bissbilanz.auth.AuthState
import com.bissbilanz.migration.MovedFromServer
import com.bissbilanz.mode.AppMode
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.server.ServerConfig
import com.bissbilanz.server.ServerVersionGate
import io.sentry.Sentry
import io.sentry.protocol.User
import kotlinx.coroutines.flow.filterNotNull
import org.json.JSONObject
import org.koin.compose.koinInject

/** Top-level destination shown at the app root, resolved from auth state and app mode. */
enum class RootDestination { Loading, Login, App, Migration }

/**
 * Pure routing decision: which root destination to show for the given [authState] and [mode].
 *
 * - Local mode is fully anonymous, so an unauthenticated user still sees the app.
 * - A successful login while in Local mode means the local data must be migrated to the
 *   account first, so the migration screen is shown.
 * - The login screen only shows when no mode was chosen yet — a fresh install or after an
 *   explicit sign-out (which clears the mode). A Synced user whose session dies stays in the
 *   app on cached data and is prompted to sign in again from Settings, matching iOS.
 */
fun resolveRootDestination(
    authState: AuthState,
    mode: AppMode?,
): RootDestination =
    when (authState) {
        is AuthState.Loading -> {
            RootDestination.Loading
        }

        is AuthState.Authenticated, is AuthState.Refreshing -> {
            if (mode == AppMode.LOCAL) RootDestination.Migration else RootDestination.App
        }

        is AuthState.SessionExpired -> {
            RootDestination.App
        }

        is AuthState.Unauthenticated -> {
            if (mode == null) RootDestination.Login else RootDestination.App
        }
    }

/**
 * Whether a custom server older than the app supports stops the app: only for a user signed in
 * to it. Signed out, a dead session and the login screen go through, so another server can be
 * picked there.
 */
fun blocksOnOldServer(authState: AuthState): Boolean = authState is AuthState.Authenticated || authState is AuthState.Refreshing

@Composable
fun BissbilanzApp() {
    val authManager: AuthManager = koinInject()
    val appModeManager: AppModeManager = koinInject()
    val errorReporter: ErrorReporter = koinInject()
    val updateGate: UpdateGate = koinInject()
    val authState by authManager.authState.collectAsStateWithLifecycle()
    val mode by appModeManager.mode.collectAsStateWithLifecycle()
    val updateRequired by updateGate.state.collectAsStateWithLifecycle()
    val serverConfig: ServerConfig = koinInject()
    val serverVersionGate: ServerVersionGate = koinInject()
    val movedFromServer: MovedFromServer = koinInject()
    val serverUrl by serverConfig.flow.collectAsStateWithLifecycle()
    val serverTooOld by serverVersionGate.tooOld.collectAsStateWithLifecycle()

    LaunchedEffect(Unit) {
        authManager.initialize()
    }

    // A finished sign-in ends what the note about a moved account was for.
    LaunchedEffect(mode) {
        if (mode == AppMode.SYNCED) movedFromServer.clear()
    }

    var retryServerCheck by remember { mutableIntStateOf(0) }
    var settingsOpenedOnOldServer by rememberSaveable(serverUrl) { mutableStateOf(false) }

    // Only a custom server is asked; the default server is never checked here.
    LaunchedEffect(serverUrl, retryServerCheck) {
        serverVersionGate.refresh()
    }

    LaunchedEffect(authState) {
        if (authState is AuthState.Authenticated || authState is AuthState.Refreshing) {
            val token = authManager.getAccessToken()
            val userId = token?.let { extractSubFromJwt(it, errorReporter) }
            if (userId != null) {
                Sentry.setUser(User().apply { id = userId })
            }
        } else if (authState is AuthState.Unauthenticated || authState is AuthState.SessionExpired) {
            Sentry.setUser(null)
        }
    }

    // Existing installs and fresh logins that never chose a mode default to Synced.
    LaunchedEffect(authState, mode) {
        if ((authState is AuthState.Authenticated || authState is AuthState.Refreshing) && mode == null) {
            appModeManager.setMode(AppMode.SYNCED)
        }
    }

    val destination = resolveRootDestination(authState, mode)
    val darkTheme = isAppInDarkTheme()
    SystemBarsForTheme(darkTheme)

    // Images shared to the assistant while the app cannot show it (not signed in yet, migrating,
    // update required) are dropped with a hint instead of surfacing after a later sign-in.
    val chatShareBlocked = updateRequired != null || destination == RootDestination.Login || destination == RootDestination.Migration
    val context = LocalContext.current
    val signInFirst = stringResource(R.string.chat_share_sign_in_first)
    LaunchedEffect(chatShareBlocked) {
        if (!chatShareBlocked) return@LaunchedEffect
        PendingChatShare.request.filterNotNull().collect { share ->
            PendingChatShare.consume(share)
            if (updateRequired == null) {
                Toast.makeText(context, signInFirst, Toast.LENGTH_LONG).show()
            }
        }
    }

    BissbilanzTheme(darkTheme = darkTheme) {
        val requiredUpdate = updateRequired
        val oldServer = serverTooOld
        if (requiredUpdate != null) {
            // Ahead of auth/navigation: no route stays reachable if it would just
            // fail against the server again.
            UpdateRequiredScreen(requiredUpdate)
        } else if (oldServer != null && blocksOnOldServer(authState) && !settingsOpenedOnOldServer) {
            ServerTooOldScreen(
                oldServer,
                onRetry = { retryServerCheck++ },
                onOpenSettings = {
                    settingsOpenedOnOldServer = true
                    PendingNavigation.request(NavTabs.SETTINGS)
                },
            )
        } else {
            when (destination) {
                RootDestination.Loading -> {
                    Box(
                        modifier = Modifier.fillMaxSize(),
                        contentAlignment = Alignment.Center,
                    ) {
                        InlineSpinner(color = Ledger.colors.ink, size = 22.dp)
                    }
                }

                RootDestination.Login -> {
                    LoginScreen(authManager, appModeManager)
                }

                RootDestination.App -> {
                    // In Local mode a stale SessionExpired is cleared silently — no toast,
                    // the app works without an account. A Synced session that died must keep
                    // the state, otherwise the Settings prompt to sign in again never renders.
                    if (authState is AuthState.SessionExpired && mode == AppMode.LOCAL) {
                        LaunchedEffect(Unit) {
                            authManager.clearSessionExpired()
                        }
                    }
                    AppNavigation()
                }

                RootDestination.Migration -> {
                    MigrationScreen()
                }
            }
        }
    }
}

private fun extractSubFromJwt(
    token: String,
    errorReporter: ErrorReporter,
): String? =
    try {
        val parts = token.split(".")
        if (parts.size >= 2) {
            val payload = String(Base64.decode(parts[1], Base64.URL_SAFE or Base64.NO_PADDING))
            JSONObject(payload).optString("sub", null)
        } else {
            null
        }
    } catch (e: Exception) {
        errorReporter.captureException(e)
        null
    }
