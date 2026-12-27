package com.bissbilanz.repository

import app.cash.sqldelight.coroutines.asFlow
import app.cash.sqldelight.coroutines.mapToList
import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.ApiException
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.generated.model.Food
import com.bissbilanz.api.generated.model.RecipeCreate
import com.bissbilanz.api.generated.model.RecipeDetail
import com.bissbilanz.api.generated.model.RecipeIngredient
import com.bissbilanz.api.generated.model.RecipeIngredientInput
import com.bissbilanz.api.generated.model.RecipeStep
import com.bissbilanz.api.generated.model.RecipeStepInput
import com.bissbilanz.api.generated.model.RecipeUpdate
import com.bissbilanz.api.generated.model.ServingUnit
import com.bissbilanz.cache.BissbilanzDatabase
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.sync.SyncOperation
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.sync.rewriteQueuedCreate
import com.bissbilanz.userdata.UserDataDatabase
import com.bissbilanz.util.RatingEdit
import com.bissbilanz.util.RecipeField
import com.bissbilanz.util.caseInsensitiveNamePattern
import com.bissbilanz.util.cleared
import com.bissbilanz.util.computeRecipePerServingMacros
import com.bissbilanz.util.decodeOrNull
import com.bissbilanz.util.isTempId
import com.bissbilanz.util.jsonKeys
import com.bissbilanz.util.newTempId
import com.bissbilanz.util.normalizeLabel
import com.bissbilanz.util.normalizeLabels
import com.bissbilanz.util.runHook
import com.bissbilanz.util.serverTotalsToPerServing
import com.bissbilanz.util.toRecipeUpdate
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.IO
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlin.time.Clock

class RecipeRepository(
    private val api: BissbilanzApi,
    private val db: UserDataDatabase,
    private val cacheDb: BissbilanzDatabase,
    private val syncQueue: SyncQueue,
    private val json: Json,
    private val errorReporter: ErrorReporter,
    private val appModeManager: AppModeManager,
) {
    /** See `FoodRepository.onImageOrphaned`. */
    var onImageOrphaned: (suspend (String) -> Unit)? = null

    fun allRecipes(): Flow<List<RecipeDetail>> =
        db.userDataDatabaseQueries
            .selectAllRecipes()
            .asFlow()
            .mapToList(Dispatchers.IO)
            .map { rows -> rows.mapNotNull { json.decodeOrNull<RecipeDetail>(it.jsonData) } }

    suspend fun refresh() {
        if (appModeManager.isLocal) return
        val summaries = api.getRecipes()
        val pendingIds = pendingRecipeIds()
        val queries = db.userDataDatabaseQueries
        // Keep optimistic temp-id creates and recipes carrying a queued update (a
        // queued delete already removed its row). A forced refresh right after a
        // recipe create/edit (the list screen calls refresh() on save) races the
        // async sync-queue upload; without this the summary list would wipe the
        // just-created recipe or resurrect a deleted one until the next refresh.
        val previous =
            queries
                .selectAllRecipes()
                .executeAsList()
                .mapNotNull { row -> json.decodeOrNull<RecipeDetail>(row.jsonData)?.let { row.id to it } }
                .toMap()
        val preserved = previous.filterKeys { it.isTempId() || it in pendingIds }.values
        withContext(Dispatchers.IO) {
            queries.transaction {
                queries.deleteAllRecipes()
                queries.deleteAllRecipeLabels()
                summaries.forEach { s ->
                    if (s.id in pendingIds) return@forEach
                    // The list has no ingredients or steps, only a step count. Keep what a
                    // detail fetch cached earlier so the recipe still cooks offline; steps
                    // whose count no longer matches are dropped (unknown) and re-fetched.
                    val cached = previous[s.id]
                    val recipe =
                        RecipeDetail(
                            id = s.id,
                            userId = "",
                            name = s.name,
                            totalServings = s.totalServings,
                            isFavorite = s.isFavorite,
                            imageUrl = s.imageUrl,
                            calories = s.calories,
                            protein = s.protein,
                            carbs = s.carbs,
                            fat = s.fat,
                            fiber = s.fiber,
                            cookedWeight = s.cookedWeight,
                            ingredients = cached?.ingredients ?: emptyList(),
                            steps = cachedStepsFor(s.stepCount, cached),
                            labels = s.labels ?: cached?.labels,
                            rating = s.rating,
                            ratingNote = s.ratingNote,
                        ).serverTotalsToPerServing()
                    cacheRecipe(recipe)
                }
                preserved.forEach { cacheRecipe(it) }
            }
            // SyncMeta lives in the cache database; written after the user-data commit.
            cacheDb.bissbilanzDatabaseQueries.upsertSyncMeta(
                entityType = "recipes",
                lastSyncedAt = Clock.System.now().toString(),
            )
        }
    }

    /** Recipe ids with an un-uploaded (queued or in-flight) sync operation. */
    private suspend fun pendingRecipeIds(): Set<String> =
        syncQueue
            .all()
            .asSequence()
            .filter { it.operation.affectedTable == "recipes" }
            .mapNotNull { it.operation.affectedId }
            .toSet()

    fun getRecipeCached(id: String): RecipeDetail? =
        db.userDataDatabaseQueries
            .selectRecipeById(id)
            .executeAsOneOrNull()
            ?.let { json.decodeOrNull<RecipeDetail>(it.jsonData) }

    /** The server id a temp-id recipe got once its create uploaded (see `EntryRepository.resolveId`). */
    suspend fun resolveId(id: String): String = if (id.isTempId()) syncQueue.resolveId(id) else id

    suspend fun getRecipe(recipeId: String): RecipeDetail {
        if (appModeManager.isLocal) {
            val cached = db.userDataDatabaseQueries.selectRecipeById(recipeId).executeAsOneOrNull()
            return cached?.let { json.decodeOrNull<RecipeDetail>(it.jsonData) }
                ?: throw IllegalStateException("Recipe $recipeId not found in local database")
        }
        // A screen opened on a just-created recipe still holds its temp id.
        val id = resolveId(recipeId)
        // Same as refresh(): a recipe with a queued edit is newer locally than on the
        // server, so the server copy must neither be shown nor overwrite the cache.
        if (id.isTempId() || id in pendingRecipeIds()) {
            getRecipeCached(id)?.let { return it }
        }
        // The server has never heard of a temp id.
        if (id.isTempId()) throw IllegalStateException("Recipe $id not found")
        return try {
            val recipe = api.getRecipe(id).serverTotalsToPerServing()
            withContext(Dispatchers.IO) { cacheRecipe(recipe) }
            recipe
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
            val cached = db.userDataDatabaseQueries.selectRecipeById(id).executeAsOneOrNull()
            cached?.let { json.decodeOrNull<RecipeDetail>(it.jsonData) } ?: throw e
        }
    }

    suspend fun createRecipe(recipe: RecipeCreate): RecipeDetail {
        val temp = recipeCreateToRecipe(recipe)
        withContext(Dispatchers.IO) { cacheRecipe(temp) }
        syncQueue.enqueue(SyncOperation.CreateRecipe(json.encodeToString(recipe), localId = temp.id))
        return temp
    }

    /**
     * Copies a recipe (ingredients, steps, servings, cooked weight) under a new name, not
     * favorited, without its cover image — two recipes must never share one `imageUrl`,
     * since the server's `unlinkUpload` has no reference count and would delete the
     * file out from under whichever recipe keeps it once the other's image changes
     * or is deleted. Step photos are copied by reference: the server only unlinks one
     * once no step, recipe or food points at it, and the on-device store keeps them
     * until the sweep finds them unreferenced. Goes through [createRecipe] so it works offline the same way,
     * and returns a temp-id [RecipeDetail] the caller can immediately open for editing.
     */
    suspend fun duplicateRecipe(
        id: String,
        name: String,
    ): RecipeDetail {
        val source = getRecipe(id)
        val copy =
            createRecipe(
                RecipeCreate(
                    name = name,
                    totalServings = source.totalServings,
                    ingredients = source.ingredients.toIngredientInputs(),
                    isFavorite = false,
                    cookedWeight = source.cookedWeight,
                    steps = source.steps?.toStepInputs(),
                ),
            )
        val labels = source.labels.orEmpty()
        return if (labels.isEmpty()) copy else setLabels(copy.id, labels) ?: copy
    }

    private fun List<RecipeStep>.toStepInputs(): List<RecipeStepInput> =
        sortedBy { it.sortOrder }.map { RecipeStepInput(text = it.text, imageUrl = it.imageUrl) }

    private fun List<RecipeIngredient>.toIngredientInputs(): List<RecipeIngredientInput> =
        map { ing ->
            RecipeIngredientInput(
                foodId = ing.foodId,
                quantity = ing.quantity,
                servingUnit = ServingUnit.valueOf(ing.servingUnit.name),
            )
        }

    /**
     * [cleared] names the fields the user deliberately emptied. `RecipeUpdate`
     * represents both "unchanged" and "cleared" as null, so without it a cleared
     * `cookedWeight` keeps its old value both here and on the server. See
     * `com.bissbilanz.util.PartialUpdate`.
     */
    suspend fun updateRecipe(
        id: String,
        recipe: RecipeUpdate,
        cleared: Set<RecipeField> = emptySet(),
    ): RecipeDetail {
        @Suppress("NAME_SHADOWING")
        val id = resolveId(id)
        val existing = getRecipeCached(id)
        val result =
            if (existing != null) {
                val updated =
                    existing
                        .copy(
                            name = recipe.name ?: existing.name,
                            totalServings = recipe.totalServings ?: existing.totalServings,
                            isFavorite = recipe.isFavorite ?: existing.isFavorite,
                            // Images never ride on a recipe body: `imageUrl` has a null
                            // default and the client omits defaults, so a removal sent
                            // this way would be dropped. [setImage] owns the field.
                            imageUrl = existing.imageUrl,
                            ingredients = recipe.ingredients?.toRecipeIngredients() ?: existing.ingredients,
                            steps = recipe.steps?.toRecipeSteps() ?: existing.steps,
                            cookedWeight =
                                cleared.pick(RecipeField.COOKED_WEIGHT, recipe.cookedWeight, existing.cookedWeight),
                            rating = cleared.pick(RecipeField.RATING, recipe.rating, existing.rating),
                            ratingNote =
                                cleared.pick(RecipeField.RATING_NOTE, recipe.ratingNote, existing.ratingNote),
                        ).withRecomputedMacros()
                withContext(Dispatchers.IO) { cacheRecipe(updated) }
                updated
            } else {
                RecipeDetail(
                    id = id,
                    userId = "",
                    name = recipe.name ?: "",
                    totalServings = recipe.totalServings ?: 1.0,
                    isFavorite = recipe.isFavorite ?: false,
                    imageUrl = recipe.imageUrl,
                    cookedWeight = recipe.cookedWeight,
                    rating = recipe.rating,
                    ratingNote = recipe.ratingNote,
                    calories = 0.0,
                    protein = 0.0,
                    carbs = 0.0,
                    fat = 0.0,
                    fiber = 0.0,
                    ingredients = recipe.ingredients?.toRecipeIngredients() ?: emptyList(),
                    steps = recipe.steps?.toRecipeSteps(),
                ).withRecomputedMacros()
            }
        if (id.isTempId()) {
            coalesceQueuedCreate(id, recipe, cleared)
        } else {
            syncQueue.enqueue(SyncOperation.UpdateRecipe(id, json.encodeToString(recipe), cleared.jsonKeys()))
        }
        return result
    }

    /** Saves the user's stars or note, and nothing else. */
    suspend fun rateRecipe(
        id: String,
        edit: RatingEdit,
    ): RecipeDetail = updateRecipe(id, edit.toRecipeUpdate(), edit.cleared())

    /** The cache-side counterpart of the explicit null a partial-update request carries. */
    private fun <T> Set<RecipeField>.pick(
        field: RecipeField,
        updated: T?,
        existing: T?,
    ): T? = if (field in this) null else updated ?: existing

    /**
     * Attaches or removes a recipe's image, as a partial PATCH — a full
     * [RecipeUpdate] body would rewrite the ingredients from whatever the cache
     * happens to hold, and its `imageUrl` default would swallow a removal. The
     * previous image is evicted from the device once it can no longer be referenced.
     */
    suspend fun setImage(
        id: String,
        imageUrl: String?,
    ): RecipeDetail? {
        @Suppress("NAME_SHADOWING")
        val id = resolveId(id)
        val previous = getRecipeCached(id)
        val updated = previous?.copy(imageUrl = imageUrl)?.also { withContext(Dispatchers.IO) { cacheRecipe(it) } }
        if (id.isTempId()) {
            syncQueue.rewriteQueuedCreate("recipes", id) { op ->
                val create = op as? SyncOperation.CreateRecipe ?: return@rewriteQueuedCreate null
                val body = json.decodeOrNull<RecipeCreate>(create.body) ?: return@rewriteQueuedCreate null
                create.copy(body = json.encodeToString(body.copy(imageUrl = imageUrl)))
            }
        } else {
            syncQueue.enqueue(SyncOperation.SetRecipeImage(id, imageUrl))
        }
        previous?.imageUrl?.takeIf { it != imageUrl }?.let { errorReporter.runHook { onImageOrphaned?.invoke(it) } }
        return updated
    }

    /**
     * Replaces the recipe's labels, the English nouns search matches against.
     * Optimistic like every other edit: the cache (and its label index) is
     * updated first, then the write is queued. Labels never ride on a recipe body,
     * so a temp-id recipe gets its own queued op; the temp-id remap on the create's
     * response points it at the server id before it is sent.
     */
    suspend fun setLabels(
        id: String,
        labels: List<String>,
    ): RecipeDetail? {
        @Suppress("NAME_SHADOWING")
        val id = resolveId(id)
        val normalized = normalizeLabels(labels).sorted()
        val updated =
            getRecipeCached(id)?.copy(labels = normalized)?.also { withContext(Dispatchers.IO) { cacheRecipe(it) } }
        syncQueue.enqueue(SyncOperation.SetRecipeLabels(id, labels))
        return updated
    }

    /**
     * Cached recipes whose name contains [query], then those carrying the query as an
     * English label (the query is folded exactly like a stored label, so "Soups" meets "soup").
     */
    suspend fun searchRecipes(query: String): List<RecipeDetail> {
        val trimmed = query.trim()
        val label = normalizeLabel(trimmed) ?: ""
        return withContext(Dispatchers.IO) {
            db.userDataDatabaseQueries
                .searchRecipes(pattern = "%$trimmed%", label = label)
                .executeAsList()
                .mapNotNull { json.decodeOrNull<RecipeDetail>(it.jsonData) }
        }
    }

    /** Every cached recipe named exactly [name], ignoring case (beyond ASCII too). */
    suspend fun recipesNamedCached(name: String): List<RecipeDetail> =
        withContext(Dispatchers.IO) {
            db.userDataDatabaseQueries
                .selectRecipesNamed(caseInsensitiveNamePattern(name))
                .executeAsList()
                .mapNotNull { json.decodeOrNull<RecipeDetail>(it.jsonData) }
                .filter { it.name.equals(name, ignoreCase = true) }
        }

    suspend fun deleteRecipe(id: String) {
        @Suppress("NAME_SHADOWING")
        val id = resolveId(id)
        val imageUrl = getRecipeCached(id)?.imageUrl
        withContext(Dispatchers.IO) { deleteCachedRecipe(id) }
        if (id.isTempId()) {
            syncQueue.removeByAffected("recipes", id)
        } else {
            syncQueue.enqueue(SyncOperation.DeleteRecipe(id))
        }
        imageUrl?.let { errorReporter.runHook { onImageOrphaned?.invoke(it) } }
    }

    /**
     * Asks first instead of deleting-then-hoping: [deleteRecipe] always deletes locally and
     * queues the server delete, which — if the recipe still has diary entries — used to
     * dead-letter on the resulting 409 and reappear on the next refresh, with no indication
     * to the user why. In Local mode (or a not-yet-uploaded temp id) there is no server to
     * ask, so diary entries referencing it are counted locally instead.
     */
    suspend fun deleteRecipeChecked(id: String): DeleteOutcome {
        @Suppress("NAME_SHADOWING")
        val id = resolveId(id)
        if (appModeManager.isLocal || id.isTempId()) {
            val entryCount =
                withContext(Dispatchers.IO) {
                    db.userDataDatabaseQueries
                        .selectEntriesByRecipeId(id)
                        .executeAsList()
                        .size
                }
            if (entryCount > 0) return DeleteOutcome.Blocked(entryCount)
            deleteRecipe(id)
            return DeleteOutcome.Deleted
        }
        return try {
            api.deleteRecipe(id)
            val imageUrl = getRecipeCached(id)?.imageUrl
            withContext(Dispatchers.IO) { deleteCachedRecipe(id) }
            syncQueue.removeByAffected("recipes", id)
            imageUrl?.let { errorReporter.runHook { onImageOrphaned?.invoke(it) } }
            DeleteOutcome.Deleted
        } catch (e: ApiException) {
            if (e.statusCode == 409) {
                val conflict = e.responseBody?.let { json.decodeOrNull<DeleteConflictBody>(it) }
                conflict?.toBlocked() ?: DeleteOutcome.Blocked(0)
            } else {
                // Not a conflict — likely offline/network. Fall back to the optimistic
                // path so the delete isn't lost; it'll be resolved (and surfaced if it
                // still conflicts) when the sync queue drains.
                deleteRecipe(id)
                DeleteOutcome.Deleted
            }
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
            deleteRecipe(id)
            DeleteOutcome.Deleted
        }
    }

    /**
     * The diary entries that log this recipe, newest first, so a blocked delete can point
     * the user at the entries to remove or change. Local mode (or a not-yet-uploaded temp
     * id) has no server to ask and reads the local cache instead.
     */
    suspend fun whereUsed(id: String): WhereUsed {
        if (appModeManager.isLocal || id.isTempId()) {
            val rows =
                withContext(Dispatchers.IO) {
                    db.userDataDatabaseQueries
                        .selectEntriesByRecipeId(id)
                        .executeAsList()
                }
            return WhereUsed(
                entries = rows.toWhereUsedEntries(json).take(WHERE_USED_ENTRY_LIMIT),
                totalEntries = rows.size,
            )
        }
        return api.getRecipeUsage(id).toWhereUsed()
    }

    /**
     * Rewrites the still-queued Create operation for a temp-id recipe so the eventual
     * upload carries the edited values. If the create has already been drained (no
     * queued op found), the update is skipped — the temp id is unknown server-side.
     */
    private suspend fun coalesceQueuedCreate(
        tempId: String,
        update: RecipeUpdate,
        cleared: Set<RecipeField> = emptySet(),
    ) {
        syncQueue.rewriteQueuedCreate("recipes", tempId) { op ->
            val create = op as? SyncOperation.CreateRecipe ?: return@rewriteQueuedCreate null
            val body = json.decodeOrNull<RecipeCreate>(create.body) ?: return@rewriteQueuedCreate null
            // A create body needs no explicit nulls: an omitted field is already
            // "no value", so nulling the merged property is the whole clear.
            val merged =
                body.copy(
                    name = update.name ?: body.name,
                    totalServings = update.totalServings ?: body.totalServings,
                    ingredients = update.ingredients ?: body.ingredients,
                    steps = update.steps ?: body.steps,
                    isFavorite = update.isFavorite ?: body.isFavorite,
                    cookedWeight = cleared.pick(RecipeField.COOKED_WEIGHT, update.cookedWeight, body.cookedWeight),
                    rating = cleared.pick(RecipeField.RATING, update.rating, body.rating),
                    ratingNote = cleared.pick(RecipeField.RATING_NOTE, update.ratingNote, body.ratingNote),
                )
            create.copy(body = json.encodeToString(merged))
        }
    }

    private fun deleteCachedRecipe(id: String) {
        db.userDataDatabaseQueries.deleteRecipeLabels(id)
        db.userDataDatabaseQueries.deleteRecipe(id)
    }

    private fun cacheRecipe(recipe: RecipeDetail) {
        db.userDataDatabaseQueries.deleteRecipeLabels(recipe.id)
        recipe.labels?.forEach { label -> db.userDataDatabaseQueries.insertRecipeLabel(recipe.id, label) }
        db.userDataDatabaseQueries.insertRecipe(
            id = recipe.id,
            name = recipe.name,
            totalServings = recipe.totalServings,
            isFavorite = if (recipe.isFavorite) 1L else 0L,
            calories = recipe.calories,
            protein = recipe.protein,
            carbs = recipe.carbs,
            fat = recipe.fat,
            fiber = recipe.fiber,
            jsonData = json.encodeToString(recipe),
        )
    }

    private fun recipeCreateToRecipe(recipe: RecipeCreate): RecipeDetail =
        RecipeDetail(
            id = newTempId(),
            userId = "",
            name = recipe.name,
            totalServings = recipe.totalServings,
            isFavorite = recipe.isFavorite ?: false,
            imageUrl = recipe.imageUrl,
            cookedWeight = recipe.cookedWeight,
            rating = recipe.rating,
            ratingNote = recipe.ratingNote,
            calories = 0.0,
            protein = 0.0,
            carbs = 0.0,
            fat = 0.0,
            fiber = 0.0,
            ingredients = recipe.ingredients.toRecipeIngredients(),
            steps = (recipe.steps ?: emptyList()).toRecipeSteps(),
        ).withRecomputedMacros()

    private fun List<RecipeStepInput>.toRecipeSteps(): List<RecipeStep> =
        mapIndexed { index, input ->
            RecipeStep(id = newTempId(), sortOrder = index, text = input.text, imageUrl = input.imageUrl)
        }

    private fun List<RecipeIngredientInput>.toRecipeIngredients(): List<RecipeIngredient> =
        mapIndexed { index, input ->
            RecipeIngredient(
                foodId = input.foodId,
                quantity = input.quantity,
                servingUnit = RecipeIngredient.ServingUnit.valueOf(input.servingUnit.name),
                sortOrder = index,
            )
        }

    /**
     * Recomputes the per-serving macros from the locally cached ingredient foods,
     * matching the server's computation. When that is not possible (no ingredients, or
     * a referenced food is not cached locally — possible in Synced mode), the current
     * values are kept and the next server refresh corrects them.
     */
    private fun RecipeDetail.withRecomputedMacros(): RecipeDetail {
        val macros =
            computeRecipePerServingMacros(ingredients, totalServings) { foodId ->
                db.userDataDatabaseQueries
                    .selectFoodById(foodId)
                    .executeAsOneOrNull()
                    ?.let { json.decodeOrNull<Food>(it.jsonData) }
            } ?: return this
        return copy(
            calories = macros.calories,
            protein = macros.protein,
            carbs = macros.carbs,
            fat = macros.fat,
            fiber = macros.fiber,
        )
    }

    /**
     * The steps to keep for a recipe the list just reported [stepCount] steps for:
     * none when the count says so, the cached ones when they still add up, and null
     * (not downloaded) otherwise. Without a count (older server) the cache is trusted.
     */
    private fun cachedStepsFor(
        stepCount: Int?,
        cached: RecipeDetail?,
    ): List<RecipeStep>? =
        when {
            stepCount == 0 -> emptyList()
            stepCount == null -> cached?.steps
            else -> cached?.steps?.takeIf { it.size == stepCount }
        }
}
