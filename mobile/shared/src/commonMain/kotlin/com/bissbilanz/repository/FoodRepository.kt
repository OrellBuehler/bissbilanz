package com.bissbilanz.repository

import app.cash.sqldelight.coroutines.asFlow
import app.cash.sqldelight.coroutines.mapToList
import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.ApiException
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.OpenFoodFactsClient
import com.bissbilanz.api.OpenFoodFactsLookup
import com.bissbilanz.api.OpenFoodFactsSearch
import com.bissbilanz.api.generated.model.Food
import com.bissbilanz.api.generated.model.FoodBrandStat
import com.bissbilanz.api.generated.model.FoodCreate
import com.bissbilanz.api.generated.model.FoodDuplicateGroup
import com.bissbilanz.api.generated.model.FoodEnrichErrorResponse
import com.bissbilanz.api.generated.model.FoodEnrichmentStatusResponse
import com.bissbilanz.api.generated.model.FoodLabelStat
import com.bissbilanz.api.generated.model.FoodsListResponse
import com.bissbilanz.api.generated.model.OpenFoodFactsProduct
import com.bissbilanz.api.generated.model.OpenFoodFactsSearchResponse
import com.bissbilanz.api.generated.model.RecipeDetail
import com.bissbilanz.api.generated.model.Supplement
import com.bissbilanz.api.generated.model.SwissFoodProduct
import com.bissbilanz.cache.BissbilanzDatabase
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.model.Entry
import com.bissbilanz.sync.ConnectivityProvider
import com.bissbilanz.sync.SyncOperation
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.sync.rewriteQueuedCreate
import com.bissbilanz.userdata.CachedEntry
import com.bissbilanz.userdata.UserDataDatabase
import com.bissbilanz.util.RatingEdit
import com.bissbilanz.util.caseInsensitiveNamePattern
import com.bissbilanz.util.catalogLabels
import com.bissbilanz.util.changes
import com.bissbilanz.util.changesEntries
import com.bissbilanz.util.cleared
import com.bissbilanz.util.clearedFoodKeys
import com.bissbilanz.util.computeRecipePerServingMacros
import com.bissbilanz.util.decodeOrNull
import com.bissbilanz.util.isTempId
import com.bissbilanz.util.jsonKeys
import com.bissbilanz.util.mergeOpenFoodFactsOntoFood
import com.bissbilanz.util.newTempId
import com.bissbilanz.util.normalizeLabel
import com.bissbilanz.util.normalizeLabels
import com.bissbilanz.util.openFoodFactsProductToFoodCreate
import com.bissbilanz.util.runHook
import com.bissbilanz.util.sameContentAs
import com.bissbilanz.util.toFoodUpdate
import com.bissbilanz.util.withCurrentFood
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.IO
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.jsonObject
import kotlin.time.Clock
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlin.time.Instant

/**
 * Thrown by [FoodRepository.fetchDuplicateGroups] and [FoodRepository.mergeFoods] when
 * attempted offline or in Local mode. Both are inherently server-side computations (a
 * full-database duplicate scan; a merge that re-points every referencing row) with no
 * offline equivalent — unlike every other write in this repository there is nothing to
 * queue for later.
 */
class FoodMergeUnavailableException(
    message: String,
) : Exception(message)

/**
 * A page of the all-foods list. [fromCache] is set when the server could not be reached
 * and the page came from the local mirror instead, so a pager knows to restart against
 * the mirror rather than append a cached page to server pages.
 */
data class FoodsPage(
    val foods: List<Food>,
    val total: Int,
    val fromCache: Boolean = false,
)

class FoodRepository(
    private val api: BissbilanzApi,
    private val db: UserDataDatabase,
    private val cacheDb: BissbilanzDatabase,
    private val syncQueue: SyncQueue,
    private val json: Json,
    private val errorReporter: ErrorReporter,
    private val appModeManager: AppModeManager,
    private val openFoodFactsClient: OpenFoodFactsClient,
    private val connectivityProvider: ConnectivityProvider,
    private val ioDispatcher: kotlinx.coroutines.CoroutineDispatcher = Dispatchers.IO,
    private val clock: Clock = Clock.System,
) {
    var onFoodChanged: (suspend () -> Unit)? = null

    /**
     * Called with the `imageUrl` of a row that has just been deleted, so the
     * platform can drop its on-device copy. For a Local-mode `file://` image
     * that copy is the only one there is, so nothing else would ever remove it.
     */
    var onImageOrphaned: (suspend (String) -> Unit)? = null

    /**
     * Called with the days whose entries a food edit rewrote ([updateFood]), so Health
     * Connect and the day widgets follow them as they follow an entry edit.
     */
    var onEntriesRewritten: (suspend (dates: Set<String>) -> Unit)? = null

    /** Set by a 429 of our own server: it is not asked for Open Food Facts hits before then. */
    private var offSearchPausedUntil = Instant.DISTANT_PAST

    private val _recentFoods = MutableStateFlow<List<Food>>(emptyList())
    val recentFoods: StateFlow<List<Food>> = _recentFoods.asStateFlow()

    fun localBrandStats(): List<FoodBrandStat> =
        db.userDataDatabaseQueries
            .countFoodsPerBrand()
            .executeAsList()
            .map { FoodBrandStat(it.brand.orEmpty(), it.foodCount.toInt()) }
            .sortedBy { it.brand.lowercase() }

    fun localLabelStats(): List<FoodLabelStat> =
        db.userDataDatabaseQueries
            .countFoodsPerLabel()
            .executeAsList()
            .map { FoodLabelStat(it.label, it.foodCount.toInt()) }
            .sortedBy { it.label }

    fun favorites(): Flow<List<Food>> =
        db.userDataDatabaseQueries
            .selectFavorites()
            .asFlow()
            .mapToList(Dispatchers.IO)
            .map { rows -> rows.mapNotNull { json.decodeOrNull<Food>(it.jsonData) } }

    /** Every rated food, by name. */
    fun ratedFoods(): Flow<List<Food>> =
        db.userDataDatabaseQueries
            .selectRatedFoods()
            .asFlow()
            .mapToList(Dispatchers.IO)
            .map { rows -> rows.mapNotNull { json.decodeOrNull<Food>(it.jsonData) } }

    suspend fun fetchFoodsPaginated(
        limit: Int = 20,
        offset: Int = 0,
    ): FoodsListResponse {
        if (appModeManager.isLocal) return cachedFoodsPage(limit, offset)
        val response = api.getFoodsPaginated(limit, offset)
        val pendingIds = pendingFoodIds()
        withContext(ioDispatcher) { cacheFoods(response.foods.filter { it.id !in pendingIds }) }
        return response.copy(foods = withPendingChanges(response.foods))
    }

    /**
     * [fetchFoodsPaginated] for the all-foods list: when the server is unreachable (offline,
     * a timeout, a gateway error) the page comes from the local mirror, marked [FoodsPage.fromCache].
     * Any other failure (401, 500, a decoding error) is thrown, so the caller can say so.
     * [cacheOnly] reads the mirror without trying the server, for the pages after a fallback.
     */
    suspend fun fetchFoodsPage(
        limit: Int = 20,
        offset: Int = 0,
        cacheOnly: Boolean = false,
    ): FoodsPage {
        if (appModeManager.isLocal) return cachedFoodsPage(limit, offset).toPage(fromCache = false)
        if (cacheOnly) return cachedFoodsPage(limit, offset).toPage(fromCache = true)
        return try {
            fetchFoodsPaginated(limit, offset).toPage(fromCache = false)
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            if (!e.isConnectivityFailure()) throw e
            errorReporter.captureException(e)
            cachedFoodsPage(limit, offset).toPage(fromCache = true)
        }
    }

    private fun FoodsListResponse.toPage(fromCache: Boolean) = FoodsPage(foods, total, fromCache)

    private fun Throwable.isConnectivityFailure(): Boolean {
        if (!connectivityProvider.isOnline.value) return true
        var current: Throwable? = this
        while (current != null) {
            if (current is ApiException) return current.statusCode in UNREACHABLE_STATUSES
            if (current is kotlinx.io.IOException) return true
            current = current.cause
        }
        return false
    }

    private suspend fun cachedFoodsPage(
        limit: Int,
        offset: Int,
    ): FoodsListResponse =
        withContext(ioDispatcher) {
            val queries = db.userDataDatabaseQueries
            val page =
                queries
                    .selectFoodsPage(limit.toLong(), offset.toLong())
                    .executeAsList()
                    .mapNotNull { json.decodeOrNull<Food>(it.jsonData) }
            FoodsListResponse(foods = page, total = queries.countFoods().executeAsOne().toInt())
        }

    /**
     * Brings the local mirror up to date from the server's write-ordered change feed
     * (`GET /api/foods?modifiedSince=`), [pageSize] foods per request, following
     * `nextCursor` until it is null. The newest `serverModifiedAt` seen is stored as a
     * checkpoint after every page, so an interrupted first sync resumes where it stopped
     * and the next refresh asks only for what changed since, minus [DELTA_OVERLAP] to
     * cover commits that landed out of order; upserts are idempotent, so overlap is free.
     * Hard deletes (a duplicate merge, a delete on another device) are not in the feed,
     * so [pruneDeletedFoods] reconciles ids. A fetch cut off by [maxPages] never prunes.
     */
    suspend fun refreshFoods(
        pageSize: Int = DELTA_PAGE_SIZE,
        maxPages: Int = MAX_REFRESH_PAGES,
    ) {
        if (appModeManager.isLocal) return
        val checkpoint = readFoodsMeta(FOODS_CHECKPOINT_KEY)?.let { Instant.parse(it) }
        val since = (checkpoint?.minus(DELTA_OVERLAP) ?: Instant.fromEpochMilliseconds(0)).toString()
        var newest = checkpoint
        var cursor: String? = null
        var pages = 0
        var exhausted = false
        // A queued edit or delete is newer than anything the feed returns for that food.
        val pendingIds = pendingFoodIds()
        while (pages < maxPages) {
            pages++
            val page = api.getFoodsDelta(modifiedSince = if (cursor == null) since else null, after = cursor, limit = pageSize)
            val pageNewest = page.foods.mapNotNull { food -> food.serverModifiedAt?.let { Instant.parse(it) } }.maxOrNull()
            withContext(ioDispatcher) { cacheFoods(page.foods.filter { it.id !in pendingIds }) }
            if (pageNewest != null && (newest == null || pageNewest > newest)) {
                newest = pageNewest
                cacheDb.bissbilanzDatabaseQueries.upsertSyncMeta(FOODS_CHECKPOINT_KEY, pageNewest.toString())
            }
            cursor = page.nextCursor
            if (cursor == null) {
                exhausted = true
                break
            }
        }
        if (!exhausted) {
            errorReporter.captureException(
                IllegalStateException("refreshFoods hit the $maxPages page cap; cache upserted without pruning"),
            )
            return
        }
        pruneDeletedFoods()
    }

    private fun readFoodsMeta(key: String): String? = cacheDb.bissbilanzDatabaseQueries.selectSyncMeta(key).executeAsOneOrNull()

    /**
     * Removes cached foods the server no longer has, by id diff against `/api/foods/ids`
     * (foods are hard-deleted, so the change feed cannot say so). The id list is large,
     * so it runs when it was never done, once a day, or when the server's food count
     * differs from the mirror's. A temp id (not yet uploaded), an id with a queued sync
     * op and a bulk-imported food still waiting for its upload are never removed.
     */
    private suspend fun pruneDeletedFoods() {
        val now = Clock.System.now()
        val lastPrune = readFoodsMeta(FOODS_PRUNE_KEY)?.let { Instant.parse(it) }
        val queries = db.userDataDatabaseQueries
        val stale = lastPrune == null || now - lastPrune >= PRUNE_INTERVAL
        if (!stale) {
            val serverTotal = api.getFoodsPaginated(1, 0).total
            val localSynced =
                withContext(ioDispatcher) {
                    val unsynced = queries.selectBulkJobFoodIds().executeAsList().toHashSet()
                    queries.selectAllFoodIds().executeAsList().count { !it.isTempId() && it !in unsynced }
                }
            if (serverTotal == localSynced) return
        }
        val serverIds = api.getFoodIds().toHashSet()
        val protectedIds = pendingFoodIds() + withContext(ioDispatcher) { queries.selectBulkJobFoodIds().executeAsList() }
        withContext(ioDispatcher) {
            queries.transaction {
                queries
                    .selectAllFoodIds()
                    .executeAsList()
                    .filter { it !in serverIds && it !in protectedIds && !it.isTempId() }
                    .forEach { id ->
                        queries.deleteFoodLabels(id)
                        queries.deleteFood(id)
                    }
            }
        }
        cacheDb.bissbilanzDatabaseQueries.upsertSyncMeta(FOODS_PRUNE_KEY, now.toString())
    }

    /**
     * A food imported in bulk that the server does not have yet: like a `temp_` food it is
     * edited and deleted on this device only, and the upload carries whatever the row says
     * by the time it is sent.
     */
    private suspend fun isLocalOnly(id: String): Boolean =
        id.isTempId() ||
            withContext(ioDispatcher) {
                db.userDataDatabaseQueries
                    .selectBulkJob(id)
                    .executeAsOneOrNull()
                    ?.state == "pending"
            }

    /** Un-uploaded (queued or in-flight) sync operations on foods, oldest first. */
    private suspend fun pendingFoodOps(): List<SyncOperation> =
        syncQueue
            .all()
            .map { it.operation }
            .filter { it.affectedTable == "foods" }

    /** Food ids with an un-uploaded (queued or in-flight) sync operation. */
    private suspend fun pendingFoodIds(): Set<String> = pendingFoodOps().mapNotNull { it.affectedId }.toSet()

    /**
     * Server foods with this device's not-yet-uploaded changes applied: a queued delete
     * drops the food, a queued edit shows the local copy, and a queued favorite toggle
     * wins over the server's flag (it is newer, even for a food that is not cached).
     */
    private suspend fun withPendingChanges(foods: List<Food>): List<Food> {
        val ops = pendingFoodOps()
        if (ops.isEmpty()) return foods
        val deleted = ops.filterIsInstance<SyncOperation.DeleteFood>().map { it.id }.toSet()
        val favorites = ops.filterIsInstance<SyncOperation.ToggleFavorite>().associate { it.id to it.isFavorite }
        val pending = ops.mapNotNull { it.affectedId }.toSet()
        return foods.mapNotNull { food ->
            when (food.id) {
                in deleted -> null
                in pending -> {
                    val local = getFoodCached(food.id) ?: food
                    favorites[food.id]?.let { local.copy(isFavorite = it) } ?: local
                }
                else -> food
            }
        }
    }

    suspend fun refreshFavorites() {
        if (appModeManager.isLocal) return
        val favs = api.getFavorites()
        // Same as RecipeRepository.refresh: a favorite toggle still in the sync queue
        // is newer than the server's list, which would otherwise undo it locally.
        val pendingIds = pendingFoodIds()
        withContext(ioDispatcher) { favs.filter { it.id !in pendingIds }.forEach { cacheFood(it) } }
    }

    /**
     * Recently logged foods read straight from the local entry log, most recent
     * first. Unlike [recentFoods] this needs nothing loaded first, so it holds in
     * a process started in the background — the watch's message service — and
     * already includes an entry written a moment ago.
     */
    suspend fun localRecentFoods(limit: Int): List<Food> =
        withContext(ioDispatcher) {
            if (!entryLogTimesBackfilled) {
                backfillEntryLogTimes()
                entryLogTimesBackfilled = true
            }
            db.userDataDatabaseQueries
                .selectRecentFoods(limit.toLong())
                .executeAsList()
                .mapNotNull { json.decodeOrNull<Food>(it.jsonData) }
        }

    private var entryLogTimesBackfilled = false

    /**
     * Entries cached before `CachedEntry.loggedAt` existed (user-data migration 8) take it
     * from their stored JSON, so the recents order holds for them as well. A rewrite of the
     * row sets it anyway, but nothing rewrites an old day in Local mode.
     */
    private fun backfillEntryLogTimes() {
        val queries = db.userDataDatabaseQueries
        val rows = queries.selectEntriesWithoutLoggedAt().executeAsList()
        if (rows.isEmpty()) return
        queries.transaction {
            for (row in rows) {
                val loggedAt = json.decodeOrNull<Entry>(row.jsonData)?.loggedAtMillis() ?: continue
                queries.updateEntryLoggedAt(loggedAt, row.id)
            }
        }
    }

    suspend fun refreshRecentFoods(limit: Int = 20) {
        if (appModeManager.isLocal) {
            // Derive recents from the local entry log so the add-food flow still works.
            _recentFoods.value = localRecentFoods(limit)
            return
        }
        val recents =
            api.getRecentFoods(limit).map { recent ->
                Food(
                    id = recent.id,
                    userId = recent.userId,
                    name = recent.name,
                    brand = recent.brand,
                    servingSize = recent.servingSize,
                    servingUnit = Food.ServingUnit.valueOf(recent.servingUnit.name),
                    calories = recent.calories,
                    protein = recent.protein,
                    carbs = recent.carbs,
                    fat = recent.fat,
                    fiber = recent.fiber,
                    barcode = recent.barcode,
                    isFavorite = recent.isFavorite,
                    nutriScore = null,
                    novaGroup = null,
                    additives = null,
                    ingredientsText = null,
                    imageUrl = recent.imageUrl,
                    rating = recent.rating,
                    ratingNote = recent.ratingNote,
                )
            }
        _recentFoods.value = withPendingChanges(recents)
    }

    suspend fun getFood(id: String): Food {
        // A screen opened on a just-created food (a scanned product) still holds its temp id.
        @Suppress("NAME_SHADOWING")
        val id = resolveId(id)
        // The server has never heard of a temp id.
        if (appModeManager.isLocal || id.isTempId()) {
            return getFoodCached(id) ?: throw IllegalStateException("Food $id not found in local database")
        }
        return try {
            storeServerFood(api.getFood(id))
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
            val cached = db.userDataDatabaseQueries.selectFoodById(id).executeAsOneOrNull()
            cached?.let { json.decodeOrNull<Food>(it.jsonData) } ?: throw e
        }
    }

    /** The server id a temp-id food got once its create uploaded (see `EntryRepository.resolveId`). */
    suspend fun resolveId(id: String): String = if (id.isTempId()) syncQueue.resolveId(id) else id

    fun getFoodCached(id: String): Food? {
        val cached = db.userDataDatabaseQueries.selectFoodById(id).executeAsOneOrNull()
        return cached?.let { json.decodeOrNull<Food>(it.jsonData) }
    }

    suspend fun allCachedFoods(): List<Food> =
        withContext(ioDispatcher) {
            db.userDataDatabaseQueries
                .selectAllFoods()
                .executeAsList()
                .mapNotNull { json.decodeOrNull<Food>(it.jsonData) }
        }

    /** The cached foods among [ids]; ids the mirror does not hold are left out. */
    suspend fun cachedFoods(ids: Collection<String>): List<Food> =
        withContext(ioDispatcher) {
            ids.distinct().chunked(FOOD_ID_CHUNK).flatMap { chunk ->
                db.userDataDatabaseQueries
                    .selectFoodsByIds(chunk)
                    .executeAsList()
                    .mapNotNull { json.decodeOrNull<Food>(it.jsonData) }
            }
        }

    /**
     * Local-only name resolution for the Assistant / shortcut logging fallback,
     * which has to resolve offline and instantly: an exact (case-insensitive) match
     * first, then the best prefix match, then the best substring match among the
     * user's own foods.
     */
    fun resolveByName(query: String): Food? {
        val trimmed = query.trim()
        if (trimmed.isEmpty()) return null
        val names = db.userDataDatabaseQueries.selectFoodNames().executeAsList()
        val match =
            names.firstOrNull { it.name.equals(trimmed, ignoreCase = true) }
                ?: names.firstOrNull { it.name.startsWith(trimmed, ignoreCase = true) }
                ?: names.firstOrNull { it.name.contains(trimmed, ignoreCase = true) }
        return match?.let { getFoodCached(it.id) }
    }

    suspend fun createFood(food: FoodCreate): Food {
        val tempFood = foodCreateToFood(food)
        withContext(ioDispatcher) { cacheFood(tempFood) }
        syncQueue.enqueue(SyncOperation.CreateFood(json.encodeToString(food), localId = tempFood.id))
        errorReporter.runHook { onFoodChanged?.invoke() }
        return tempFood
    }

    /**
     * Saves an edit form. [before] is the food the form was filled from: a field it held
     * that [food] leaves empty is cleared. The cache at save time is not used for that,
     * because a refresh while the form was open can have added a value the user never saw.
     */
    suspend fun updateFood(
        id: String,
        food: FoodCreate,
        before: Food? = null,
    ): Food {
        @Suppress("NAME_SHADOWING")
        val id = resolveId(id)
        val bulkPending = !id.isTempId() && isLocalOnly(id)
        val cleared = before?.let { json.clearedFoodKeys(it, food) }.orEmpty()
        val body = json.encodeToString(food)
        val cached = getFoodCached(id)
        val tempFood = cached?.withQueuedEdit(body, cleared) ?: mergeEditOntoCached(foodCreateToFood(food, id), cached)
        withContext(ioDispatcher) { cacheFood(tempFood) }
        if (id.isTempId()) {
            coalesceQueuedCreate(id, json.encodeToJsonElement(food).jsonObject, cleared)
        } else if (!bulkPending) {
            syncQueue.enqueue(SyncOperation.UpdateFood(id, body, cleared))
        }
        val rewrittenDates =
            if (cached == null || cached.changesEntries(tempFood)) {
                withContext(ioDispatcher) { showOnEntries(tempFood) }
            } else {
                emptySet()
            }
        errorReporter.runHook { onFoodChanged?.invoke() }
        if (rewrittenDates.isNotEmpty()) errorReporter.runHook { onEntriesRewritten?.invoke(rewrittenDates) }
        return tempFood
    }

    /**
     * Flips the favorite flag and queues a partial PATCH, returning the updated
     * food when there was a cached copy to update.
     * Deliberately not routed through [updateFood]: that uploads a full
     * [FoodCreate], which would rewrite every nutrient from whatever the cache
     * happened to hold. For a temp-id food the queued create is rewritten instead.
     */
    suspend fun toggleFavorite(
        id: String,
        isFavorite: Boolean,
    ): Food? {
        @Suppress("NAME_SHADOWING")
        val id = resolveId(id)
        // A food shown from a server search need not be cached locally; the flag
        // still has to reach the server, so only the local mirror is conditional.
        val updated = getFoodCached(id)?.copy(isFavorite = isFavorite)?.also { withContext(ioDispatcher) { cacheFood(it) } }
        if (id.isTempId()) {
            syncQueue.rewriteQueuedCreate("foods", id) { op ->
                val create = op as? SyncOperation.CreateFood ?: return@rewriteQueuedCreate null
                val body = json.decodeOrNull<FoodCreate>(create.body) ?: return@rewriteQueuedCreate null
                create.copy(body = json.encodeToString(body.copy(isFavorite = isFavorite)))
            }
        } else if (!isLocalOnly(id)) {
            syncQueue.enqueue(SyncOperation.ToggleFavorite(id, isFavorite))
        }
        _recentFoods.value = _recentFoods.value.map { if (it.id == id) it.copy(isFavorite = isFavorite) else it }
        errorReporter.runHook { onFoodChanged?.invoke() }
        return updated
    }

    /**
     * Saves the user's stars or note, and nothing else, for the reason [toggleFavorite] gives.
     * Returns the updated food when there was a cached copy to update.
     */
    suspend fun rateFood(
        id: String,
        edit: RatingEdit,
    ): Food? {
        @Suppress("NAME_SHADOWING")
        val id = resolveId(id)
        val body = json.encodeToString(edit.toFoodUpdate())
        val cleared = edit.cleared().jsonKeys()
        val updated =
            getFoodCached(id)?.withQueuedEdit(body, cleared)?.also { withContext(ioDispatcher) { cacheFood(it) } }
        if (id.isTempId()) {
            json.decodeOrNull<JsonObject>(body)?.let { coalesceQueuedCreate(id, it, cleared) }
        } else if (!isLocalOnly(id)) {
            syncQueue.enqueue(SyncOperation.PatchFood(id, body, cleared))
        }
        if (updated != null) {
            _recentFoods.value =
                _recentFoods.value.map {
                    if (it.id == id) it.copy(rating = updated.rating, ratingNote = updated.ratingNote) else it
                }
        }
        errorReporter.runHook { onFoodChanged?.invoke() }
        return updated
    }

    /**
     * Attaches or removes a food's image, as a partial PATCH — the same reasoning
     * as [toggleFavorite]: a full [FoodCreate] body would rewrite every nutrient
     * from whatever the cache happens to hold. The previous image is evicted from
     * the device once it can no longer be referenced.
     */
    suspend fun setImage(
        id: String,
        imageUrl: String?,
    ): Food? {
        @Suppress("NAME_SHADOWING")
        val id = resolveId(id)
        val previous = getFoodCached(id)
        val updated = previous?.copy(imageUrl = imageUrl)?.also { withContext(ioDispatcher) { cacheFood(it) } }
        if (id.isTempId()) {
            syncQueue.rewriteQueuedCreate("foods", id) { op ->
                val create = op as? SyncOperation.CreateFood ?: return@rewriteQueuedCreate null
                val body = json.decodeOrNull<FoodCreate>(create.body) ?: return@rewriteQueuedCreate null
                create.copy(body = json.encodeToString(body.copy(imageUrl = imageUrl)))
            }
        } else if (!isLocalOnly(id)) {
            syncQueue.enqueue(SyncOperation.SetFoodImage(id, imageUrl))
        }
        previous?.imageUrl?.takeIf { it != imageUrl }?.let { errorReporter.runHook { onImageOrphaned?.invoke(it) } }
        errorReporter.runHook { onFoodChanged?.invoke() }
        return updated
    }

    /**
     * Replaces the food's labels — the English nouns search matches against.
     * Optimistic like every other edit: the cache (and its label index) is
     * updated first, then the write is queued. Labels never ride on a food body,
     * so a temp-id food gets its own queued op; the temp-id remap on the create's
     * response points it at the server id before it is sent.
     */
    suspend fun setLabels(
        id: String,
        labels: List<String>,
    ): Food? {
        @Suppress("NAME_SHADOWING")
        val id = resolveId(id)
        val normalized = normalizeLabels(labels).sorted()
        val updated = getFoodCached(id)?.copy(labels = normalized)?.also { withContext(ioDispatcher) { cacheFood(it) } }
        if (!isLocalOnly(id) || id.isTempId()) syncQueue.enqueue(SyncOperation.SetFoodLabels(id, labels))
        errorReporter.runHook { onFoodChanged?.invoke() }
        return updated
    }

    suspend fun deleteFood(id: String) {
        @Suppress("NAME_SHADOWING")
        val id = resolveId(id)
        val imageUrl = getFoodCached(id)?.imageUrl
        withContext(ioDispatcher) {
            db.userDataDatabaseQueries.deleteFoodLabels(id)
            db.userDataDatabaseQueries.deleteFood(id)
        }
        if (id.isTempId()) {
            syncQueue.removeByAffected("foods", id)
        } else if (isLocalOnly(id)) {
            withContext(ioDispatcher) { db.userDataDatabaseQueries.deleteBulkJob(id) }
        } else {
            syncQueue.enqueue(SyncOperation.DeleteFood(id))
        }
        errorReporter.runHook { onFoodChanged?.invoke() }
        imageUrl?.let { errorReporter.runHook { onImageOrphaned?.invoke(it) } }
    }

    /**
     * Asks first instead of deleting-then-hoping: [deleteFood] always deletes locally and
     * queues the server delete, which — if the food still has diary entries or is used by
     * a recipe — used to dead-letter on the resulting 409 and reappear on the next refresh,
     * with no indication to the user why. In Local mode (or a not-yet-uploaded temp id)
     * there is no server to ask, so entries, recipes and supplements referencing it are
     * read from the local cache instead, with the same rules as the server.
     */
    suspend fun deleteFoodChecked(id: String): DeleteOutcome {
        @Suppress("NAME_SHADOWING")
        val id = resolveId(id)
        if (appModeManager.isLocal || isLocalOnly(id)) {
            val blocked = localFoodUsage(id).toBlocked(id)
            if (blocked != null) return blocked
            deleteFood(id)
            return DeleteOutcome.Deleted
        }
        return try {
            api.deleteFood(id)
            val imageUrl = getFoodCached(id)?.imageUrl
            withContext(ioDispatcher) {
                db.userDataDatabaseQueries.deleteFoodLabels(id)
                db.userDataDatabaseQueries.deleteFood(id)
            }
            syncQueue.removeByAffected("foods", id)
            errorReporter.runHook { onFoodChanged?.invoke() }
            imageUrl?.let { errorReporter.runHook { onImageOrphaned?.invoke(it) } }
            DeleteOutcome.Deleted
        } catch (e: ApiException) {
            if (e.statusCode == 409) {
                val conflict = e.responseBody?.let { json.decodeOrNull<DeleteConflictBody>(it) }
                conflict?.toBlocked() ?: DeleteOutcome.Blocked(0)
            } else {
                deleteFood(id)
                DeleteOutcome.Deleted
            }
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
            deleteFood(id)
            DeleteOutcome.Deleted
        }
    }

    /**
     * Deletes a food the user already confirmed via a [DeleteOutcome.Blocked] prompt.
     * Refused with [IllegalStateException] when [DeleteOutcome.Blocked.forceUnavailable]
     * applies — the prompt must not offer it, and the server refuses it too.
     */
    suspend fun forceDeleteFood(id: String) {
        @Suppress("NAME_SHADOWING")
        val id = resolveId(id)
        if (appModeManager.isLocal || isLocalOnly(id)) {
            check(localFoodUsage(id).toBlocked(id)?.forceUnavailable != true) { "Food $id cannot be force-deleted" }
            if (appModeManager.isLocal) removeFoodFromLocalRecipes(id)
            deleteFood(id)
            return
        }
        val imageUrl = getFoodCached(id)?.imageUrl
        withContext(ioDispatcher) {
            db.userDataDatabaseQueries.deleteFoodLabels(id)
            db.userDataDatabaseQueries.deleteFood(id)
        }
        try {
            api.deleteFood(id, force = true)
            syncQueue.removeByAffected("foods", id)
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
            syncQueue.enqueue(SyncOperation.DeleteFood(id, force = true))
        }
        errorReporter.runHook { onFoodChanged?.invoke() }
        imageUrl?.let { errorReporter.runHook { onImageOrphaned?.invoke(it) } }
    }

    /**
     * The diary entries, recipes and supplements that use this food, so a blocked delete
     * can point the user at what to change. Local mode (or a not-yet-uploaded temp id)
     * reads the local cache instead of asking the server.
     */
    suspend fun whereUsed(id: String): WhereUsed {
        @Suppress("NAME_SHADOWING")
        val id = resolveId(id)
        if (appModeManager.isLocal || isLocalOnly(id)) {
            val usage = localFoodUsage(id)
            return WhereUsed(
                entries = usage.entries.toWhereUsedEntries(json).take(WHERE_USED_ENTRY_LIMIT),
                totalEntries = usage.entries.size,
                recipes =
                    usage.recipes
                        .map { WhereUsedRef(it.id, it.name, isLastIngredient = it.ingredients.all { ing -> ing.foodId == id }) }
                        .sortedBy { it.name.lowercase() },
                supplements = usage.supplements.map { WhereUsedRef(it.id, it.name) }.sortedBy { it.name.lowercase() },
            )
        }
        return api.getFoodUsage(id).toWhereUsed()
    }

    private class LocalFoodUsage(
        val entries: List<CachedEntry>,
        val recipes: List<RecipeDetail>,
        val supplements: List<Supplement>,
    ) {
        /** Mirrors the server's `deleteFood` rules; null when nothing references the food. */
        fun toBlocked(foodId: String): DeleteOutcome.Blocked? {
            if (entries.isEmpty() && recipes.isEmpty() && supplements.isEmpty()) return null
            return DeleteOutcome.Blocked(
                entryCount = entries.size,
                ingredientCount = recipes.sumOf { recipe -> recipe.ingredients.count { it.foodId == foodId } },
                recipeCount = recipes.size,
                supplementIngredientCount = supplements.sumOf { s -> s.ingredients.count { it.foodId == foodId } },
                lastIngredientRecipes =
                    recipes
                        .filter { recipe -> recipe.ingredients.all { it.foodId == foodId } }
                        .map { WhereUsedRef(it.id, it.name, isLastIngredient = true) },
            )
        }
    }

    private suspend fun localFoodUsage(id: String): LocalFoodUsage =
        withContext(ioDispatcher) {
            val queries = db.userDataDatabaseQueries
            LocalFoodUsage(
                entries = queries.selectEntriesByFoodId(id).executeAsList(),
                recipes =
                    queries
                        .selectAllRecipes()
                        .executeAsList()
                        .mapNotNull { json.decodeOrNull<RecipeDetail>(it.jsonData) }
                        .filter { recipe -> recipe.ingredients.any { it.foodId == id } },
                supplements =
                    queries
                        .selectAllSupplements()
                        .executeAsList()
                        .mapNotNull { json.decodeOrNull<Supplement>(it.jsonData) }
                        .filter { supplement -> supplement.ingredients.any { it.foodId == id } },
            )
        }

    /**
     * Local-mode counterpart of the server's ON DELETE CASCADE on recipe ingredients: a
     * forced food delete removes the food from every recipe that keeps other ingredients
     * (never one it is the last ingredient of — that delete is refused) and recomputes
     * their macros without it.
     */
    private suspend fun removeFoodFromLocalRecipes(id: String) {
        withContext(ioDispatcher) {
            val queries = db.userDataDatabaseQueries
            queries.transaction {
                queries.selectAllRecipes().executeAsList().forEach { row ->
                    val recipe = json.decodeOrNull<RecipeDetail>(row.jsonData) ?: return@forEach
                    if (recipe.ingredients.none { it.foodId == id }) return@forEach
                    val remaining =
                        recipe.ingredients
                            .filter { it.foodId != id }
                            .mapIndexed { index, ingredient -> ingredient.copy(sortOrder = index) }
                    if (remaining.isEmpty()) return@forEach
                    val macros =
                        computeRecipePerServingMacros(remaining, recipe.totalServings) { foodId ->
                            queries.selectFoodById(foodId).executeAsOneOrNull()?.let { json.decodeOrNull<Food>(it.jsonData) }
                        }
                    val withoutFood = recipe.copy(ingredients = remaining)
                    val updated =
                        if (macros == null) {
                            withoutFood
                        } else {
                            withoutFood.copy(
                                calories = macros.calories,
                                protein = macros.protein,
                                carbs = macros.carbs,
                                fat = macros.fat,
                                fiber = macros.fiber,
                            )
                        }
                    queries.insertRecipe(
                        id = updated.id,
                        name = updated.name,
                        totalServings = updated.totalServings,
                        isFavorite = if (updated.isFavorite) 1L else 0L,
                        calories = updated.calories,
                        protein = updated.protein,
                        carbs = updated.carbs,
                        fat = updated.fat,
                        fiber = updated.fiber,
                        jsonData = json.encodeToString(updated),
                    )
                }
            }
        }
    }

    private fun requireOnline() {
        if (appModeManager.isLocal) {
            throw FoodMergeUnavailableException("Not available in Local mode")
        }
        if (!connectivityProvider.isOnline.value) {
            throw FoodMergeUnavailableException("Not available offline")
        }
    }

    /**
     * Candidate duplicate groups across the user's whole food set — an inherently
     * server-side computation (barcode / normalized name+brand / macro-similarity
     * matching over every food the user owns), so unlike every other read here there
     * is no local-cache fallback: it simply isn't available offline or in Local mode.
     */
    suspend fun fetchDuplicateGroups(): List<FoodDuplicateGroup> {
        requireOnline()
        return api.getFoodDuplicates()
    }

    /**
     * Merges [sourceIds] into [keeperId]. The server re-points every food_entries/
     * recipe_ingredients/supplement_ingredients row referencing a source onto the
     * keeper (rescaling servings so historical macros stay invariant), unions food
     * labels onto the keeper, and permanently deletes the source rows.
     *
     * Mirrors that locally: the keeper's (possibly now-filled-in) fields are re-cached
     * via [cacheFood], and each source is evicted from the cache the same way
     * [deleteFood] evicts a food — its labels, then the row itself — plus any queued-
     * but-undrained op against it, since the row it targeted no longer exists
     * server-side. There is no offline queue for this: like [fetchDuplicateGroups] it
     * requires connectivity and Synced mode.
     *
     * Local entries/recipes that still hold a source's id go stale until the next
     * server refresh — callers should follow a successful merge with a broader
     * refresh (e.g. `RefreshManager.refreshAll()`), the same way every screen that
     * pulls-to-refresh already re-syncs entries and recipes after a food-affecting
     * change.
     */
    suspend fun mergeFoods(
        keeperId: String,
        sourceIds: List<String>,
    ): Food {
        requireOnline()
        @Suppress("NAME_SHADOWING")
        val sourceIds = sourceIds.map { resolveId(it) }
        val merged = api.mergeFoods(resolveId(keeperId), sourceIds)
        withContext(ioDispatcher) {
            cacheFood(merged)
            sourceIds.forEach { id ->
                db.userDataDatabaseQueries.deleteFoodLabels(id)
                db.userDataDatabaseQueries.deleteFood(id)
            }
        }
        sourceIds.forEach { syncQueue.removeByAffected("foods", it) }
        errorReporter.runHook { onFoodChanged?.invoke() }
        return merged
    }

    /**
     * Rewrites the still-queued Create operation for a temp-id food so the eventual
     * upload carries the edited values. The edit is merged onto the queued body, which
     * keeps what the form does not carry (photo, Open Food Facts metadata, categories),
     * and a field the edit [cleared] is dropped from it. If the create has already been
     * drained (no queued op found), the update is skipped — the temp id is unknown
     * server-side.
     */
    private suspend fun coalesceQueuedCreate(
        tempId: String,
        edit: JsonObject,
        cleared: List<String>,
    ) {
        syncQueue.rewriteQueuedCreate("foods", tempId) { op ->
            val create = op as? SyncOperation.CreateFood ?: return@rewriteQueuedCreate null
            val queued = json.decodeOrNull<JsonObject>(create.body) ?: JsonObject(emptyMap())
            create.copy(body = JsonObject(queued + edit - cleared.toSet()).toString())
        }
    }

    suspend fun searchFoods(query: String): List<Food> {
        if (appModeManager.isLocal) return searchFoodsCached(query)
        return try {
            withUnsyncedBulkFoods(withPendingChanges(api.searchFoods(query)), query)
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
            searchFoodsCached(query)
        }
    }

    /**
     * Foods imported in bulk are usable at once, but the server only knows them once their
     * upload has run, so its answer is topped up with the matching ones that are still waiting.
     */
    private suspend fun withUnsyncedBulkFoods(
        remote: List<Food>,
        query: String,
    ): List<Food> =
        withContext(ioDispatcher) {
            val queries = db.userDataDatabaseQueries
            if (queries.countUnsyncedBulkJobs().executeAsOne() == 0L) return@withContext remote
            val known = remote.mapTo(HashSet()) { it.id }
            remote +
                searchFoodsCached(query).filter { food ->
                    val state = queries.selectBulkJob(food.id).executeAsOneOrNull()?.state
                    food.id !in known && (state == "pending" || state == "failed")
                }
        }

    /** Nothing but the device's own copy answers, so a search need not wait for any other source. */
    val isOffline: Boolean get() = !connectivityProvider.isOnline.value

    /**
     * Free-text Open Food Facts search, used as a fallback when the user's own
     * database has few matches. Never throws: OFF being down must not break the
     * local search that already succeeded. `unavailable` tells a search nothing answered apart
     * from one that matches nothing. Offline nothing is asked.
     */
    suspend fun searchOpenFoodFacts(query: String): OpenFoodFactsSearchResponse {
        if (isOffline) return OpenFoodFactsSearchResponse(emptyList())
        return try {
            if (appModeManager.isLocal) searchOpenFoodFactsOnDevice(query) else searchOpenFoodFactsOnServer(query)
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            noteFailedOffSearch(e)
            unansweredOffSearch()
        }
    }

    private suspend fun searchOpenFoodFactsOnDevice(query: String): OpenFoodFactsSearchResponse =
        when (val search = openFoodFactsClient.searchProducts(query)) {
            is OpenFoodFactsSearch.Found -> {
                OpenFoodFactsSearchResponse(search.products)
            }

            is OpenFoodFactsSearch.Unavailable -> {
                noteUnansweredOffSearch(search)
                unansweredOffSearch()
            }
        }

    private suspend fun searchOpenFoodFactsOnServer(query: String): OpenFoodFactsSearchResponse =
        if (clock.now() < offSearchPausedUntil) unansweredOffSearch() else api.searchOpenFoodFacts(query)

    private fun unansweredOffSearch() = OpenFoodFactsSearchResponse(emptyList(), unavailable = true)

    private fun noteUnansweredOffSearch(search: OpenFoodFactsSearch.Unavailable) {
        val status = search.httpStatus
        when {
            search.cause != null -> errorReporter.captureException(search.cause)

            // Nothing was sent: a pause, or the searches of the last minute.
            status == null -> Unit

            search.isRefusal -> errorReporter.addBreadcrumb("Open Food Facts refused a search ($status)", OFF_BREADCRUMBS)

            else -> errorReporter.captureException(IllegalStateException("Open Food Facts answered a search with $status"))
        }
    }

    private fun noteFailedOffSearch(e: Exception) {
        val limit = (e as? ApiException)?.takeIf { it.statusCode == HTTP_TOO_MANY_REQUESTS }
        if (limit != null) {
            offSearchPausedUntil = clock.now() + (limit.retryAfterSeconds ?: DEFAULT_RETRY_AFTER_SECONDS).seconds
        }
        if (limit != null || e.isConnectivityFailure()) {
            errorReporter.addBreadcrumb("Open Food Facts search failed: ${e.message.orEmpty().take(120)}", OFF_BREADCRUMBS)
        } else {
            errorReporter.captureException(e)
        }
    }

    /**
     * Generic foods of the Swiss Food Composition Database matching [query], per 100 g, once each
     * and without the ones the user already has a food named like. Only the server reaches the
     * database, so Local mode and offline answer with nothing; so do an outage, a rate limit and a
     * server from before the route (404). Anything else is reported and answers with nothing too.
     */
    suspend fun searchSwissFoods(
        query: String,
        lang: String,
    ): List<SwissFoodProduct> {
        if (appModeManager.isLocal || !connectivityProvider.isOnline.value) return emptyList()
        val hits =
            try {
                api.searchSwissFoods(query, lang).results
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                if (!e.isQuietSwissFailure()) errorReporter.captureException(e)
                return emptyList()
            }
        return try {
            hits.distinctBy { it.id }.filter { foodsNamedCached(it.name).isEmpty() }
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
            emptyList()
        }
    }

    /**
     * Copies a Swiss Food Composition Database food into the user's foods with one request (or
     * gets the copy they already have) and caches it like any server food. Null when the database
     * cannot hand it over now (offline, rate limited, down, gone, or a server from before the
     * route); any other failure is thrown.
     */
    suspend fun adoptSwissFood(
        id: String,
        lang: String,
    ): Food? {
        check(!appModeManager.isLocal) { "The Swiss Food Composition Database needs the server" }
        val saved =
            try {
                api.saveSwissFood(id, lang)
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                if (e.isQuietSwissFailure()) return null
                throw e
            }
        val food = storeServerFood(saved)
        errorReporter.runHook { onFoodChanged?.invoke() }
        return food
    }

    private fun Throwable.isQuietSwissFailure(): Boolean {
        if (isConnectivityFailure()) return true
        val status = (this as? ApiException)?.statusCode
        return status == HTTP_NOT_FOUND || status == HTTP_TOO_MANY_REQUESTS
    }

    /** The local mirror's matches for [query], the same tiers as the server; no network, so it answers offline at once. */
    fun searchFoodsCached(query: String): List<Food> {
        val trimmed = query.trim()
        // The query is folded exactly like a stored label, so "Breads" meets "bread".
        val label = normalizeLabel(trimmed) ?: ""
        return db.userDataDatabaseQueries
            .searchFoods(pattern = "%$trimmed%", label = label, limit = 50)
            .executeAsList()
            .mapNotNull { json.decodeOrNull<Food>(it.jsonData) }
    }

    /** Every cached food named exactly [name], ignoring case (beyond ASCII too); unlike [searchFoodsCached] without a row limit. */
    suspend fun foodsNamedCached(name: String): List<Food> =
        withContext(ioDispatcher) {
            db.userDataDatabaseQueries
                .selectFoodsNamed(caseInsensitiveNamePattern(name))
                .executeAsList()
                .mapNotNull { json.decodeOrNull<Food>(it.jsonData) }
                .filter { it.name.equals(name, ignoreCase = true) }
        }

    /**
     * Looks up a barcode in Open Food Facts: via the backend proxy when synced, via
     * the public OFF API directly when in Local mode (no backend available).
     */
    suspend fun lookupOpenFoodFacts(barcode: String): OpenFoodFactsProduct? =
        if (appModeManager.isLocal) {
            try {
                openFoodFactsClient.fetchProduct(barcode)
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                null
            }
        } else {
            api.lookupOpenFoodFacts(barcode)
        }

    suspend fun enrichFood(
        id: String,
        barcode: String,
    ): FoodEnrichResult {
        @Suppress("NAME_SHADOWING")
        val id = resolveId(id)
        if (appModeManager.isLocal || isLocalOnly(id)) return enrichOnDevice(id, barcode)
        if (bulkUploadFailed(id)) throw FoodEnrichmentException(FoodEnrichmentException.Reason.NOT_UPLOADED)
        val before = getFoodCached(id)
        val response = enrichmentCall { api.enrichFood(id) }
        val food = storeServerFood(response.food)
        errorReporter.runHook { onFoodChanged?.invoke() }
        val outcome = FoodEnrichOutcome.fromServer(response.outcome)
        val nothingVisible = outcome == FoodEnrichOutcome.UPDATED && before != null && food.sameContentAs(before)
        return FoodEnrichResult(food, if (nothingVisible) FoodEnrichOutcome.UNCHANGED else outcome)
    }

    /**
     * Caches a food the server returned without undoing this device's unsent changes: a
     * queued delete keeps the cached copy, queued edits are applied on top.
     */
    private suspend fun storeServerFood(server: Food): Food {
        val ops = pendingFoodOps().filter { it.affectedId == server.id }
        val cached = getFoodCached(server.id)
        if (ops.any { it is SyncOperation.DeleteFood }) return cached ?: server
        val food = if (ops.isEmpty()) newerOf(server, cached) else withQueuedChanges(server, ops) ?: return cached ?: server
        withContext(ioDispatcher) { cacheFood(food) }
        return food
    }

    private fun newerOf(
        server: Food,
        cached: Food?,
    ): Food {
        if (cached == null) return server
        val cachedAt = cached.serverModifiedAt?.let { Instant.parseOrNull(it) } ?: return server
        val serverAt = server.serverModifiedAt?.let { Instant.parseOrNull(it) } ?: return server
        return if (cachedAt > serverAt) cached else server
    }

    private fun withQueuedChanges(
        server: Food,
        ops: List<SyncOperation>,
    ): Food? {
        var food = server
        for (op in ops) {
            food =
                when (op) {
                    is SyncOperation.ToggleFavorite -> food.copy(isFavorite = op.isFavorite)
                    is SyncOperation.SetFoodImage -> food.copy(imageUrl = op.imageUrl)
                    is SyncOperation.SetFoodLabels -> food.copy(labels = normalizeLabels(op.labels).sorted())
                    is SyncOperation.UpdateFood -> food.withQueuedEdit(op.body, op.clearedKeys) ?: return null
                    is SyncOperation.PatchFood -> food.withQueuedEdit(op.body, op.clearedKeys) ?: return null
                    else -> food
                }
        }
        return food
    }

    private fun Food.withQueuedEdit(
        body: String,
        clearedKeys: List<String>,
    ): Food? {
        val edit = json.decodeOrNull<JsonObject>(body) ?: return null
        val merged = JsonObject(json.encodeToJsonElement(this).jsonObject + edit + clearedKeys.associateWith { JsonNull })
        return json.decodeOrNull<Food>(merged.toString())
    }

    private suspend fun bulkUploadFailed(id: String) =
        withContext(ioDispatcher) {
            db.userDataDatabaseQueries
                .selectBulkJob(id)
                .executeAsOneOrNull()
                ?.state == "failed"
        }

    suspend fun hasBarcodeFoods(): Boolean =
        withContext(ioDispatcher) {
            db.userDataDatabaseQueries
                .countFoodsWithBarcode()
                .executeAsOne() > 0
        }

    private suspend fun enrichOnDevice(
        id: String,
        barcode: String,
    ): FoodEnrichResult {
        if (!connectivityProvider.isOnline.value) throw FoodEnrichmentException(FoodEnrichmentException.Reason.OFFLINE)
        val current = getFoodCached(id) ?: throw IllegalStateException("Food $id not found in local database")
        val product =
            if (appModeManager.isLocal) lookupOnDevice(barcode) else enrichmentCall { api.lookupOpenFoodFacts(barcode) }
        if (product == null) return FoodEnrichResult(current, FoodEnrichOutcome.NOT_FOUND)
        val enriched = mergeOpenFoodFactsOntoFood(baseline = current, product = product)
        if (!enriched.changes(current)) return FoodEnrichResult(current, FoodEnrichOutcome.UNCHANGED)
        val labels = enriched.catalogLabels(current)
        if (labels.isNotEmpty()) withContext(ioDispatcher) { cacheFood(current.copy(labels = labels.sorted())) }
        // updateFood is cache-write + (mode-gated) enqueue and fires onFoodChanged.
        return FoodEnrichResult(updateFood(id, enriched), FoodEnrichOutcome.UPDATED)
    }

    private suspend fun lookupOnDevice(barcode: String): OpenFoodFactsProduct? {
        val lookup =
            try {
                openFoodFactsClient.lookupProduct(barcode)
            } catch (e: kotlinx.io.IOException) {
                val reason =
                    if (connectivityProvider.isOnline.value) {
                        FoodEnrichmentException.Reason.OFF_UNAVAILABLE
                    } else {
                        FoodEnrichmentException.Reason.OFFLINE
                    }
                throw FoodEnrichmentException(reason, cause = e)
            }
        return when (lookup) {
            is OpenFoodFactsLookup.Found -> lookup.product
            OpenFoodFactsLookup.NotFound -> null
            is OpenFoodFactsLookup.Unavailable ->
                throw FoodEnrichmentException(FoodEnrichmentException.Reason.OFF_UNAVAILABLE, lookup.retryAfterSeconds, lookup.cause)
        }
    }

    suspend fun foodEnrichmentStatus(): FoodEnrichmentStatusResponse = enrichmentCall { api.getFoodEnrichmentStatus() }

    suspend fun startFoodEnrichment(): FoodEnrichmentStatusResponse = enrichmentCall { api.startFoodEnrichment() }

    suspend fun cancelFoodEnrichment(): FoodEnrichmentStatusResponse = enrichmentCall { api.cancelFoodEnrichment() }

    private suspend fun <T> enrichmentCall(call: suspend () -> T): T {
        check(!appModeManager.isLocal) { "Food enrichment needs the server" }
        if (!connectivityProvider.isOnline.value) throw FoodEnrichmentException(FoodEnrichmentException.Reason.OFFLINE)
        return try {
            call()
        } catch (e: ApiException) {
            throw e.toEnrichmentException() ?: e
        } catch (e: kotlinx.io.IOException) {
            throw FoodEnrichmentException(FoodEnrichmentException.Reason.OFFLINE, cause = e)
        }
    }

    private fun ApiException.toEnrichmentException(): FoodEnrichmentException? {
        if (statusCode == HTTP_TOO_MANY_REQUESTS) {
            return FoodEnrichmentException(FoodEnrichmentException.Reason.RATE_LIMITED, retryAfterSeconds, this)
        }
        val code =
            responseBody
                ?.takeIf { it.trimStart().startsWith("{") }
                ?.let { json.decodeOrNull<FoodEnrichErrorResponse>(it) }
                ?.code
        val reason =
            when {
                statusCode == 400 && code == "no_barcode" -> FoodEnrichmentException.Reason.NO_BARCODE
                statusCode == 404 && code == "food_not_found" -> FoodEnrichmentException.Reason.FOOD_GONE
                statusCode == 409 && code == "food_changed" -> FoodEnrichmentException.Reason.FOOD_CHANGED
                statusCode == 503 && code == "off_unavailable" -> FoodEnrichmentException.Reason.OFF_UNAVAILABLE
                else -> return null
            }
        return FoodEnrichmentException(reason, retryAfterSeconds, this)
    }

    suspend fun findByBarcode(barcode: String): Food? {
        if (appModeManager.isLocal) {
            return db.userDataDatabaseQueries
                .selectFoodByBarcode(barcode)
                .executeAsOneOrNull()
                ?.let { json.decodeOrNull<Food>(it.jsonData) }
        }
        return coroutineScope {
            val apiResult =
                async {
                    try {
                        api.getFoodByBarcode(barcode)
                    } catch (e: Exception) {
                        if (e is kotlin.coroutines.cancellation.CancellationException) throw e
                        errorReporter.captureException(e)
                        null
                    }
                }
            val cacheResult =
                async(ioDispatcher) {
                    db.userDataDatabaseQueries
                        .selectFoodByBarcode(barcode)
                        .executeAsOneOrNull()
                        ?.let { json.decodeOrNull<Food>(it.jsonData) }
                }

            val apiFood = apiResult.await()
            val cachedFood = cacheResult.await()

            if (apiFood != null) {
                withContext(ioDispatcher) { cacheFood(apiFood) }
                apiFood
            } else {
                cachedFood
            }
        }
    }

    /**
     * Resolves a scanned barcode to a usable food: the user's own food first,
     * then an Open Food Facts hit (created locally so the user lands on its
     * detail, mirroring iOS), else null. Used by the barcode scanner.
     *
     * A failed Open Food Facts lookup propagates instead of collapsing into
     * null, so callers can tell "offline" apart from "unknown product".
     */
    suspend fun findOrCreateByBarcode(barcode: String): Food? {
        findByBarcode(barcode)?.let { return it }
        val product = lookupOpenFoodFacts(barcode) ?: return null
        return createFood(openFoodFactsProductToFoodCreate(product, barcode))
    }

    private fun cacheFood(food: Food) {
        db.userDataDatabaseQueries.deleteFoodLabels(food.id)
        food.labels?.forEach { label -> db.userDataDatabaseQueries.insertFoodLabel(food.id, label) }
        db.userDataDatabaseQueries.insertFood(
            id = food.id,
            name = food.name,
            brand = food.brand,
            calories = food.calories,
            protein = food.protein,
            carbs = food.carbs,
            fat = food.fat,
            fiber = food.fiber,
            isFavorite = if (food.isFavorite) 1L else 0L,
            barcode = food.barcode,
            jsonData = json.encodeToString(food),
            rating = food.rating?.toLong(),
        )
        db.userDataDatabaseQueries.updateFoodKeys(servingUnit = food.servingUnit.value, updatedAt = food.updatedAt, id = food.id)
    }

    /**
     * The server joins every entry to its food as it is now, so after an edit the entries
     * that log [food] read its new name, macros and serving there. The cached rows say the
     * same, or Local mode keeps the numbers from before the edit until the entries upload.
     * Returns the days of the rows it changed.
     */
    private fun showOnEntries(food: Food): Set<String> =
        try {
            val queries = db.userDataDatabaseQueries
            queries.transactionWithResult {
                queries.selectEntriesByFoodId(food.id).executeAsList().mapNotNullTo(mutableSetOf()) { row ->
                    val entry = json.decodeOrNull<Entry>(row.jsonData) ?: return@mapNotNullTo null
                    val shown = entry.withCurrentFood(food)
                    if (shown == entry) return@mapNotNullTo null
                    queries.cacheEntryRow(shown, json)
                    entry.date
                }
            }
        } catch (e: Exception) {
            // The edit stands and uploads either way; its entries catch up on the next refresh.
            errorReporter.captureException(e)
            emptySet()
        }

    private fun cacheFoods(foods: List<Food>) {
        db.userDataDatabaseQueries.transaction {
            foods.forEach { food -> cacheFood(food) }
        }
        // SyncMeta lives in the cache database; written after the user-data commit.
        cacheDb.bissbilanzDatabaseQueries.upsertSyncMeta(
            entityType = "foods",
            lastSyncedAt = Clock.System.now().toString(),
        )
    }

    /**
     * The edit form owns the name, serving, nutrients, barcode and favorite flag. The photo,
     * labels, Nutri-Score, NOVA group, additives, ingredients text and server timestamps
     * are not on its [FoodCreate] (or are only there when set), so [edited] carries blanks
     * for them; they are kept from the [cached] copy instead of being wiped locally while
     * the server, which only patches the keys it receives, still holds them.
     */
    private fun mergeEditOntoCached(
        edited: Food,
        cached: Food?,
    ): Food =
        if (cached == null) {
            edited
        } else {
            edited.copy(
                userId = cached.userId,
                imageUrl = edited.imageUrl ?: cached.imageUrl,
                nutriScore = edited.nutriScore ?: cached.nutriScore,
                novaGroup = edited.novaGroup ?: cached.novaGroup,
                additives = edited.additives ?: cached.additives,
                ingredientsText = edited.ingredientsText ?: cached.ingredientsText,
                labels = cached.labels,
                rating = edited.rating ?: cached.rating,
                ratingNote = edited.ratingNote ?: cached.ratingNote,
                createdAt = cached.createdAt,
                updatedAt = cached.updatedAt,
                serverModifiedAt = cached.serverModifiedAt,
            )
        }

    private fun foodCreateToFood(
        food: FoodCreate,
        id: String = newTempId(),
    ): Food =
        Food(
            id = id,
            userId = "",
            name = food.name,
            brand = food.brand,
            servingSize = food.servingSize,
            servingUnit = Food.ServingUnit.valueOf(food.servingUnit.name),
            calories = food.calories,
            protein = food.protein,
            carbs = food.carbs,
            fat = food.fat,
            fiber = food.fiber,
            barcode = food.barcode,
            isFavorite = food.isFavorite ?: false,
            nutriScore = food.nutriScore?.value,
            novaGroup = food.novaGroup,
            additives = food.additives,
            ingredientsText = food.ingredientsText,
            imageUrl = food.imageUrl,
            rating = food.rating,
            ratingNote = food.ratingNote,
            saturatedFat = food.saturatedFat,
            monounsaturatedFat = food.monounsaturatedFat,
            polyunsaturatedFat = food.polyunsaturatedFat,
            transFat = food.transFat,
            cholesterol = food.cholesterol,
            omega3 = food.omega3,
            omega6 = food.omega6,
            sugar = food.sugar,
            addedSugars = food.addedSugars,
            sugarAlcohols = food.sugarAlcohols,
            starch = food.starch,
            sodium = food.sodium,
            potassium = food.potassium,
            calcium = food.calcium,
            iron = food.iron,
            magnesium = food.magnesium,
            phosphorus = food.phosphorus,
            zinc = food.zinc,
            copper = food.copper,
            manganese = food.manganese,
            selenium = food.selenium,
            iodine = food.iodine,
            fluoride = food.fluoride,
            chromium = food.chromium,
            molybdenum = food.molybdenum,
            chloride = food.chloride,
            vitaminA = food.vitaminA,
            vitaminC = food.vitaminC,
            vitaminD = food.vitaminD,
            vitaminE = food.vitaminE,
            vitaminK = food.vitaminK,
            vitaminB1 = food.vitaminB1,
            vitaminB2 = food.vitaminB2,
            vitaminB3 = food.vitaminB3,
            vitaminB5 = food.vitaminB5,
            vitaminB6 = food.vitaminB6,
            vitaminB7 = food.vitaminB7,
            vitaminB9 = food.vitaminB9,
            vitaminB12 = food.vitaminB12,
            caffeine = food.caffeine,
            alcohol = food.alcohol,
            water = food.water,
            salt = food.salt,
        )

    companion object {
        /** Server cap for one delta page. */
        private const val DELTA_PAGE_SIZE = 1000

        /** Safety cap on pages per [refreshFoods] call (1M foods); reaching it only defers pruning. */
        private const val MAX_REFRESH_PAGES = 1000

        private val DELTA_OVERLAP = 1.minutes
        private val PRUNE_INTERVAL = 24.hours

        // Renamed when a cached food gained its rating: rows an older build stored lack it, so
        // the feed is read once more from the start.
        private const val FOODS_CHECKPOINT_KEY = "foods_delta_checkpoint_rating"
        private const val FOODS_PRUNE_KEY = "foods_last_prune"

        /** A proxy's "server unreachable" answers (a deploy restart, an upstream outage). */
        private val UNREACHABLE_STATUSES = setOf(502, 503, 504)

        private const val HTTP_NOT_FOUND = 404
        private const val HTTP_TOO_MANY_REQUESTS = 429

        private const val DEFAULT_RETRY_AFTER_SECONDS = 60L
        private const val OFF_BREADCRUMBS = "openfoodfacts"

        // SQLite caps the parameters of one statement.
        private const val FOOD_ID_CHUNK = 500
    }
}
