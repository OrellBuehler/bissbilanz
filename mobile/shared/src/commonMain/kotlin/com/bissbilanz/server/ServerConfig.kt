package com.bissbilanz.server

import com.bissbilanz.storage.KeyValueStore
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The Bissbilanz server the app talks to. Without a stored choice it is [defaultUrl] exactly,
 * the official server the build was made for, and nothing is read or written beyond one lookup.
 * Everything that sends a request reads [current] when it sends it.
 *
 * A custom address is kept in [storage] (plain, so it follows a backup restore like the app mode)
 * and may only change while no sign-in is stored: a session and the diary cached from it belong to
 * the server that issued them.
 */
class ServerConfig(
    val defaultUrl: String,
    private val storage: KeyValueStore,
    val allowHttp: Boolean = false,
    private val tokensStored: () -> Boolean = { false },
) {
    private val _flow = MutableStateFlow(storedUrl() ?: defaultUrl)
    val flow: StateFlow<String> = _flow.asStateFlow()

    val current: String get() = _flow.value

    val isCustom: Boolean get() = current != defaultUrl

    val host: String get() = ServerUrl.hostOf(current)

    /** Whether the address may change now: only while signed out. */
    val canChange: Boolean get() = !tokensStored()

    /**
     * Checks [text] with [ServerUrl.normalize] and, when it is accepted, makes it the server. The
     * default server's own address clears the choice. Throws when a sign-in is stored.
     */
    fun use(text: String): ServerUrlResult {
        check(canChange) { "The server cannot change while signed in" }
        val result = ServerUrl.normalize(text, allowHttp)
        if (result is ServerUrlResult.Accepted) {
            if (result.url == defaultUrl) storage.delete(KEY_SERVER_URL) else storage.save(KEY_SERVER_URL, result.url)
            _flow.value = result.url
        }
        return result
    }

    fun useDefault() {
        check(canChange) { "The server cannot change while signed in" }
        storage.delete(KEY_SERVER_URL)
        _flow.value = defaultUrl
    }

    private fun storedUrl(): String? {
        val stored = storage.load(KEY_SERVER_URL) ?: return null
        return (ServerUrl.normalize(stored, allowHttp) as? ServerUrlResult.Accepted)?.url
    }

    private companion object {
        const val KEY_SERVER_URL = "server_url"
    }
}
