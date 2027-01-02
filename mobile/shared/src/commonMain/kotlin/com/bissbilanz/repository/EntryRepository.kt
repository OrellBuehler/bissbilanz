package com.bissbilanz.repository

import app.cash.sqldelight.coroutines.asFlow
import app.cash.sqldelight.coroutines.mapToList
import com.bissbilanz.ErrorReporter
import com.bissbilanz.analytics.eatenAtIfOn
import com.bissbilanz.analytics.eatenAtOnDate
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.generated.model.DayProperties
import com.bissbilanz.api.generated.model.DayPropertiesSet
import com.bissbilanz.api.generated.model.PlannedMeal
import com.bissbilanz.api.generated.model.RecipeDetail
import com.bissbilanz.cache.BissbilanzDatabase
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.model.*
import com.bissbilanz.sync.SyncOperation
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.sync.rewriteQueuedCreate
import com.bissbilanz.userdata.CachedDayProperties
import com.bissbilanz.userdata.UserDataDatabase
import com.bissbilanz.util.DayPropertiesField
import com.bissbilanz.util.EntryField
import com.bissbilanz.util.decodeOrNull
import com.bissbilanz.util.isTempId
import com.bissbilanz.util.jsonKeys
import com.bissbilanz.util.newTempId
import com.bissbilanz.util.runHook
import com.bissbilanz.util.withQuickValuesResolved
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.IO
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.datetime.TimeZone
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlin.time.Clock
import kotlin.time.Duration.Companion.seconds

/** One logged food or recipe: what, how much, on which day and when ([loggedAt], epoch millis). */
data class LoggedAmount(
    val id: String,
    val foodId: String?,
    val recipeId: String?,
    val servings: Double,
    val date: String,
    val loggedAt: Long?,
)

private val HISTORY_TIMEOUT = 4.seconds

class EntryRepository(
    private val api: BissbilanzApi,
    private val db: UserDataDatabase,
    private val cacheDb: BissbilanzDatabase,
    private val syncQueue: SyncQueue,
    private val json: Json,
    private val errorReporter: ErrorReporter,
    private val appModeManager: AppModeManager,
    private val clock: Clock = Clock.System,
) {
    private var currentDate: String? = null

    /**
     * Fired after an entry was logged, edited or deleted in the app, with the days that
     * changed: two when it moved to another one.
     */
    var onEntryChanged: (suspend (days: Set<String>) -> Unit)? = null

    /**
     * Fired after a server refresh replaced the cached day. Entries logged
     * outside this device (web, MCP, iOS) only arrive through refresh, so this
     * is where the Health Connect export catches them — [onEntryChanged] only
     * covers mutations made in the app itself.
     */
    var onEntriesRefreshed: (suspend (date: String) -> Unit)? = null

    /**
     * Fired only after [createEntry], never on update or delete — unlike
     * [onEntryChanged]. Android's tip system counts real food logs here to decide
     * when to nudge the user toward favorites and other shortcuts.
     */
    var onEntryCreated: (suspend () -> Unit)? = null

    /**
     * Fired after [setDayProperties] or [deleteDayProperties] changed a day's activity
     * calories locally, or [getDayProperties] cached a server value that changed them
     * (another device or the web saved activity for the day). They move the day's goal
     * when activity goal adjustment is on, so Android redraws the widgets and the watch
     * that show it. Water or notes edits don't fire it.
     */
    var onDayPropertiesChanged: (suspend (date: String) -> Unit)? = null

    /** The same for a day's water, whether it was logged here or arrived from the server. */
    var onWaterChanged: (suspend (date: String) -> Unit)? = null

    fun entriesByDate(date: String): Flow<List<Entry>> =
        db.userDataDatabaseQueries
            .selectEntriesByDate(date)
            .asFlow()
            .mapToList(Dispatchers.IO)
            .map { rows -> rows.mapNotNull { json.decodeOrNull<Entry>(it.jsonData) } }

    /**
     * The foods and recipes logged from [from] to [to], both included, on every day this device
     * has loaded: the columns alone, no entry is decoded.
     */
    fun loggedAmountsBetween(
        from: String,
        to: String,
    ): Flow<List<LoggedAmount>> =
        db.userDataDatabaseQueries
            .selectLoggedAmountsBetween(from, to, ::LoggedAmount)
            .asFlow()
            .mapToList(Dispatchers.IO)

    suspend fun entriesBetween(
        from: String,
        to: String,
    ): List<Entry> =
        withContext(Dispatchers.IO) {
            db.userDataDatabaseQueries
                .selectEntriesByDateRange(from, to)
                .executeAsList()
                .mapNotNull { json.decodeOrNull<Entry>(it.jsonData) }
        }

    /**
     * The diary of the range as the server has it, with what is still queued here; the cached
     * days alone in Local mode or when the server does not answer in time. Nothing is written.
     */
    suspend fun historyBetween(
        from: String,
        to: String,
    ): List<Entry> {
        val cached = entriesBetween(from, to)
        if (appModeManager.isLocal) return cached
        val fetched =
            try {
                withTimeoutOrNull(HISTORY_TIMEOUT) { api.getEntriesRange(from, to) }
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                errorReporter.captureException(e)
                null
            } ?: return cached
        val pendingIds = pendingEntryIds()
        return fetched.filterNot { it.id in pendingIds }.map { it.toEntry() } + cached.filter { it.id in pendingIds }
    }

    suspend fun entriesByDateOnce(date: String): List<Entry> =
        withContext(Dispatchers.IO) {
            db.userDataDatabaseQueries
                .selectEntriesByDate(date)
                .executeAsList()
                .mapNotNull { json.decodeOrNull<Entry>(it.jsonData) }
        }

    /** Every meal type used on or after [date], as stored — custom types included. */
    suspend fun mealTypesSince(date: String): List<String> =
        withContext(Dispatchers.IO) {
            db.userDataDatabaseQueries
                .selectMealTypesSince(date)
                .executeAsList()
        }

    /**
     * The cached diary days with entries of [foodIds] or [recipeIds], or of a cached recipe that
     * has one of [foodIds] as an ingredient: the days whose shown macros an edit of those changes.
     */
    suspend fun cachedDaysUsing(
        foodIds: Set<String>,
        recipeIds: Set<String>,
    ): Set<String> =
        withContext(Dispatchers.IO) {
            val queries = db.userDataDatabaseQueries
            val withFood =
                if (foodIds.isEmpty()) {
                    emptySet()
                } else {
                    queries
                        .selectAllRecipes()
                        .executeAsList()
                        .mapNotNull { json.decodeOrNull<RecipeDetail>(it.jsonData) }
                        .filter { recipe -> recipe.ingredients.any { it.foodId in foodIds } }
                        .mapTo(mutableSetOf()) { it.id }
                }
            val days = mutableSetOf<String>()
            foodIds.forEach { id -> queries.selectEntriesByFoodId(id).executeAsList().mapTo(days) { it.date } }
            (recipeIds + withFood).forEach { id -> queries.selectEntriesByRecipeId(id).executeAsList().mapTo(days) { it.date } }
            days
        }

    suspend fun refresh(date: String) {
        currentDate = date
        fetchDay(date)
    }

    suspend fun refreshWithoutViewing(date: String) = fetchDay(date)

    /** [refresh] without making [date] the viewed day. */
    private suspend fun fetchDay(date: String) {
        // In Local mode the cache is the primary store; there is nothing to refresh.
        if (appModeManager.isLocal) return
        val entries = api.getEntries(date)
        cacheEntries(date, entries)
        errorReporter.runHook { onEntriesRefreshed?.invoke(date) }
    }

    private val plannedLog = Mutex()

    private fun entryOfPlannedMeal(mealId: String): Entry? =
        db.userDataDatabaseQueries
            .selectEntryByPlannedMealId(mealId)
            .executeAsOneOrNull()
            ?.let { json.decodeOrNull<Entry>(it.jsonData) }

    suspend fun createEntry(
        entry: EntryCreate,
        food: Food? = null,
        recipe: Recipe? = null,
    ): Entry {
        // A food or recipe picked from a screen opened before its own create uploaded
        // still carries the temp id.
        val resolved =
            entry.copy(
                foodId = entry.foodId?.let { resolveId(it) },
                recipeId = entry.recipeId?.let { resolveId(it) },
                eatenAt = entry.eatenAt ?: eatenAtIfOn(entry.date, clock.now(), TimeZone.currentSystemDefault()),
            )
        val tempEntry = entryCreateToEntry(resolved, food, recipe)
        // A planned meal is logged once: a second tap gets the entry the first one made.
        val existing =
            plannedLog.withLock {
                withContext(Dispatchers.IO) {
                    resolved.plannedMealId?.let { entryOfPlannedMeal(it) }
                        ?: run {
                            cacheEntry(tempEntry)
                            resolved.plannedMealId?.let { setPlannedMealLogged(it, true) }
                            null
                        }
                }
            }
        if (existing != null) return existing
        syncQueue.enqueue(SyncOperation.CreateEntry(json.encodeToString(resolved), localId = tempEntry.id))
        errorReporter.runHook { onEntryChanged?.invoke(setOfNotNull(tempEntry.date)) }
        errorReporter.runHook { onEntryCreated?.invoke() }
        return tempEntry
    }

    /**
     * [cleared] names the fields the user deliberately emptied. The generated
     * [EntryUpdate] represents both "unchanged" and "cleared" as null, so without it a
     * cleared note/quick macro/nutrient map keeps its old value both here and on the
     * server. See `com.bissbilanz.util.PartialUpdate`.
     */
    suspend fun updateEntry(
        id: String,
        entry: EntryUpdate,
        cleared: Set<EntryField> = emptySet(),
    ): Entry {
        val currentId = resolveId(id)
        // Look the row up by id rather than by the viewed date: the shared
        // `currentDate` is reset to today by the post-sync refresh, so a date-based
        // lookup misses entries edited on any other day and silently drops the
        // optimistic write (the edit then only appears after a manual refresh).
        val existing =
            db.userDataDatabaseQueries
                .selectEntryById(currentId)
                .executeAsOneOrNull()
                ?.let { json.decodeOrNull<Entry>(it.jsonData) }
        val result =
            if (existing != null) {
                val updated = applyUpdate(existing, entry, cleared)
                withContext(Dispatchers.IO) { cacheEntry(updated) }
                updated
            } else {
                Entry(
                    id = currentId,
                    userId = "",
                    date = entry.date ?: currentDate ?: "",
                    mealType = entry.mealType ?: "",
                    servings = entry.servings ?: 1.0,
                )
            }
        if (currentId.isTempId()) {
            // The create finished uploading between the lookup and the rewrite: the edit
            // now belongs to the server record, and the temp row written above must not
            // linger next to it.
            if (!coalesceQueuedCreate(currentId, entry, cleared)) {
                val uploadedId = resolveId(currentId)
                if (uploadedId != currentId) {
                    withContext(Dispatchers.IO) { db.userDataDatabaseQueries.deleteEntry(currentId) }
                    return updateEntry(uploadedId, entry, cleared)
                }
            }
        } else {
            syncQueue.enqueue(SyncOperation.UpdateEntry(currentId, json.encodeToString(entry), cleared.jsonKeys()))
        }
        errorReporter.runHook { onEntryChanged?.invoke(existing?.let { setOfNotNull(it.date, result.date) }.orEmpty()) }
        return result
    }

    suspend fun deleteEntry(id: String) {
        val currentId = resolveId(id)
        val day =
            withContext(Dispatchers.IO) {
                val queries = db.userDataDatabaseQueries
                val row = queries.selectEntryById(currentId).executeAsOneOrNull()
                val mealId = row?.plannedMealId
                queries.deleteEntry(currentId)
                if (mealId != null && mealId !in queries.selectLoggedPlannedMealIds().executeAsList()) {
                    setPlannedMealLogged(mealId, false)
                }
                row?.date
            }
        if (currentId.isTempId()) {
            // Same race as in [updateEntry]: no queued create left means it just uploaded.
            if (syncQueue.removeByAffected("entries", currentId) == 0) {
                val uploadedId = resolveId(currentId)
                if (uploadedId != currentId) return deleteEntry(uploadedId)
            }
        } else {
            syncQueue.enqueue(SyncOperation.DeleteEntry(currentId))
        }
        errorReporter.runHook { onEntryChanged?.invoke(setOfNotNull(day)) }
    }

    /**
     * The id [id] is stored under now: a temp id whose create has uploaded maps to the
     * server id that replaced it. Callers holding an id from before the upload resolve
     * it here; [updateEntry] and [deleteEntry] already do.
     */
    suspend fun resolveId(id: String): String = if (id.isTempId()) syncQueue.resolveId(id) else id

    /**
     * Rewrites the still-queued Create operation for a temp-id entry so the eventual
     * upload carries the edited values. Returns false when no queued create was found.
     */
    private suspend fun coalesceQueuedCreate(
        tempId: String,
        update: EntryUpdate,
        cleared: Set<EntryField>,
    ): Boolean =
        syncQueue.rewriteQueuedCreate("entries", tempId) { op ->
            val create = op as? SyncOperation.CreateEntry ?: return@rewriteQueuedCreate null
            val body = json.decodeOrNull<EntryCreate>(create.body) ?: return@rewriteQueuedCreate null
            // A create body needs no explicit nulls: an omitted field is already
            // "no value", so nulling the merged property is the whole clear.
            val merged = applyUpdate(body, update, cleared)
            create.copy(body = json.encodeToString(merged))
        }

    /**
     * Cache-first day properties. In Local mode the cache is authoritative; in Synced
     * mode the API result is cached and the cache serves as offline fallback.
     */
    suspend fun getDayProperties(date: String): DayProperties? {
        if (appModeManager.isLocal) return cachedDayProperties(date)
        // A change still waiting to upload is newer than what the server holds; caching
        // the server copy would revert it on screen until the upload lands.
        if (syncQueue.findByAffected("day_properties", date).any { it.failedAt == null }) {
            return localDayProperties(date)
        }
        return try {
            val props = api.getDayProperties(date)
            val cached =
                withContext(Dispatchers.IO) {
                    val before = cachedDayProperties(date)
                    if (props != null) {
                        cacheDayProperties(props)
                    } else {
                        db.userDataDatabaseQueries.deleteDayProperties(date)
                    }
                    before
                }
            notifyDayPropertiesChanged(date, cached, props)
            props
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
            cachedDayProperties(date)
        }
    }

    /**
     * The cached day properties only, never the network. For widgets, the watch and
     * first paint: a slow connection must not hold them up for the HTTP timeout.
     */
    suspend fun localDayProperties(date: String): DayProperties? = withContext(Dispatchers.IO) { cachedDayProperties(date) }

    /** The cached day properties of a span by date, days without any left out. */
    suspend fun localDayProperties(
        startDate: String,
        endDate: String,
    ): Map<String, DayProperties> =
        withContext(Dispatchers.IO) {
            db.userDataDatabaseQueries
                .selectDayPropertiesByDateRange(startDate, endDate)
                .executeAsList()
                .associate { it.date to it.toDayProperties() }
        }

    /**
     * Brings the cached day properties of a span up to the server's, in one request. A day
     * whose own change still waits to upload keeps its cached copy. False when the server
     * could not be asked; true in Local mode, where the cache is all there is.
     */
    suspend fun refreshDayProperties(
        startDate: String,
        endDate: String,
    ): Boolean {
        if (appModeManager.isLocal) return true
        val fetched =
            try {
                api.getDayPropertiesRange(startDate, endDate)
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                errorReporter.captureException(e)
                return false
            }
        val pending = pendingDayPropertiesDates()
        val before = localDayProperties(startDate, endDate)
        val server = fetched.associateBy { it.date }
        val changed = (before.keys + server.keys).filter { it !in pending && before[it] != server[it] }
        withContext(Dispatchers.IO) {
            db.userDataDatabaseQueries.transaction {
                changed.forEach { date ->
                    server[date]?.let(::cacheDayProperties) ?: db.userDataDatabaseQueries.deleteDayProperties(date)
                }
            }
        }
        changed.forEach { notifyDayPropertiesChanged(it, before[it], server[it]) }
        return true
    }

    private suspend fun pendingDayPropertiesDates(): Set<String> =
        syncQueue
            .all()
            .filter { it.failedAt == null && it.operation.affectedTable == "day_properties" }
            .mapNotNull { it.operation.affectedId }
            .toSet()

    /**
     * PATCH-style: a parameter left `null` and not named in [cleared] keeps its
     * currently cached/stored value; a parameter named in [cleared] is cleared
     * regardless of the value passed for it. See `com.bissbilanz.util.PartialUpdate`.
     */
    suspend fun setDayProperties(
        date: String,
        isFastingDay: Boolean? = null,
        notes: String? = null,
        waterMl: Int? = null,
        activityCalories: Int? = null,
        activityCaloriesSource: DayProperties.ActivityCaloriesSource? = null,
        activityNote: String? = null,
        cleared: Set<DayPropertiesField> = emptySet(),
    ): DayProperties {
        val current = cachedDayProperties(date)
        // Mirrors the server default in setDayProperties (day-properties.ts) and the
        // web's applyDayPropertiesPatch: an explicit source wins, otherwise clearing
        // activityCalories clears its source too, and setting a value without an
        // explicit source means this was a manual edit.
        val resolvedSource =
            when {
                DayPropertiesField.ACTIVITY_CALORIES_SOURCE in cleared -> null
                activityCaloriesSource != null -> activityCaloriesSource
                DayPropertiesField.ACTIVITY_CALORIES in cleared -> null
                activityCalories != null -> DayProperties.ActivityCaloriesSource.manual
                else -> current?.activityCaloriesSource
            }
        val updated =
            (current ?: emptyDayProperties(date)).copy(
                isFastingDay = isFastingDay ?: current?.isFastingDay ?: false,
                notes = cleared.pick(DayPropertiesField.NOTES, notes, current?.notes),
                waterMl = cleared.pick(DayPropertiesField.WATER_ML, waterMl, current?.waterMl),
                activityCalories = cleared.pick(DayPropertiesField.ACTIVITY_CALORIES, activityCalories, current?.activityCalories),
                activityCaloriesSource = resolvedSource,
                activityNote = cleared.pick(DayPropertiesField.ACTIVITY_NOTE, activityNote, current?.activityNote),
            )
        withContext(Dispatchers.IO) { cacheDayProperties(updated) }
        if (!appModeManager.isLocal) {
            val wireSource = activityCaloriesSource?.let { toDayPropertiesSetSource(it) }
            val body =
                DayPropertiesSet(
                    date = date,
                    isFastingDay = isFastingDay,
                    notes = notes,
                    waterMl = waterMl,
                    activityCalories = activityCalories,
                    activityCaloriesSource = wireSource,
                    activityNote = activityNote,
                )
            syncQueue.enqueue(SyncOperation.SetDayProperties(date, json.encodeToString(body), cleared.jsonKeys()))
        }
        notifyDayPropertiesChanged(date, current, updated)
        return updated
    }

    suspend fun deleteDayProperties(date: String) {
        val current = cachedDayProperties(date)
        withContext(Dispatchers.IO) { db.userDataDatabaseQueries.deleteDayProperties(date) }
        if (!appModeManager.isLocal) {
            syncQueue.enqueue(SyncOperation.DeleteDayProperties(date))
        }
        notifyDayPropertiesChanged(date, current, null)
    }

    /** The save already happened; a failing listener must not turn it into an error. */
    private suspend fun notifyDayPropertiesChanged(
        date: String,
        before: DayProperties?,
        after: DayProperties?,
    ) {
        if (before?.activityCalories != after?.activityCalories) errorReporter.runHook { onDayPropertiesChanged?.invoke(date) }
        if (before?.waterMl != after?.waterMl) errorReporter.runHook { onWaterChanged?.invoke(date) }
    }

    private fun emptyDayProperties(date: String): DayProperties =
        DayProperties(
            date = date,
            isFastingDay = false,
            notes = null,
            waterMl = null,
            activityCalories = null,
            activityNote = null,
            activityCaloriesSource = null,
        )

    private fun cachedDayProperties(date: String): DayProperties? =
        db.userDataDatabaseQueries
            .selectDayProperties(date)
            .executeAsOneOrNull()
            ?.toDayProperties()

    private fun CachedDayProperties.toDayProperties(): DayProperties =
        DayProperties(
            date = date,
            isFastingDay = isFastingDay != 0L,
            notes = notes,
            waterMl = waterMl?.toInt(),
            activityCalories = activityCalories?.toInt(),
            activityCaloriesSource = parseActivityCaloriesSource(activityCaloriesSource),
            activityNote = activityNote,
        )

    private fun cacheDayProperties(props: DayProperties) {
        db.userDataDatabaseQueries.upsertDayProperties(
            date = props.date,
            isFastingDay = if (props.isFastingDay) 1L else 0L,
            notes = props.notes,
            waterMl = props.waterMl?.toLong(),
            activityCalories = props.activityCalories?.toLong(),
            activityCaloriesSource = props.activityCaloriesSource?.value,
            activityNote = props.activityNote,
        )
    }

    private fun parseActivityCaloriesSource(value: String?): DayProperties.ActivityCaloriesSource? =
        value?.let { stored -> DayProperties.ActivityCaloriesSource.entries.firstOrNull { it.value == stored } }

    /** [DayProperties.ActivityCaloriesSource] and [DayPropertiesSet.ActivityCaloriesSource] are
     * separately generated enums with identical entry names — this just carries the value across. */
    private fun toDayPropertiesSetSource(source: DayProperties.ActivityCaloriesSource): DayPropertiesSet.ActivityCaloriesSource {
        val target = DayPropertiesSet.ActivityCaloriesSource.entries.firstOrNull { it.value == source.value }
        return target ?: DayPropertiesSet.ActivityCaloriesSource.manual
    }

    /** The cache-side counterpart of the explicit null the request carries. */
    private fun <T> Set<DayPropertiesField>.pick(
        field: DayPropertiesField,
        updated: T?,
        existing: T?,
    ): T? = if (field in this) null else updated ?: existing

    suspend fun copyEntries(
        fromDate: String,
        toDate: String,
        timeZone: TimeZone = TimeZone.currentSystemDefault(),
    ): Int {
        // The source day may have been logged on the web or another device and never
        // opened here, so its cache can be empty or partial. Offline, copy what is cached;
        // with nothing cached either, the failure is the answer, not "nothing to copy".
        val refreshFailure =
            try {
                fetchDay(fromDate)
                null
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                e
            }
        val source = entriesByDateOnce(fromDate)
        if (refreshFailure != null) {
            if (source.isEmpty()) throw refreshFailure
            errorReporter.captureException(refreshFailure)
        }
        var count = 0
        for (entry in source) {
            createEntry(
                entry.toCreate(date = toDate, eatenAt = eatenAtOnDate(entry.eatenAt, toDate, timeZone)),
                food = entry.food,
                recipe = entry.recipe,
            )
            count++
        }
        return count
    }

    /** Logs a deleted [entry] again (undo after the delete already ran); it gets a new id. */
    suspend fun restoreEntry(entry: Entry): Entry =
        createEntry(
            entry.toCreate(date = entry.date, eatenAt = entry.eatenAt).copy(plannedMealId = entry.plannedMealId),
            food = entry.food,
            recipe = entry.recipe,
        )

    private fun Entry.toCreate(
        date: String,
        eatenAt: String?,
    ): EntryCreate =
        EntryCreate(
            mealType = mealType,
            servings = servings,
            date = date,
            foodId = foodId,
            recipeId = recipeId,
            notes = notes,
            quickName = quickName,
            quickCalories = quickCalories,
            quickProtein = quickProtein,
            quickCarbs = quickCarbs,
            quickFat = quickFat,
            quickFiber = quickFiber,
            quickNutrients = quickNutrients,
            eatenAt = eatenAt,
        )

    private fun setPlannedMealLogged(
        mealId: String,
        logged: Boolean,
    ) {
        val queries = db.userDataDatabaseQueries
        val meal =
            queries
                .selectPlannedMeal(mealId)
                .executeAsOneOrNull()
                ?.let { json.decodeOrNull<PlannedMeal>(it.jsonData) } ?: return
        queries.insertPlannedMeal(meal.id, meal.date, json.encodeToString(meal.copy(logged = logged)))
    }

    private fun cacheEntry(entry: Entry) {
        db.userDataDatabaseQueries.cacheEntryRow(entry, json)
    }

    private suspend fun cacheEntries(
        date: String,
        entries: List<Entry>,
    ) {
        // Local rows with un-uploaded writes must survive a server refresh. A forced
        // refresh right after an edit/create (the UI's onSaved handlers call it) races
        // the async sync-queue upload; without this guard the incoming — still stale —
        // server state overwrites the optimistic local change and reverts it in the UI
        // until the next manual refresh. Preserve temp-id creates and any entry id that
        // still has a queued (or in-flight) sync operation.
        val pendingIds = pendingEntryIds()
        val queries = db.userDataDatabaseQueries
        // Local rows to keep after wiping the day: optimistic temp-id creates whose
        // upload is still queued or in flight, and rows carrying a queued update (a
        // queued delete already removed its row, so it simply isn't present here).
        // `pendingIds` holds the temp id of every queued create, so a temp row that
        // isn't in it has no operation left to run: its create already uploaded (the
        // sync manager swapped the row for the server record) or was dead-lettered.
        // Keeping those would re-add the local copy of an entry the server list
        // already carries, duplicating it in the day log on every refresh.
        val preserved =
            queries
                .selectEntriesByDate(date)
                .executeAsList()
                .filter { it.id in pendingIds }
                .mapNotNull { json.decodeOrNull<Entry>(it.jsonData) }
        withContext(Dispatchers.IO) {
            queries.transaction {
                queries.deleteEntriesByDate(date)
                // Skip any server row whose id still has a queued local op: a queued
                // update is re-applied from `preserved` below, and a queued delete must
                // not be resurrected by the (still-present) server copy.
                entries.forEach { entry ->
                    if (entry.id !in pendingIds) cacheEntry(entry.copy(date = date))
                }
                preserved.forEach { cacheEntry(it) }
            }
            // SyncMeta lives in the cache database; written after the user-data commit.
            cacheDb.bissbilanzDatabaseQueries.upsertSyncMeta(
                entityType = "entries:$date",
                lastSyncedAt = Clock.System.now().toString(),
            )
        }
    }

    /** Entry ids with an un-uploaded (queued or in-flight) sync operation. */
    private suspend fun pendingEntryIds(): Set<String> =
        syncQueue
            .all()
            .asSequence()
            .filter { it.operation.affectedTable == "entries" }
            .mapNotNull { it.operation.affectedId }
            .toSet()

    private fun entryCreateToEntry(
        entry: EntryCreate,
        food: Food? = null,
        recipe: Recipe? = null,
    ): Entry =
        Entry(
            id = newTempId(),
            userId = "",
            foodId = entry.foodId,
            recipeId = entry.recipeId,
            plannedMealId = entry.plannedMealId,
            date = entry.date,
            mealType = entry.mealType,
            servings = entry.servings,
            notes = entry.notes,
            quickName = entry.quickName,
            quickCalories = entry.quickCalories,
            quickProtein = entry.quickProtein,
            quickCarbs = entry.quickCarbs,
            quickFat = entry.quickFat,
            quickFiber = entry.quickFiber,
            quickNutrients = entry.quickNutrients,
            eatenAt = entry.eatenAt,
            createdAt = clock.now().toString(),
            food = food,
            recipe = recipe,
        )

    private fun applyUpdate(
        existing: EntryCreate,
        update: EntryUpdate,
        cleared: Set<EntryField>,
    ): EntryCreate =
        existing.copy(
            foodId = update.foodId ?: existing.foodId,
            recipeId = update.recipeId ?: existing.recipeId,
            mealType = update.mealType ?: existing.mealType,
            servings = update.servings ?: existing.servings,
            date = update.date ?: existing.date,
            notes = cleared.pick(EntryField.NOTES, update.notes, existing.notes),
            quickName = cleared.pick(EntryField.QUICK_NAME, update.quickName, existing.quickName),
            quickCalories = cleared.pick(EntryField.QUICK_CALORIES, update.quickCalories, existing.quickCalories),
            quickProtein = cleared.pick(EntryField.QUICK_PROTEIN, update.quickProtein, existing.quickProtein),
            quickCarbs = cleared.pick(EntryField.QUICK_CARBS, update.quickCarbs, existing.quickCarbs),
            quickFat = cleared.pick(EntryField.QUICK_FAT, update.quickFat, existing.quickFat),
            quickFiber = cleared.pick(EntryField.QUICK_FIBER, update.quickFiber, existing.quickFiber),
            quickNutrients = cleared.pick(EntryField.QUICK_NUTRIENTS, update.quickNutrients, existing.quickNutrients),
            eatenAt = update.eatenAt ?: existing.eatenAt,
        )

    private fun applyUpdate(
        existing: Entry,
        update: EntryUpdate,
        cleared: Set<EntryField>,
    ): Entry =
        existing
            .copy(
                foodId = update.foodId ?: existing.foodId,
                recipeId = update.recipeId ?: existing.recipeId,
                mealType = update.mealType ?: existing.mealType,
                servings = update.servings ?: existing.servings,
                date = update.date ?: existing.date,
                notes = cleared.pick(EntryField.NOTES, update.notes, existing.notes),
                quickName = cleared.pick(EntryField.QUICK_NAME, update.quickName, existing.quickName),
                quickCalories = cleared.pick(EntryField.QUICK_CALORIES, update.quickCalories, existing.quickCalories),
                quickProtein = cleared.pick(EntryField.QUICK_PROTEIN, update.quickProtein, existing.quickProtein),
                quickCarbs = cleared.pick(EntryField.QUICK_CARBS, update.quickCarbs, existing.quickCarbs),
                quickFat = cleared.pick(EntryField.QUICK_FAT, update.quickFat, existing.quickFat),
                quickFiber = cleared.pick(EntryField.QUICK_FIBER, update.quickFiber, existing.quickFiber),
                quickNutrients = cleared.pick(EntryField.QUICK_NUTRIENTS, update.quickNutrients, existing.quickNutrients),
                eatenAt = update.eatenAt ?: existing.eatenAt,
            ).withQuickValuesResolved()

    /** The cache-side counterpart of the explicit null the request carries. */
    private fun <T> Set<EntryField>.pick(
        field: EntryField,
        updated: T?,
        existing: T?,
    ): T? = if (field in this) null else updated ?: existing
}
