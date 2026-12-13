package com.bissbilanz.migration

import com.bissbilanz.storage.KeyValueStore

/**
 * The host of the server an account was moved away from without deleting it. The local data
 * downloaded from it is a copy of what that server still holds, so signing in there again and
 * merging would upload every row a second time. Set when such a move completes, cleared once a
 * sign-in has finished.
 */
class MovedFromServer(
    private val storage: KeyValueStore,
) {
    val host: String? get() = storage.load(KEY_HOST)

    fun set(host: String) {
        storage.save(KEY_HOST, host)
    }

    fun clear() {
        if (host != null) storage.delete(KEY_HOST)
    }

    private companion object {
        const val KEY_HOST = "moved_from_server_host"
    }
}
