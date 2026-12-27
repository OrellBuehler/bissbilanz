package com.bissbilanz.fixtures

import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.mode.AppMode
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.GoalsRepository
import com.bissbilanz.repository.MealPlanRepository
import com.bissbilanz.repository.RecipeRepository
import com.bissbilanz.repository.ShoppingRepository
import com.bissbilanz.repository.SleepRepository
import com.bissbilanz.repository.SupplementRepository
import com.bissbilanz.repository.TrainingRepository
import com.bissbilanz.repository.WeightRepository
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.test.appModeManager
import com.bissbilanz.test.fixedServerConfig
import com.bissbilanz.test.inMemoryCacheDatabase
import com.bissbilanz.test.inMemoryUserDataDatabase
import com.bissbilanz.test.signedInAuthManager
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import io.mockk.mockk
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.serializer
import java.io.File
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.fail

/**
 * Refreshes each repository from a server-generated fixture (tests/fixtures/sync) through
 * the real [BissbilanzApi], the repository's mapping and the in-memory SQLDelight store,
 * then reads the rows back the way the app does and compares every field the server sent
 * with what was stored. A field the app does not keep must be listed in [NOT_STORED] with
 * its reason; anything else missing or changed fails. [SyncPayloadFixturesTest] covers the
 * DTOs on their own; this covers what the repositories make of them.
 */
class SyncRefreshFixturesTest {
    private class Recorder : ErrorReporter {
        val captured = mutableListOf<Throwable>()

        override fun captureException(e: Throwable) {
            captured += e
        }
    }

    private val routes = mutableMapOf<String, JsonElement>()
    private val reporter = Recorder()
    private val api =
        BissbilanzApi(
            serverConfig = fixedServerConfig("https://api.example.com"),
            authManager = signedInAuthManager(),
            engine =
                MockEngine { request ->
                    val body = routes["${request.method.value} ${request.url.encodedPath}"]
                    if (body == null) {
                        respond("""{"error":"unscripted"}""", HttpStatusCode.NotFound, headersOf("Content-Type", "application/json"))
                    } else {
                        respond(body.toString(), HttpStatusCode.OK, headersOf("Content-Type", "application/json"))
                    }
                },
        )
    private val json = api.json
    private val withDefaults = Json(from = json) { encodeDefaults = true }
    private val db = inMemoryUserDataDatabase()
    private val cacheDb = inMemoryCacheDatabase()
    private val mode = appModeManager(AppMode.SYNCED)
    private val queue = SyncQueue(cacheDb, json, mode)
    private val dropped = mutableSetOf<String>()
    private val failures = mutableListOf<String>()

    @Test
    fun repositoriesStoreWhatTheServerSent() =
        runBlocking {
            entries()
            foods()
            recipes()
            weight()
            sleep()
            supplements()
            goals()
            mealPlan()
            shopping()
            training()
            if (reporter.captured.isNotEmpty()) failures += "reported ${reporter.captured}"
            val stale = NOT_STORED.keys - dropped
            if (stale.isNotEmpty()) failures += "NOT_STORED entries no fixture exercises any more: $stale"
            if (failures.isNotEmpty()) fail("Repositories lost or changed server data:\n" + failures.joinToString("\n"))
        }

    private suspend fun entries() {
        val case = serverCase("sync-response-get-api-entries.json", "day")
        val date =
            case
                .getValue("request")
                .jsonObject
                .getValue("query")
                .jsonObject
                .getValue("date")
                .jsonPrimitive.content
        routes["GET /api/entries"] = case.getValue("body")
        val repository = EntryRepository(api, db, cacheDb, queue, json, reporter, mode)
        repository.refresh(date)
        compareRows("entry", items(case, "entries"), repository.entriesByDateOnce(date).map { encode(it) })
    }

    private suspend fun foods() {
        val repository =
            FoodRepository(
                api,
                db,
                cacheDb,
                queue,
                json,
                reporter,
                mode,
                mockk(relaxed = true),
                mockk(relaxed = true),
                Dispatchers.Unconfined,
            )
        val cases = serverCases("sync-response-get-api-foods-id.json")
        for (case in cases) {
            val id =
                case
                    .getValue("request")
                    .jsonObject
                    .getValue("path")
                    .jsonObject
                    .getValue("id")
                    .jsonPrimitive.content
            routes["GET /api/foods/$id"] = case.getValue("body")
            repository.getFood(id)
        }
        for (case in cases) {
            val sent =
                case
                    .getValue("body")
                    .jsonObject
                    .getValue("food")
                    .jsonObject
            compareRows("food", listOf(sent), listOfNotNull(repository.getFoodCached(sent.id)?.let { encode(it) }))
        }
    }

    private suspend fun recipes() {
        val list = serverCase("sync-response-get-api-recipes.json", "list")
        routes["GET /api/recipes"] = list.getValue("body")
        val repository = RecipeRepository(api, db, cacheDb, queue, json, reporter, mode)
        repository.refresh()
        val listed = repository.allRecipes().first().map { perServingToTotals(encode(it)) }
        compareRows("recipe_summary", items(list, "recipes"), listed)

        val details = serverCases("sync-response-get-api-recipes-id.json")
        for (case in details) {
            val recipe = case.getValue("body").jsonObject.getValue("recipe")
            routes["GET /api/recipes/${recipe.jsonObject.id}"] = case.getValue("body")
            val stored = repository.getRecipe(recipe.jsonObject.id)
            val cached = listOfNotNull(repository.getRecipeCached(stored.id)?.let { perServingToTotals(encode(it)) })
            compareRows("recipe", listOf(recipe.jsonObject), cached)
        }
    }

    private suspend fun weight() {
        val case = serverCases("sync-response-get-api-weight.json").first()
        routes["GET /api/weight"] = case.getValue("body")
        val repository = WeightRepository(api, db, cacheDb, queue, json, reporter, mode)
        repository.refresh()
        compareRows("weight", items(case, "entries"), repository.entries().first().map { encode(it) })
    }

    private suspend fun sleep() {
        val case = serverCases("sync-response-get-api-sleep.json").first()
        routes["GET /api/sleep"] = case.getValue("body")
        val repository = SleepRepository(api, db, cacheDb, queue, json, reporter, mode)
        repository.refresh()
        compareRows("sleep", items(case, "entries"), repository.entries().first().map { encode(it) })
    }

    private suspend fun supplements() {
        val case = serverCase("sync-response-get-api-supplements.json", "active")
        routes["GET /api/supplements"] = case.getValue("body")
        val repository = SupplementRepository(api, db, cacheDb, queue, json, reporter, mode)
        repository.refresh()
        compareRows("supplement", items(case, "supplements"), repository.supplements().first().map { encode(it) })
    }

    private suspend fun goals() {
        val case = serverCases("sync-response-get-api-goals.json").first { it.getValue("body").jsonObject["goals"] !is JsonNull }
        routes["GET /api/goals"] = case.getValue("body")
        val repository = GoalsRepository(api, db, cacheDb, queue, json, mode)
        repository.refresh()
        val stored = repository.goals().first()
        val sent =
            case
                .getValue("body")
                .jsonObject
                .getValue("goals")
                .jsonObject
        compareRows("goals", listOf(sent), listOfNotNull(stored?.let { encode(it) }))
    }

    private suspend fun mealPlan() {
        val case = serverCase("sync-response-get-api-meal-plan.json", "week")
        val query =
            case
                .getValue("request")
                .jsonObject
                .getValue("query")
                .jsonObject
        val from = query.getValue("from").jsonPrimitive.content
        val to = query.getValue("to").jsonPrimitive.content
        routes["GET /api/meal-plan"] = case.getValue("body")
        val repository = MealPlanRepository(api, db, queue, json, reporter, mode)
        repository.refresh(from, to)
        compareRows("planned_meal", items(case, "meals"), repository.mealsOnce(from, to).map { encode(it) })
    }

    private suspend fun shopping() {
        val case = serverCases("sync-response-get-api-shopping.json").first()
        routes["GET /api/shopping"] = case.getValue("body")
        val repository =
            ShoppingRepository(api, db, queue, json, reporter, mode, RecipeRepository(api, db, cacheDb, queue, json, reporter, mode))
        repository.refresh()
        compareRows("shopping_item", items(case, "items"), repository.itemsOnce().map { encode(it) })
        val prefs = repository.prefsOnce().associateBy { it.key }
        for (sent in items(case, "prefs")) {
            val stored = prefs[sent.getValue("key").jsonPrimitive.content]
            compare("shopping_pref", sent, stored?.let { encode(it) }, "")
        }
    }

    private suspend fun training() {
        val sessions = serverCase("sync-response-get-api-training-sessions.json", "since")
        val exercises = serverCase("sync-response-get-api-training-exercises.json", "all")
        routes["GET /api/training/sessions"] = sessions.getValue("body")
        routes["GET /api/training/exercises"] = exercises.getValue("body")
        val repository = TrainingRepository(api, db, cacheDb, queue, json, reporter, mode)
        repository.refresh()
        compareRows("workout", items(sessions, "sessions"), repository.sessions().first().map { encode(it) })
        compareRows("exercise", items(exercises, "exercises"), repository.exercises().first().map { encode(it) })
    }

    private inline fun <reified T> encode(value: T): JsonObject = withDefaults.encodeToJsonElement(serializer<T>(), value).jsonObject

    /** The repositories keep recipe macros per serving; the server sends whole-recipe totals. */
    private fun perServingToTotals(recipe: JsonObject): JsonObject {
        val servings = recipe["totalServings"]?.jsonPrimitive?.doubleOrNull ?: return recipe
        return JsonObject(
            recipe.mapValues { (key, value) ->
                val number = (value as? JsonPrimitive)?.doubleOrNull
                if (key in MACROS && number != null) JsonPrimitive(number * servings) else value
            },
        )
    }

    /** Compares each sent row with the stored one. */
    private fun compareRows(
        model: String,
        sent: List<JsonObject>,
        stored: List<JsonObject>,
    ) {
        val key = { row: JsonObject -> (row["id"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: model }
        if (sent.isEmpty()) failures += "$model: the fixture has no rows"
        if (sent.map(key).sorted() != stored.map(key).sorted()) {
            failures += "$model: stored ids ${stored.map(key)}, sent ${sent.map(key)}"
        }
        for (item in sent) {
            val row = stored.firstOrNull { key(it) == key(item) } ?: continue
            compare(model, item, row, "")
        }
    }

    private fun compare(
        model: String,
        sent: JsonElement?,
        stored: JsonElement?,
        path: String,
    ) {
        val absent = { e: JsonElement? -> e == null || e is JsonNull }
        if (absent(sent)) return
        val key = "$model:$path"
        if (key in NOT_STORED) {
            dropped += key
            return
        }
        if (absent(stored)) {
            failures += "$key not stored (sent $sent)"
            return
        }
        when (sent) {
            is JsonObject -> {
                val other = stored as? JsonObject ?: return run { failures += "$key stored as $stored" }
                sent.keys.filter { it != FUTURE_FIELD }.forEach {
                    compare(model, sent[it], other[it], if (path.isEmpty()) it else "$path.$it")
                }
            }

            is JsonArray -> {
                val other = stored as? JsonArray
                if (other == null || other.size != sent.size) {
                    failures += "$key stored ${other?.size} elements, sent ${sent.size}"
                } else {
                    sent.indices.forEach { compare(model, sent[it], other[it], "$path[]") }
                }
            }

            is JsonPrimitive -> {
                val other = stored as? JsonPrimitive
                val same =
                    when {
                        other == null -> false
                        sent.isString -> other.isString && other.content == sent.content
                        sent.booleanOrNull != null -> other.booleanOrNull == sent.booleanOrNull
                        else -> {
                            val a = sent.doubleOrNull
                            val b = other.doubleOrNull
                            a != null && b != null && abs(a - b) <= 1e-6 * maxOf(1.0, abs(a))
                        }
                    }
                if (!same) failures += "$key stored as $stored, sent $sent"
            }

            else -> Unit
        }
    }

    private fun items(
        case: JsonObject,
        key: String,
    ): List<JsonObject> =
        case
            .getValue("body")
            .jsonObject
            .getValue(key)
            .jsonArray
            .map { it.jsonObject }

    private fun serverCases(file: String): List<JsonObject> =
        json
            .parseToJsonElement(File("$DIR/$file").readText())
            .jsonObject
            .getValue("cases")
            .jsonArray
            .map { it.jsonObject }
            .filter { it.getValue("variant").jsonPrimitive.content == "server" }

    private fun serverCase(
        file: String,
        name: String,
    ): JsonObject = serverCases(file).first { it.getValue("name").jsonPrimitive.content == name }

    private val JsonObject.id get() = getValue("id").jsonPrimitive.content

    private companion object {
        const val DIR = "../../tests/fixtures/sync"
        const val FUTURE_FIELD = "zzFutureField"
        val MACROS = setOf("calories", "protein", "carbs", "fat", "fiber")

        /** `model:path` of fields a repository does not keep, each with its reason. */
        val NOT_STORED: Map<String, String> =
            mapOf(
                "recipe_summary:stepCount" to
                    "the list's step count only decides whether cached steps are kept; RecipeDetail carries the steps",
                "goals:userId" to "the goals row is the signed-in user's own",
                "goals:updatedAt" to "goals carry no last-write-wins stamp locally; the queue stamps the edit time",
                "shopping_item:createdAt" to "the list is shown by department and name",
                "shopping_item:updatedAt" to "the queue stamps the edit time",
            )
    }
}
