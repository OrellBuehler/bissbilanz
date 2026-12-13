package com.bissbilanz.android.ui.viewmodels

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.bissbilanz.ErrorReporter
import com.bissbilanz.auth.AuthManager
import com.bissbilanz.mode.AppMode
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.server.ServerCheckResult
import com.bissbilanz.server.ServerChecker
import com.bissbilanz.server.ServerConfig
import com.bissbilanz.server.ServerUrl
import com.bissbilanz.server.ServerUrlError
import com.bissbilanz.server.ServerUrlResult
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class ServerSheetState(
    val input: String = "",
    val inputError: ServerUrlError? = null,
    val checking: Boolean = false,
    val checkedUrl: String? = null,
    val result: ServerCheckResult? = null,
    val done: Boolean = false,
)

/**
 * The server sheet of the login screen and of Settings. The address may only change while no
 * sign-in is stored and no synced diary is on the device ([canChange]); a server is only taken
 * once its check has passed for exactly the address in the field.
 */
class ServerViewModel(
    private val serverConfig: ServerConfig,
    private val checker: ServerChecker,
    private val authManager: AuthManager,
    private val appModeManager: AppModeManager,
    private val errorReporter: ErrorReporter,
) : ViewModel() {
    private val _state = MutableStateFlow(ServerSheetState())
    val state: StateFlow<ServerSheetState> = _state.asStateFlow()

    private var checkJob: Job? = null

    val isCustom: Boolean get() = serverConfig.isCustom

    val defaultHost: String get() = ServerUrl.hostOf(serverConfig.defaultUrl)

    val canChange: Boolean get() = serverConfig.canChange && appModeManager.mode.value != AppMode.SYNCED

    fun open() {
        checkJob?.cancel()
        _state.value = ServerSheetState(input = if (serverConfig.isCustom) serverConfig.current else "")
    }

    fun onInputChange(text: String) {
        checkJob?.cancel()
        _state.value = ServerSheetState(input = text)
    }

    fun check() {
        val current = _state.value
        if (current.checking || !canChange) return
        val url =
            when (val parsed = ServerUrl.normalize(current.input, allowHttp = serverConfig.allowHttp)) {
                is ServerUrlResult.Accepted -> parsed.url
                is ServerUrlResult.Rejected -> {
                    _state.value = current.copy(inputError = parsed.error, result = null, checkedUrl = null)
                    return
                }
            }
        _state.value = current.copy(input = url, inputError = null, checking = true, result = null, checkedUrl = null)
        checkJob =
            viewModelScope.launch {
                val result =
                    try {
                        checker.check(url, requireMinimumVersion = url != serverConfig.defaultUrl)
                    } catch (e: Exception) {
                        if (e is CancellationException) throw e
                        errorReporter.captureException(e)
                        ServerCheckResult.Unreachable
                    }
                _state.value = _state.value.copy(checking = false, checkedUrl = url, result = result)
            }
    }

    fun useServer() {
        val current = _state.value
        val result = current.result as? ServerCheckResult.Usable ?: return
        if (!canChange || current.checkedUrl == null || current.checkedUrl != current.input) return
        serverConfig.use(current.checkedUrl)
        authManager.clearPendingLogin()
        _state.value = current.copy(done = true, input = current.checkedUrl, result = result)
    }

    fun useDefault() {
        if (!canChange) return
        serverConfig.useDefault()
        authManager.clearPendingLogin()
        _state.value = ServerSheetState(done = true)
    }
}
