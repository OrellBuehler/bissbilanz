package com.bissbilanz.repository

import app.cash.sqldelight.coroutines.asFlow
import app.cash.sqldelight.coroutines.mapToList
import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.generated.model.SleepCreate
import com.bissbilanz.api.generated.model.SleepEntry
import com.bissbilanz.api.generated.model.SleepFoodCorrelationEntry
import com.bissbilanz.api.generated.model.SleepUpdate
import com.bissbilanz.cache.BissbilanzDatabase
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.sync.SyncOperation
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.sync.rewriteQueuedCreate
import com.bissbilanz.userdata.UserDataDatabase
import com.bissbilanz.util.SleepField
import com.bissbilanz.util.decodeOrNull
import com.bissbilanz.util.isTempId
import com.bissbilanz.util.jsonKeys
import com.bissbilanz.util.newTempId
import com.bissbilanz.util.runHook
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.IO
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlin.time.Clock
import kotlin.time.Instant

class SleepRepository(
    private val api: BissbilanzApi,
    private val db: UserDataDatabase,
    private val cacheDb: BissbilanzDatabase,
    private val syncQueue: SyncQueue,
    private val json: Json,
    private val errorReporter: ErrorReporter,
    private val appModeManager: AppModeManager,
) {
    /**
     * Fired after every change to the cached nights, a server refresh included, with the days
     * whose night was edited or deleted (none for a new one, a rating or a note), for what
     * was written to Health Connect.
     */
    var onSleepChanged: (suspend (Set<String>) -> Unit)? = null

    fun entries(): Flow<List<SleepEntry>> =
        db.userDataDatabaseQueries
            .selectAllSleepEntries()
            .asFlow()
            .mapToList(Dispatchers.IO)
            .map { rows -> rows.mapNotNull { json.decodeOrNull<SleepEntry>(it.jsonData) } }

    suspend fun refresh(
        from: String? = null,
        to: String? = null,
    ) {
        if (appModeManager.isLocal) return
        try {
            val entries = api.getSleepEntries(from, to)
            val edited = cacheSleepEntries(entries, from, to)
            errorReporter.runHook { onSleepChanged?.invoke(edited) }
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
        }
    }

    suspend fun createEntry(entry: SleepCreate): SleepEntry {
        val temp = sleepCreateToEntry(entry)
        withContext(Dispatchers.IO) { cacheSleepEntry(temp) }
        syncQueue.enqueue(SyncOperation.CreateSleep(json.encodeToString(entry), localId = temp.id))
        errorReporter.runHook { onSleepChanged?.invoke(emptySet()) }
        return temp
    }

    /** The server id a temp id got once its create uploaded (see `EntryRepository.resolveId`). */
    suspend fun resolveId(id: String): String = if (id.isTempId()) syncQueue.resolveId(id) else id

    /**
     * [cleared] names the nullable fields the user emptied. [SleepUpdate] encodes both
     * "unchanged" and "cleared" as null, so without it a blanked bedtime/wake time/wake
     * ups/notes keeps its old value here and on the server. See `com.bissbilanz.util.PartialUpdate`.
     */
    suspend fun updateEntry(
        id: String,
        entry: SleepUpdate,
        cleared: Set<SleepField> = emptySet(),
    ): SleepEntry {
        @Suppress("NAME_SHADOWING")
        val id = resolveId(id)
        val cached = db.userDataDatabaseQueries.selectAllSleepEntries().executeAsList()
        val existing = cached.mapNotNull { json.decodeOrNull<SleepEntry>(it.jsonData) }.find { it.id == id }
        val result =
            if (existing != null) {
                val updated =
                    existing.copy(
                        durationMinutes = entry.durationMinutes ?: existing.durationMinutes,
                        quality = entry.quality ?: existing.quality,
                        entryDate = entry.entryDate ?: existing.entryDate,
                        bedtime = cleared.pick(SleepField.BEDTIME, entry.bedtime, existing.bedtime),
                        wakeTime = cleared.pick(SleepField.WAKE_TIME, entry.wakeTime, existing.wakeTime),
                        wakeUps = cleared.pick(SleepField.WAKE_UPS, entry.wakeUps, existing.wakeUps),
                        notes = cleared.pick(SleepField.NOTES, entry.notes, existing.notes),
                    )
                withContext(Dispatchers.IO) { cacheSleepEntry(updated) }
                updated
            } else {
                SleepEntry(
                    id = id,
                    userId = "",
                    entryDate = entry.entryDate ?: "",
                    durationMinutes = entry.durationMinutes ?: 0,
                    quality = entry.quality ?: 0.0,
                    bedtime = cleared.pick(SleepField.BEDTIME, entry.bedtime, null),
                    wakeTime = cleared.pick(SleepField.WAKE_TIME, entry.wakeTime, null),
                    wakeUps = cleared.pick(SleepField.WAKE_UPS, entry.wakeUps, null),
                    sleepLatencyMinutes = null,
                    deepSleepMinutes = null,
                    lightSleepMinutes = null,
                    remSleepMinutes = null,
                    source = null,
                    notes = cleared.pick(SleepField.NOTES, entry.notes, null),
                )
            }
        if (id.isTempId()) {
            // The create finished uploading meanwhile: the edit belongs to the server record,
            // and the temp row written above must not linger next to it.
            if (!coalesceQueuedCreate(id, entry, cleared)) {
                val uploadedId = resolveId(id)
                if (uploadedId != id) {
                    withContext(Dispatchers.IO) { db.userDataDatabaseQueries.deleteSleepEntry(id) }
                    return updateEntry(uploadedId, entry, cleared)
                }
            }
        } else {
            syncQueue.enqueue(SyncOperation.UpdateSleep(id, json.encodeToString(entry), cleared.jsonKeys()))
        }
        errorReporter.runHook { onSleepChanged?.invoke(existing?.let { editedDays(it, result) }.orEmpty()) }
        return result
    }

    /** The days an edit changes the night's times on: none for a rating or a note, both for a move. */
    private fun editedDays(
        old: SleepEntry,
        new: SleepEntry,
    ): Set<String> {
        // As instants: the server writes them differently than the app.
        fun times(entry: SleepEntry) = listOf(entry.bedtime, entry.wakeTime).map { time -> time?.let { Instant.parseOrNull(it) } }
        val isSame = times(old) == times(new) && old.entryDate == new.entryDate
        return if (isSame) emptySet() else setOf(old.entryDate, new.entryDate)
    }

    suspend fun deleteEntry(id: String) {
        @Suppress("NAME_SHADOWING")
        val id = resolveId(id)
        val day =
            withContext(Dispatchers.IO) {
                val queries = db.userDataDatabaseQueries
                val day =
                    queries
                        .selectAllSleepEntries()
                        .executeAsList()
                        .find { it.id == id }
                        ?.entryDate
                queries.deleteSleepEntry(id)
                day
            }
        if (id.isTempId()) {
            if (syncQueue.removeByAffected("sleep", id) == 0) {
                val uploadedId = resolveId(id)
                if (uploadedId != id) return deleteEntry(uploadedId)
            }
        } else {
            syncQueue.enqueue(SyncOperation.DeleteSleep(id))
        }
        errorReporter.runHook { onSleepChanged?.invoke(setOfNotNull(day)) }
    }

    /**
     * Rewrites the still-queued Create operation for a temp-id sleep entry so the
     * eventual upload carries the edited values. If the create has already been drained
     * (no queued op found), the update is skipped — the temp id is unknown server-side.
     */
    private suspend fun coalesceQueuedCreate(
        tempId: String,
        update: SleepUpdate,
        cleared: Set<SleepField>,
    ): Boolean =
        syncQueue.rewriteQueuedCreate("sleep", tempId) { op ->
            val create = op as? SyncOperation.CreateSleep ?: return@rewriteQueuedCreate null
            val body = json.decodeOrNull<SleepCreate>(create.body) ?: return@rewriteQueuedCreate null
            val merged =
                body.copy(
                    durationMinutes = update.durationMinutes ?: body.durationMinutes,
                    quality = update.quality ?: body.quality,
                    entryDate = update.entryDate ?: body.entryDate,
                    bedtime = cleared.pick(SleepField.BEDTIME, update.bedtime, body.bedtime),
                    wakeTime = cleared.pick(SleepField.WAKE_TIME, update.wakeTime, body.wakeTime),
                    wakeUps = cleared.pick(SleepField.WAKE_UPS, update.wakeUps, body.wakeUps),
                    notes = cleared.pick(SleepField.NOTES, update.notes, body.notes),
                )
            create.copy(body = json.encodeToString(merged))
        }

    /**
     * Returns a single sleep entry by [id]. Checks the local cache first; if not
     * present, performs a range refresh and looks again. Returns null when the
     * entry cannot be found on the server either.
     */
    suspend fun getEntry(id: String): SleepEntry? {
        findInCache(id)?.let { return it }
        refresh()
        return findInCache(id)
    }

    private fun findInCache(id: String): SleepEntry? =
        db.userDataDatabaseQueries
            .selectAllSleepEntries()
            .executeAsList()
            .asSequence()
            .mapNotNull { json.decodeOrNull<SleepEntry>(it.jsonData) }
            .firstOrNull { it.id == id }

    suspend fun getSleepFoodCorrelation(
        startDate: String,
        endDate: String,
    ): List<SleepFoodCorrelationEntry> {
        // Server-side analytics; the UI hides this in Local mode.
        if (appModeManager.isLocal) return emptyList()
        return try {
            api.getSleepFoodCorrelation(startDate, endDate)
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
            emptyList()
        }
    }

    private fun <T> Set<SleepField>.pick(
        field: SleepField,
        updated: T?,
        existing: T?,
    ): T? = if (field in this) null else updated ?: existing

    private fun cacheSleepEntry(entry: SleepEntry) {
        db.userDataDatabaseQueries.insertSleepEntry(
            id = entry.id,
            entryDate = entry.entryDate,
            durationMinutes = entry.durationMinutes.toLong(),
            quality = entry.quality.toLong(),
            loggedAt = entry.loggedAt,
            jsonData = json.encodeToString(entry),
        )
    }

    /** Returns the days that were edited or deleted elsewhere. */
    private suspend fun cacheSleepEntries(
        entries: List<SleepEntry>,
        from: String?,
        to: String?,
    ): Set<String> {
        // Rows with an un-uploaded write must survive: optimistic temp-id creates whose
        // upload is still queued, and rows carrying a queued update. A temp row that is
        // no longer pending was already swapped for its server record, so it goes.
        // Only the requested window is replaced; a ranged refresh must not truncate the
        // history outside it (the health import dedupes against that history and
        // would otherwise re-create those nights and hit 409 duplicates).
        val pendingIds = pendingSleepIds()
        val queries = db.userDataDatabaseQueries
        val replaced = mutableListOf<SleepEntry>()
        withContext(Dispatchers.IO) {
            queries.transaction {
                val rows =
                    queries
                        .selectAllSleepEntries()
                        .executeAsList()
                        .filter { it.id !in pendingIds }
                        .filter { (from == null || it.entryDate >= from) && (to == null || it.entryDate <= to) }
                rows.forEach { queries.deleteSleepEntry(it.id) }
                replaced += rows.mapNotNull { json.decodeOrNull<SleepEntry>(it.jsonData) }
                entries.forEach { entry -> if (entry.id !in pendingIds) cacheSleepEntry(entry) }
            }
            // SyncMeta lives in the cache database; written after the user-data commit.
            cacheDb.bissbilanzDatabaseQueries.upsertSyncMeta(
                entityType = "sleep",
                lastSyncedAt = Clock.System.now().toString(),
            )
        }
        val fetched = entries.associateBy { it.id }
        // A full list ends early: a night before it is not deleted on the server.
        val firstDay = if (entries.size < SERVER_LIST_LIMIT) "" else entries.minOf { it.entryDate }
        return replaced
            .flatMap { old ->
                fetched[old.id]?.let { editedDays(old, it) } ?: setOf(old.entryDate).filter { it >= firstDay }
            }.toSet()
    }

    /** Sleep-entry ids with an un-uploaded (queued or in-flight) sync operation. */
    private suspend fun pendingSleepIds(): Set<String> =
        syncQueue
            .all()
            .asSequence()
            .filter { it.operation.affectedTable == "sleep" }
            .mapNotNull { it.operation.affectedId }
            .toSet()

    private fun sleepCreateToEntry(entry: SleepCreate): SleepEntry =
        SleepEntry(
            id = newTempId(),
            userId = "",
            entryDate = entry.entryDate,
            durationMinutes = entry.durationMinutes,
            quality = entry.quality,
            bedtime = entry.bedtime,
            wakeTime = entry.wakeTime,
            wakeUps = entry.wakeUps,
            sleepLatencyMinutes = null,
            deepSleepMinutes = null,
            lightSleepMinutes = null,
            remSleepMinutes = null,
            source = null,
            notes = entry.notes,
            loggedAt = Clock.System.now().toString(),
            createdAt = Clock.System.now().toString(),
        )

    private companion object {
        /** How many nights the server returns at most when no range is asked for. */
        const val SERVER_LIST_LIMIT = 100
    }
}
