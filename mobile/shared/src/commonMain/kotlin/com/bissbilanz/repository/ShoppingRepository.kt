package com.bissbilanz.repository

import app.cash.sqldelight.coroutines.asFlow
import app.cash.sqldelight.coroutines.mapToList
import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.generated.model.ShoppingItemUpdate
import com.bissbilanz.api.generated.model.ShoppingItemUpsert
import com.bissbilanz.api.generated.model.ShoppingPrefSet
import com.bissbilanz.mealplan.PlanFood
import com.bissbilanz.mealplan.PlanItem
import com.bissbilanz.mealplan.PlanMeal
import com.bissbilanz.mealplan.PlanPref
import com.bissbilanz.mealplan.PlanRecipe
import com.bissbilanz.mealplan.ShoppingChanges
import com.bissbilanz.mealplan.nameKey
import com.bissbilanz.mealplan.normalizeText
import com.bissbilanz.mealplan.ownShoppingItem
import com.bissbilanz.mealplan.toInput
import com.bissbilanz.mealplan.toPlan
import com.bissbilanz.mealplan.toPlanFood
import com.bissbilanz.mealplan.toPlanRecipe
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.model.Food
import com.bissbilanz.model.Recipe
import com.bissbilanz.sync.SyncOperation
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.userdata.UserDataDatabase
import com.bissbilanz.util.decodeOrNull
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.IO
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlin.uuid.ExperimentalUuidApi
import kotlin.uuid.Uuid

/** What the list is made from; [missing] names the recipes and foods that could not be loaded. */
data class ShoppingSources(
    val foods: List<PlanFood>,
    val recipes: List<PlanRecipe>,
    val missing: List<String>,
)

private const val ITEMS = "shopping_items"
private const val PREFS = "shopping_prefs"

/** The server's limit for a name. */
internal const val NAME_LIMIT = 200

/** The account's one shopping list and what it remembers, offline first like the meal plan. */
class ShoppingRepository(
    private val api: BissbilanzApi,
    private val db: UserDataDatabase,
    private val syncQueue: SyncQueue,
    private val json: Json,
    private val errorReporter: ErrorReporter,
    private val appModeManager: AppModeManager,
    private val recipeRepo: RecipeRepository,
) {
    private val queries get() = db.userDataDatabaseQueries

    fun items(): Flow<List<PlanItem>> =
        queries
            .selectAllShoppingItems()
            .asFlow()
            .mapToList(Dispatchers.IO)
            .map { rows -> rows.mapNotNull { json.decodeOrNull<PlanItem>(it.jsonData) } }

    fun prefs(): Flow<List<PlanPref>> =
        queries
            .selectAllShoppingPrefs()
            .asFlow()
            .mapToList(Dispatchers.IO)
            .map { rows -> rows.mapNotNull { json.decodeOrNull<PlanPref>(it.jsonData) } }

    suspend fun itemsOnce(): List<PlanItem> =
        withContext(Dispatchers.IO) {
            queries.selectAllShoppingItems().executeAsList().mapNotNull { json.decodeOrNull<PlanItem>(it.jsonData) }
        }

    suspend fun prefsOnce(): List<PlanPref> =
        withContext(Dispatchers.IO) {
            queries.selectAllShoppingPrefs().executeAsList().mapNotNull { json.decodeOrNull<PlanPref>(it.jsonData) }
        }

    /** Replaces the cached list with the server's, keeping what still has a change to upload. */
    suspend fun refresh() {
        if (appModeManager.isLocal) return
        val list = api.getShoppingList()
        val pendingItems = pendingIds(ITEMS)
        val pendingPrefs = pendingIds(PREFS)
        withContext(Dispatchers.IO) {
            queries.transaction {
                val kept =
                    queries
                        .selectAllShoppingItems()
                        .executeAsList()
                        .filter { it.id in pendingItems }
                        .mapNotNull { json.decodeOrNull<PlanItem>(it.jsonData) }
                val keptPrefs =
                    queries
                        .selectAllShoppingPrefs()
                        .executeAsList()
                        .filter { it.key in pendingPrefs }
                        .mapNotNull { json.decodeOrNull<PlanPref>(it.jsonData) }
                queries.clearAllShoppingItems()
                queries.clearAllShoppingPrefs()
                list.items.filterNot { it.id in pendingItems }.forEach { cache(it.toPlan()) }
                list.prefs.filterNot { it.key in pendingPrefs }.forEach { cache(it.toPlan()) }
                kept.forEach(::cache)
                keptPrefs.forEach(::cache)
            }
        }
    }

    /** Adds what the user typed; null when there is nothing to read. */
    @OptIn(ExperimentalUuidApi::class)
    suspend fun addOwn(text: String): PlanItem? {
        val parsed = ownShoppingItem(text, Uuid.random().toString(), prefsOnce()) ?: return null
        val item = parsed.copy(name = parsed.name.take(NAME_LIMIT), key = parsed.key.take(NAME_LIMIT))
        upsert(item)
        return item
    }

    private suspend fun upsert(item: PlanItem) {
        withContext(Dispatchers.IO) { cache(item) }
        val body =
            ShoppingItemUpsert(
                id = item.id,
                name = item.name,
                key = item.key,
                category = item.category,
                amount = item.amount,
                unit = item.unit?.let { unit -> ShoppingItemUpsert.Unit.entries.firstOrNull { it.value == unit } },
                count = item.count,
                fromPlan = item.fromPlan,
                uses = item.uses.map { it.toInput() },
                checked = item.checked,
            )
        syncQueue.enqueue(SyncOperation.UpsertShoppingItem(item.id, json.encodeToString(body)))
    }

    /** Stores [next] and queues what differs from [current]. */
    private suspend fun patch(
        current: PlanItem,
        next: PlanItem,
    ) {
        if (current == next) return
        withContext(Dispatchers.IO) { cache(next) }
        val body =
            ShoppingItemUpdate(
                name = next.name.takeIf { it != current.name },
                key = next.key.takeIf { it != current.key },
                amount = next.amount.takeIf { it != current.amount },
                unit =
                    next.unit
                        .takeIf { it != current.unit }
                        ?.let { unit -> ShoppingItemUpdate.Unit.entries.firstOrNull { it.value == unit } },
                count = next.count.takeIf { it != current.count },
                category = next.category.takeIf { it != current.category },
                fromPlan = next.fromPlan.takeIf { it != current.fromPlan },
                uses = next.uses.takeIf { it != current.uses }?.map { it.toInput() },
                checked = next.checked.takeIf { it != current.checked },
            )
        val cleared =
            listOfNotNull(
                "amount".takeIf { current.amount != null && next.amount == null },
                "unit".takeIf { current.unit != null && next.unit == null },
                "count".takeIf { current.count != null && next.count == null },
            )
        syncQueue.enqueue(SyncOperation.UpdateShoppingItem(next.id, json.encodeToString(body), cleared))
    }

    private fun item(id: String): PlanItem? =
        queries.selectShoppingItem(id).executeAsOneOrNull()?.let { json.decodeOrNull<PlanItem>(it.jsonData) }

    suspend fun setChecked(
        ids: Collection<String>,
        checked: Boolean,
    ) = ids.forEach { id ->
        val current = withContext(Dispatchers.IO) { item(id) } ?: return@forEach
        patch(current, current.copy(checked = checked))
    }

    /**
     * What the user changed by hand. A renamed or moved item of the plan is remembered for
     * its food; an own item only remembers its department.
     */
    suspend fun edit(
        id: String,
        name: String,
        amount: Double?,
        unit: String?,
        count: Double?,
        category: String,
    ) {
        val current = withContext(Dispatchers.IO) { item(id) } ?: return
        val trimmed = name.trim().take(NAME_LIMIT).ifEmpty { current.name }
        val next =
            current.copy(
                name = trimmed,
                key = if (current.fromPlan) current.key else normalizeText(trimmed).take(NAME_LIMIT),
                amount = amount,
                unit = unit.takeIf { amount != null },
                count = count,
                category = category,
            )
        patch(current, next)
        val renamed = current.fromPlan && next.name != current.name
        val moved = next.category != current.category
        if (renamed || moved) {
            setPref(
                key = nameKey(next.key),
                name = next.name.takeIf { renamed },
                category = next.category.takeIf { moved },
            )
        }
    }

    /** "I still have it": the food stays off the list from now on. */
    suspend fun stillHave(id: String) {
        val current = withContext(Dispatchers.IO) { item(id) } ?: return
        setPref(nameKey(current.key), pantry = true)
        delete(listOf(id))
    }

    suspend fun delete(ids: Collection<String>) {
        ids.forEach { id ->
            withContext(Dispatchers.IO) { queries.deleteShoppingItem(id) }
            syncQueue.removeByAffected(ITEMS, id)
            syncQueue.enqueue(SyncOperation.DeleteShoppingItem(id))
        }
    }

    /** An absent value keeps what is remembered, a key in [cleared] forgets it. */
    suspend fun setPref(
        key: String,
        name: String? = null,
        category: String? = null,
        pantry: Boolean? = null,
        cleared: Set<String> = emptySet(),
    ) {
        withContext(Dispatchers.IO) {
            val current =
                queries.selectShoppingPref(key).executeAsOneOrNull()?.let { json.decodeOrNull<PlanPref>(it.jsonData) }
                    ?: PlanPref(key)
            cache(
                PlanPref(
                    key = key,
                    name = if ("name" in cleared) null else name ?: current.name,
                    category = if ("category" in cleared) null else category ?: current.category,
                    pantry = if ("pantry" in cleared) null else pantry ?: current.pantry,
                ),
            )
        }
        val body = ShoppingPrefSet(key = key, name = name, category = category, pantry = pantry)
        syncQueue.enqueue(SyncOperation.SetShoppingPref(key, json.encodeToString(body), cleared.toList()))
    }

    /** Applies what `rebuildShoppingList` worked out. */
    suspend fun apply(changes: ShoppingChanges) {
        delete(changes.remove)
        changes.create.forEach { upsert(it) }
        changes.update.forEach { next ->
            val current = withContext(Dispatchers.IO) { item(next.id) }
            if (current == null) upsert(next) else patch(current, next)
        }
    }

    /** The foods and recipes [meals] need, from this device or else from the server. */
    suspend fun sources(
        meals: List<PlanMeal>,
        fresh: Boolean = false,
    ): ShoppingSources =
        withContext(Dispatchers.IO) {
            val missing = mutableListOf<String>()
            val recipes =
                meals.filter { it.recipeId != null }.distinctBy { it.recipeId }.mapNotNull { meal ->
                    recipe(meal.recipeId!!, fresh).also { if (it == null) missing += meal.name }
                }
            val foodIds =
                meals.mapNotNull { it.foodId } + recipes.flatMap { recipe -> recipe.ingredients.map { it.foodId } }
            val foods =
                foodIds.distinct().mapNotNull { id ->
                    food(id).also { food ->
                        if (food == null) {
                            missing += meals.firstOrNull { it.foodId == id }?.name
                                ?: recipes.first { recipe -> recipe.ingredients.any { it.foodId == id } }.name
                        }
                    }
                }
            ShoppingSources(foods.map { it.toPlanFood() }, recipes.map { it.toPlanRecipe() }, missing.distinct())
        }

    /** [fresh] asks the server even for a recipe this device has, since its ingredients may have changed since. */
    private suspend fun recipe(
        id: String,
        fresh: Boolean,
    ): Recipe? {
        val cached = queries.selectRecipeById(id).executeAsOneOrNull()?.let { json.decodeOrNull<Recipe>(it.jsonData) }
        // The recipe list carries no ingredients, so a cached recipe without any was never opened.
        if (cached != null && cached.ingredients.isNotEmpty() && !fresh) return cached
        return fetch { recipeRepo.getRecipe(id) }?.takeIf { it.ingredients.isNotEmpty() } ?: cached?.takeIf { it.ingredients.isNotEmpty() }
    }

    private suspend fun food(id: String): Food? =
        queries.selectFoodById(id).executeAsOneOrNull()?.let { json.decodeOrNull<Food>(it.jsonData) }
            ?: fetch { api.getFood(id) }

    private suspend fun <T> fetch(load: suspend () -> T): T? {
        if (appModeManager.isLocal) return null
        return try {
            load()
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
            null
        }
    }

    private fun cache(item: PlanItem) = queries.insertShoppingItem(item.id, json.encodeToString(item))

    private fun cache(pref: PlanPref) = queries.insertShoppingPref(pref.key, json.encodeToString(pref))

    private suspend fun pendingIds(table: String): Set<String> =
        syncQueue
            .all()
            .filter { it.operation.affectedTable == table }
            .mapNotNullTo(mutableSetOf()) { it.operation.affectedId }
}
