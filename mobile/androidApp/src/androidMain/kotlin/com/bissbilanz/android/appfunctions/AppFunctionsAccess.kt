package com.bissbilanz.android.appfunctions

import android.content.Context
import android.content.SharedPreferences
import android.os.Build
import androidx.annotation.RequiresApi
import androidx.appfunctions.AppFunctionManager
import com.bissbilanz.ErrorReporter
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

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
 * Applies the switch to the platform: a disabled function is hidden from assistants and
 * refused by the system, and [BissbilanzAppFunctions] refuses it as well in case the
 * platform did not take the change (the index can still be building right after install).
 */
class AppFunctionsAccess(
    private val context: Context,
    private val errorReporter: ErrorReporter,
    private val scope: CoroutineScope,
) {
    val preferences = AppFunctionsPreferences(context)

    /** Whether this device runs App Functions at all: Android 16 or later, not a work profile. */
    val available: Boolean
        get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.BAKLAVA && AppFunctionManager.getInstance(context) != null

    fun setEnabled(enabled: Boolean) {
        preferences.enabled = enabled
        scope.launch { apply(enabled) }
    }

    /** At app start: the platform keeps the state, but a reinstall or a restored backup can lose a switched-off one. */
    fun reapply() {
        if (!preferences.enabled) scope.launch { apply(false) }
    }

    private suspend fun apply(enabled: Boolean) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.BAKLAVA) return
        val manager = AppFunctionManager.getInstance(context) ?: return
        val state = if (enabled) AppFunctionManager.APP_FUNCTION_STATE_DEFAULT else AppFunctionManager.APP_FUNCTION_STATE_DISABLED
        for (id in appFunctionIds()) {
            try {
                manager.setAppFunctionEnabled(id, state)
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                errorReporter.captureException(e)
            }
        }
    }
}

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
