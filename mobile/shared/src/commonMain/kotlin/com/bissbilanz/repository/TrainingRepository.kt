package com.bissbilanz.repository

import app.cash.sqldelight.coroutines.asFlow
import app.cash.sqldelight.coroutines.mapToList
import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.generated.model.TrainingExercise
import com.bissbilanz.api.generated.model.TrainingSession
import com.bissbilanz.cache.BissbilanzDatabase
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.sync.SyncOperation
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.training.LastTime
import com.bissbilanz.training.TRAINING_SCHEMA_VERSION
import com.bissbilanz.training.TrainingKind
import com.bissbilanz.training.lastSetsOf
import com.bissbilanz.training.requestBody
import com.bissbilanz.userdata.UserDataDatabase
import com.bissbilanz.util.decodeOrNull
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.IO
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.withContext
import kotlinx.datetime.DatePeriod
import kotlinx.datetime.TimeZone
import kotlinx.datetime.minus
import kotlinx.datetime.todayIn
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlin.time.Clock
import kotlin.time.Duration.Companion.days
import kotlin.time.Instant

/**
 * Workouts and own exercises. A document is replaced as a whole under an id the client chose,
 * so there are no temp ids; the queue keeps only the newest write of each document. A written
 * document carries the version of this build, whatever the stored one said: by it a later server
 * knows which fields this build could not send, and keeps them.
 */
class TrainingRepository(
    private val api: BissbilanzApi,
    private val db: UserDataDatabase,
    private val cacheDb: BissbilanzDatabase,
    private val syncQueue: SyncQueue,
    private val json: Json,
    private val errorReporter: ErrorReporter,
    private val appModeManager: AppModeManager,
) {
    private val queries get() = db.userDataDatabaseQueries

    /** The number of the last write of every row changed since the app was started. */
    private val writes = MutableStateFlow(emptyMap<String, Int>())

    /** The rows being written right now, twice when two writes of one meet. */
    private val writing = MutableStateFlow(emptyList<String>())

    /** Newest first, a running workout included. */
    fun sessions(): Flow<List<TrainingSession>> =
        queries
            .selectTrainingSessions()
            .asFlow()
            .mapToList(Dispatchers.IO)
            .map { rows -> rows.mapNotNull { json.decodeOrNull<TrainingSession>(it.jsonData) } }

    /** The workouts of one day, the latest first. */
    fun sessionsOn(date: String): Flow<List<TrainingSession>> =
        queries
            .selectTrainingSessionsOn(date)
            .asFlow()
            .mapToList(Dispatchers.IO)
            .map { rows -> rows.mapNotNull { json.decodeOrNull<TrainingSession>(it.jsonData) } }

    suspend fun session(id: String): TrainingSession? =
        withContext(Dispatchers.IO) {
            queries
                .selectTraining(
                    TrainingKind.SESSION.key,
                    id,
                ).executeAsOneOrNull()
                ?.let { json.decodeOrNull<TrainingSession>(it.jsonData) }
        }

    fun exercises(): Flow<List<TrainingExercise>> =
        queries
            .selectTrainingByKind(TrainingKind.EXERCISE.key)
            .asFlow()
            .mapToList(Dispatchers.IO)
            .map { rows -> rows.mapNotNull { json.decodeOrNull<TrainingExercise>(it.jsonData) } }

    /**
     * All workouts the first time and once a week, the last [REFRESH_DAYS] days otherwise, and the
     * own exercises.
     * False when the server did not answer.
     */
    suspend fun refresh(): Boolean {
        if (appModeManager.isLocal) return true
        return try {
            val now = Clock.System.now()
            val read = cacheDb.bissbilanzDatabaseQueries.selectSyncMeta(SYNC_META).executeAsOneOrNull()
            val isRecent = read != null && now - Instant.parse(read) < HISTORY_INTERVAL
            val from =
                Clock.System
                    .todayIn(TimeZone.currentSystemDefault())
                    .minus(DatePeriod(days = REFRESH_DAYS))
                    .toString()
                    .takeIf { isRecent }
            val changed = changedFromNow()
            val sessions = api.getTrainingSessions(from)
            val exercises = api.getTrainingExercises()
            replaceRows(
                TrainingKind.SESSION,
                sessions.associate { it.id to it },
                changed,
                inWindow = { from == null || (it ?: "") >= from },
            ) { cache(it) }
            replaceRows(TrainingKind.EXERCISE, exercises.associate { it.id to it }, changed) { cache(it) }
            if (from == null) {
                withContext(Dispatchers.IO) { cacheDb.bissbilanzDatabaseQueries.upsertSyncMeta(SYNC_META, now.toString()) }
            }
            true
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
            false
        }
    }

    /** The queue still holds a change to this workout, one the server refused included. */
    suspend fun isUnsent(id: String): Boolean = syncQueue.all().any { it.operation.affectedId == id }

    /** Stores a workout and queues it as a whole; an older write of it still waiting is dropped. */
    suspend fun saveSession(session: TrainingSession) {
        val stored =
            session.copy(
                updatedAt = Clock.System.now().toString(),
                doc = session.doc.copy(schemaVersion = TRAINING_SCHEMA_VERSION),
            )
        write(session.id, SyncOperation.UpsertTraining(TrainingKind.SESSION, session.id, json.requestBody(stored))) { cache(stored) }
    }

    suspend fun deleteSession(id: String) {
        write(id, SyncOperation.DeleteTraining(TrainingKind.SESSION, id)) { queries.deleteTraining(TrainingKind.SESSION.key, id) }
    }

    suspend fun saveExercise(exercise: TrainingExercise) {
        val stored =
            exercise.copy(
                updatedAt = Clock.System.now().toString(),
                doc = exercise.doc.copy(schemaVersion = TRAINING_SCHEMA_VERSION),
            )
        write(exercise.id, SyncOperation.UpsertTraining(TrainingKind.EXERCISE, exercise.id, json.requestBody(stored))) { cache(stored) }
    }

    /** The done sets of the newest finished workout with this exercise. */
    suspend fun lastTime(
        exerciseId: String,
        exceptSessionId: String? = null,
    ): LastTime? =
        withContext(Dispatchers.IO) {
            queries
                .selectTrainingSessions()
                .executeAsList()
                .asSequence()
                .filter { it.id != exceptSessionId }
                .mapNotNull { json.decodeOrNull<TrainingSession>(it.jsonData)?.lastSetsOf(exerciseId) }
                .firstOrNull()
        }

    /** The body weight on a day: the newest entry up to it. */
    suspend fun bodyWeightOn(date: String): Double? =
        withContext(Dispatchers.IO) {
            queries
                .selectAllWeightEntries()
                .executeAsList()
                .filter { it.entryDate <= date }
                .maxWithOrNull(compareBy({ it.entryDate }, { it.loggedAt ?: "" }))
                ?.weightKg
        }

    private fun cache(session: TrainingSession) {
        queries.insertTraining(TrainingKind.SESSION.key, session.id, session.date, session.startedAt, json.encodeToString(session))
    }

    private fun cache(exercise: TrainingExercise) {
        queries.insertTraining(TrainingKind.EXERCISE.key, exercise.id, null, null, json.encodeToString(exercise))
    }

    /** Changes the row on this device, then queues the write. */
    private suspend fun write(
        id: String,
        operation: SyncOperation,
        change: () -> Unit,
    ) {
        writing.update { it + id }
        try {
            withContext(Dispatchers.IO) { change() }
            syncQueue.enqueueDocument(operation)
        } finally {
            writes.update { it + (id to (it.values.maxOrNull() ?: 0) + 1) }
            writing.update { it - id }
        }
    }

    /**
     * The rows a refresh that starts now may not touch: a write that was sent while the server
     * was asked has left the queue, but its answer does not have it yet, and one that is on its
     * way to the queue is in neither.
     */
    private suspend fun changedFromNow(): () -> Set<String> {
        val since = writes.value
        val queued = syncQueue.all().filter { it.failedAt == null }.mapNotNull { it.operation.affectedId }
        return { writing.value.toSet() + writes.value.filter { (id, write) -> write != since[id] }.keys + queued }
    }

    /**
     * Rows with a change that was not uploaded survive, the ones the server refused included:
     * the copy on this device may be the only one.
     */
    private suspend fun <T> replaceRows(
        kind: TrainingKind,
        server: Map<String, T>,
        changed: () -> Set<String>,
        inWindow: (date: String?) -> Boolean = { true },
        store: (T) -> Unit,
    ) {
        val queued =
            syncQueue
                .all()
                .filter { it.operation.affectedTable == kind.queueTable }
                .mapNotNull { it.operation.affectedId }
        withContext(Dispatchers.IO) {
            queries.transaction {
                val kept = changed() + queued
                queries
                    .selectTrainingByKind(kind.key)
                    .executeAsList()
                    .filter { it.id !in kept && it.id !in server && inWindow(it.date) }
                    .forEach { queries.deleteTraining(kind.key, it.id) }
                server.filterKeys { it !in kept }.values.forEach(store)
            }
        }
    }

    companion object {
        /** When all workouts were read last. */
        const val SYNC_META = "training"

        /** Between two reads of the whole history a refresh covers this many days. */
        private const val REFRESH_DAYS = 90

        /** So often the whole history is read again: an old workout can change on another device too. */
        private val HISTORY_INTERVAL = 7.days
    }
}
