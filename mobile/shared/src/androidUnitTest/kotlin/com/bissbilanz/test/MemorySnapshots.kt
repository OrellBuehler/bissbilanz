package com.bissbilanz.test

import com.bissbilanz.cache.SnapshotStore

class MemorySnapshots : SnapshotStore {
    val copies = linkedMapOf<String, String>()

    override suspend fun read(name: String): String? = copies[name]

    override suspend fun write(
        name: String,
        content: () -> String?,
    ) {
        content()?.let {
            copies.remove(name)
            copies[name] = it
        }
    }

    override suspend fun remove(name: String) {
        copies.remove(name)
    }

    override suspend fun keepNewest(
        prefix: String,
        count: Int,
    ) {
        copies.keys
            .filter { it.startsWith(prefix) }
            .dropLast(count)
            .forEach(copies::remove)
    }

    override suspend fun clear() = copies.clear()
}
