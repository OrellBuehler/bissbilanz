package com.bissbilanz.cache

/**
 * Copies of what the server sent last, for reading without it: chats and AI tasks, which live on
 * the server and have no table here. Nothing but what is on screen depends on them.
 */
interface SnapshotStore {
    suspend fun read(name: String): String?

    /** Writes what [content] returns once it is this write's turn; null keeps what is there. */
    suspend fun write(
        name: String,
        content: () -> String?,
    )

    suspend fun remove(name: String)

    /** Keeps the [count] copies written last whose name starts with [prefix]. */
    suspend fun keepNewest(
        prefix: String,
        count: Int,
    )

    suspend fun clear()
}

/** Keeps nothing, for where there is no place for it. */
object NoSnapshots : SnapshotStore {
    override suspend fun read(name: String): String? = null

    override suspend fun write(
        name: String,
        content: () -> String?,
    ) = Unit

    override suspend fun remove(name: String) = Unit

    override suspend fun keepNewest(
        prefix: String,
        count: Int,
    ) = Unit

    override suspend fun clear() = Unit
}
