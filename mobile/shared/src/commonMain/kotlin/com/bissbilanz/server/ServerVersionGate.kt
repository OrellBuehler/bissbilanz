package com.bissbilanz.server

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Notices a custom server older than [MIN_SERVER_VERSION]. [refresh] asks `/api/health` of a
 * custom server only (the official server is never asked) and flags [tooOld] when the server
 * reports an older version; a server that does not answer, or answers something else, leaves the
 * flag as it was, so an offline phone keeps working.
 */
class ServerVersionGate(
    private val serverConfig: ServerConfig,
    private val checker: ServerChecker,
    private val minimumVersion: String = MIN_SERVER_VERSION,
) {
    private val _tooOld = MutableStateFlow<ServerCheckResult.TooOld?>(null)
    val tooOld: StateFlow<ServerCheckResult.TooOld?> = _tooOld.asStateFlow()

    suspend fun refresh() {
        if (!serverConfig.isCustom) {
            _tooOld.value = null
            return
        }
        val url = serverConfig.current
        val health = checker.health(url) as? ServerHealth.Healthy ?: return
        if (serverConfig.current != url) return
        _tooOld.value =
            if (serverVersionSupported(health.version, minimumVersion)) null else ServerCheckResult.TooOld(health.version, minimumVersion)
    }
}
