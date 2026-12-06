package com.bissbilanz.android.appfunctions

import android.content.Context
import android.content.SharedPreferences
import android.os.Build
import androidx.annotation.RequiresApi
import androidx.appfunctions.AppFunctionManager
import com.bissbilanz.ErrorReporter
import com.bissbilanz.auth.AuthState
import com.bissbilanz.mode.AppMode
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** The device-local switch for App Functions; on by default, like the other assistant entry points. */
class AppFunctionsPreferences(
    context: Context,
) {
    val prefs: SharedPreferences = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    var enabled: Boolean
        get() = prefs.getBoolean(KEY_ENABLED, true)
        set(value) = prefs.edit().putBoolean(KEY_ENABLED, value).apply()

    companion object {
        private const val PREFS_NAME = "app_functions"
        private const val KEY_ENABLED = "enabled"
    }
}

/**
 * Keeps the platform's state of every function in step with the switch and the account: the
 * functions are declared disabled, enabled while the switch is on and a diary exists (signed in
 * or Local mode), and disabled again otherwise. [BissbilanzAppFunctions] refuses as well, for the
 * moments the platform has not taken a change yet.
 */
class AppFunctionsAccess(
    context: Context,
    private val errorReporter: ErrorReporter,
    private val scope: CoroutineScope,
    private val hasDiary: Flow<Boolean>,
    private val platform: Platform? = Platform.of(context),
    private val retryDelaysMs: List<Long> = RETRY_DELAYS_MS,
) {
    val preferences = AppFunctionsPreferences(context)
    private val switchedOn = MutableStateFlow(preferences.enabled)
    private val lock = Mutex()

    /** Whether this device runs App Functions at all: Android 16 or later, not a work profile. */
    val available: Boolean get() = platform != null

    fun setEnabled(enabled: Boolean) {
        preferences.enabled = enabled
        switchedOn.value = enabled
    }

    /** At app start: applies the current state, then every change of the switch or the account. */
    fun start() {
        val platform = platform ?: return
        scope.launch {
            combine(switchedOn, hasDiary) { on, diary -> on && diary }
                .distinctUntilChanged()
                .collectLatest { apply(platform, it) }
        }
    }

    /**
     * Sets every function, retrying while the platform refuses (it does until it has indexed the
     * app after an install or update). A newer state cancels this one; the lock keeps the two from
     * interleaving. A batch that still fails after the last retry is reported once.
     */
    private suspend fun apply(
        platform: Platform,
        enabled: Boolean,
    ) = lock.withLock {
        var attempt = 0
        while (true) {
            val failures =
                platform.ids.mapNotNull { id ->
                    try {
                        platform.setEnabled(id, enabled)
                        null
                    } catch (e: Exception) {
                        if (e is CancellationException) throw e
                        e
                    }
                }
            if (failures.isEmpty()) return@withLock
            val wait = retryDelaysMs.getOrNull(attempt++)
            if (wait == null) {
                val action = if (enabled) "enabled" else "disabled"
                errorReporter.captureException(
                    IllegalStateException("${failures.size} of ${platform.ids.size} App Functions could not be $action", failures.first()),
                )
                return@withLock
            }
            delay(wait)
        }
    }

    /** The device's App Functions: every declared function and how to switch one. */
    class Platform(
        val ids: List<String>,
        val setEnabled: suspend (id: String, enabled: Boolean) -> Unit,
    ) {
        companion object {
            fun of(context: Context): Platform? {
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.BAKLAVA) return null
                val manager = AppFunctionManager.getInstance(context) ?: return null
                return Platform(appFunctionIds()) { id, enabled ->
                    manager.setAppFunctionEnabled(
                        id,
                        if (enabled) AppFunctionManager.APP_FUNCTION_STATE_ENABLED else AppFunctionManager.APP_FUNCTION_STATE_DISABLED,
                    )
                }
            }
        }
    }

    companion object {
        val RETRY_DELAYS_MS = listOf(5_000L, 30_000L, 120_000L)
    }
}

/**
 * Whether the user has a diary the functions may use: Local mode, or signed in. The start-up
 * state (the stored token not read yet) is skipped rather than taken for either.
 */
fun hasDiary(
    authState: Flow<AuthState>,
    mode: Flow<AppMode?>,
): Flow<Boolean> =
    combine(authState, mode) { auth, appMode ->
        when {
            appMode == AppMode.LOCAL -> true
            auth is AuthState.Loading -> null
            else -> auth !is AuthState.Unauthenticated
        }
    }.filterNotNull()

/** Every declared function; the inventory test keeps this list and the generated XML in step. */
@RequiresApi(Build.VERSION_CODES.BAKLAVA)
internal fun appFunctionIds(): List<String> =
    listOf(
        BissbilanzAppFunctionService.FUNCTION_ID_GET_DAILY_STATUS,
        BissbilanzAppFunctionService.FUNCTION_ID_SEARCH_FOODS,
        BissbilanzAppFunctionService.FUNCTION_ID_LOG_FOOD,
        BissbilanzAppFunctionService.FUNCTION_ID_QUICK_LOG_FOOD,
        BissbilanzAppFunctionService.FUNCTION_ID_LOG_WATER,
        BissbilanzAppFunctionService.FUNCTION_ID_LOG_WEIGHT,
        BissbilanzAppFunctionService.FUNCTION_ID_START_FAST,
        BissbilanzAppFunctionService.FUNCTION_ID_END_FAST,
    )
