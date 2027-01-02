package com.bissbilanz.fixtures

import app.cash.sqldelight.driver.jdbc.sqlite.JdbcSqliteDriver
import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.cache.BissbilanzDatabase
import com.bissbilanz.sync.ConnectivityProvider
import com.bissbilanz.sync.ParkReason
import com.bissbilanz.sync.SyncManager
import com.bissbilanz.sync.SyncOperation
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.test.appModeManager
import com.bissbilanz.test.fixedServerConfig
import com.bissbilanz.test.inMemoryUserDataDatabase
import com.bissbilanz.test.signedInAuthManager
import com.bissbilanz.training.TrainingKind
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.fail

/**
 * Every [SyncOperation] the app queues, drained by the real [SyncManager] through the real
 * [BissbilanzApi] against a mock engine that answers with the server-generated response in
 * tests/fixtures/sync. The request the client sends must be the fixture's operation (so the
 * endpoint each operation uses is derived, not hand-mapped), a success must leave the queue
 * empty without an error, and each generated error body (404, 409, 400) must end the way the
 * app means it to: dropped, dropped with a conflict notice, or parked with its reason. A new
 * subclass without a sample here, or a sample whose endpoint has no fixture, fails.
 */
class SyncWriteFixturesTest {
    private class Recorder : ErrorReporter {
        val captured = mutableListOf<Throwable>()

        override fun captureException(e: Throwable) {
            captured += e
        }
    }

    private class Outcome(
        val requests: List<String>,
        val queue: String,
        val failureReason: String?,
        val conflictNotice: Boolean,
        val errors: List<String>,
        val captured: List<Throwable>,
    )

    private class Sample(
        val file: String,
        val build: (JsonObject) -> SyncOperation,
    )

    @Test
    fun everyQueuedOperationReachesItsFixtureEndpointAndDrains() {
        val subclasses =
            SyncOperation::class.java.declaredClasses
                .filter { SyncOperation::class.java.isAssignableFrom(it) && it != SyncOperation::class.java }
                .map { it.simpleName }
                .toSet()
        val failures = mutableListOf<String>()
        val covered = mutableSetOf<String>()
        for (sample in SAMPLES) {
            val fixture = load(sample.file)
            val case =
                fixture
                    .getValue("cases")
                    .jsonArray
                    .map { it.jsonObject }
                    .first { it.variant == "server" && it.status < 300 }
            val op = sample.build(case.getValue("request").jsonObject)
            val name = op::class.java.simpleName
            covered += name
            try {
                val outcome = drain(op, case)
                val expected = expectedRequest(fixture.getValue("operation").jsonPrimitive.content, case)
                if (outcome.requests != listOf(expected)) failures += "$name: sent ${outcome.requests}, the fixture is $expected"
                if (outcome.queue != "removed" || outcome.errors.isNotEmpty() || outcome.captured.isNotEmpty()) {
                    failures += "$name: queue ${outcome.queue}, errors ${outcome.errors}, captured ${outcome.captured}"
                }
            } catch (e: Exception) {
                failures += "$name: threw $e"
            }
        }
        assertEquals(subclasses, covered, "every SyncOperation subclass needs exactly one sample here")
        if (failures.isNotEmpty()) fail("Queued operations against the sync fixtures:\n" + failures.joinToString("\n"))
    }

    @Test
    fun everyGeneratedErrorResponseEndsTheWayTheAppMeansIt() {
        val failures = mutableListOf<String>()
        val seen = mutableSetOf<String>()
        for (file in manifest()) {
            val fixture = load(file)
            val sample = SAMPLES.firstOrNull { it.file == file }
            for (case in fixture
                .getValue("cases")
                .jsonArray
                .map { it.jsonObject }
                .filter { it.status >= 400 }) {
                val key = "$file ${case.name}"
                seen += key
                val expected = ERROR_OUTCOMES[key]
                if (expected == null || sample == null) {
                    failures += "$key: no expected outcome or no sample for ${fixture["operation"]}"
                    continue
                }
                try {
                    val outcome = drain(sample.build(case.getValue("request").jsonObject), case)
                    val actual =
                        when (outcome.queue) {
                            "parked" -> "parked: ${outcome.failureReason}"
                            "removed" -> if (outcome.conflictNotice) "removed with a conflict notice" else "removed"
                            else -> outcome.queue
                        }
                    if (actual != expected) failures += "$key: expected $expected, got $actual"
                    if (outcome.captured.isNotEmpty()) failures += "$key: reported ${outcome.captured}"
                } catch (e: Exception) {
                    failures += "$key: threw $e"
                }
            }
        }
        assertEquals(emptySet(), ERROR_OUTCOMES.keys - seen, "ERROR_OUTCOMES entries no fixture has any more")
        if (failures.isNotEmpty()) fail("Error responses against the sync fixtures:\n" + failures.joinToString("\n"))
    }

    private fun drain(
        op: SyncOperation,
        case: JsonObject,
    ): Outcome =
        runBlocking {
            val requests = mutableListOf<String>()
            val status = case.status
            val body = case.getValue("body")
            val recorded = case["headers"]?.jsonObject.orEmpty().mapValues { listOf(it.value.jsonPrimitive.content) }
            val api =
                BissbilanzApi(
                    serverConfig = fixedServerConfig("https://api.example.com"),
                    authManager = signedInAuthManager(),
                    engine =
                        MockEngine { request ->
                            val query = request.url.encodedQuery
                            requests += "${request.method.value} ${request.url.encodedPath}" + if (query.isEmpty()) "" else "?$query"
                            respond(
                                if (body is JsonNull) "" else body.toString(),
                                HttpStatusCode.fromValue(status),
                                headersOf(*(recorded + ("Content-Type" to listOf("application/json"))).toList().toTypedArray()),
                            )
                        },
                )
            val driver = JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY)
            BissbilanzDatabase.Schema.create(driver)
            val syncQueue = SyncQueue(BissbilanzDatabase(driver), api.json, appModeManager())
            val connectivity = mockk<ConnectivityProvider>()
            every { connectivity.isOnline } returns MutableStateFlow(true)
            val reporter = Recorder()
            val manager = SyncManager(syncQueue, connectivity, api, inMemoryUserDataDatabase(), api.json, reporter, appModeManager())

            syncQueue.enqueue(op)
            manager.syncPendingQueue()

            val rows = syncQueue.all()
            val queue =
                when {
                    rows.isEmpty() -> "removed"
                    rows.size == 1 && rows.single().failedAt != null -> "parked"
                    else -> "kept(${rows.map { it.retryCount }})"
                }
            Outcome(
                requests,
                queue,
                rows.singleOrNull()?.failureReason,
                manager.state.value.conflictNotices
                    .isNotEmpty(),
                manager.state.value.errors,
                reporter.captured,
            )
        }

    private fun expectedRequest(
        operation: String,
        case: JsonObject,
    ): String {
        val (method, template) = operation.split(" ")
        val request = case.getValue("request").jsonObject
        val params = request["path"]?.jsonObject.orEmpty()
        val path = params.entries.fold(template) { acc, (key, value) -> acc.replace("{$key}", value.jsonPrimitive.content) }
        val query =
            request["query"]
                ?.jsonObject
                .orEmpty()
                .entries
                .joinToString("&") { "${it.key}=${it.value.jsonPrimitive.content}" }
        return "$method $path" + if (query.isEmpty()) "" else "?$query"
    }

    private val JsonObject.name get() = getValue("name").jsonPrimitive.content
    private val JsonObject.variant get() = getValue("variant").jsonPrimitive.content
    private val JsonObject.status get() = getValue("status").jsonPrimitive.content.toInt()

    private companion object {
        const val DIR = "../../tests/fixtures/sync"
        val reader = kotlinx.serialization.json.Json

        fun load(file: String): JsonObject = reader.parseToJsonElement(File("$DIR/$file").readText()).jsonObject

        fun manifest(): List<String> = load("sync-manifest.json").getValue("responses").jsonArray.map { it.jsonPrimitive.content }

        val JsonObject.id get() =
            getValue("path")
                .jsonObject
                .getValue("id")
                .jsonPrimitive.content
        val JsonObject.body get() = getValue("body").toString()
        val JsonObject.cleared get() =
            getValue("body")
                .jsonObject
                .filterValues { it is JsonNull }
                .keys
                .toList()

        fun JsonObject.labels(): List<String> =
            getValue("body")
                .jsonObject
                .getValue("labels")
                .jsonArray
                .map { it.jsonPrimitive.content }

        /**
         * The whole stored row with the request's changes on top: FoodRepository and
         * SupplementRepository queue an edit as a full create body.
         */
        fun edited(
            request: JsonObject,
            file: String,
            rows: (JsonObject) -> List<JsonElement>,
        ): String {
            val stored =
                load(file)
                    .getValue("cases")
                    .jsonArray
                    .flatMap { rows(it.jsonObject.getValue("body").jsonObject) }
                    .map { it.jsonObject }
                    .first { it.getValue("id").jsonPrimitive.content == request.id }
            return JsonObject(stored + request.getValue("body").jsonObject).toString()
        }

        fun editedFood(request: JsonObject) = edited(request, "sync-response-get-api-foods-id.json") { listOf(it.getValue("food")) }

        fun editedSupplement(request: JsonObject) =
            edited(request, "sync-response-get-api-supplements.json") { it.getValue("supplements").jsonArray }

        fun bodyText(
            request: JsonObject,
            key: String,
        ): String =
            request
                .getValue("body")
                .jsonObject
                .getValue(key)
                .jsonPrimitive.content

        fun date(request: JsonObject): String =
            (
                request["path"]?.jsonObject?.get("date") ?: request["query"]?.jsonObject?.get("date")
                    ?: request.getValue("body").jsonObject.getValue("date")
            ).jsonPrimitive.content

        val SAMPLES =
            listOf(
                Sample("sync-response-post-api-foods.json") { SyncOperation.CreateFood(it.body, "temp_food") },
                Sample("sync-response-patch-api-foods-id.json") { SyncOperation.UpdateFood(it.id, editedFood(it), it.cleared) },
                Sample("sync-response-patch-api-foods-id.json") { SyncOperation.PatchFood(it.id, it.body, it.cleared) },
                Sample("sync-response-patch-api-foods-id.json") { SyncOperation.ToggleFavorite(it.id, true) },
                Sample("sync-response-patch-api-foods-id.json") { SyncOperation.SetFoodImage(it.id, "/uploads/fixture.webp") },
                Sample("sync-response-delete-api-foods-id.json") { SyncOperation.DeleteFood(it.id) },
                Sample("sync-response-put-api-foods-id-labels.json") { SyncOperation.SetFoodLabels(it.id, it.labels()) },
                Sample("sync-response-post-api-entries.json") { SyncOperation.CreateEntry(it.body, "temp_entry") },
                Sample("sync-response-patch-api-entries-id.json") { SyncOperation.UpdateEntry(it.id, it.body, it.cleared) },
                Sample("sync-response-delete-api-entries-id.json") { SyncOperation.DeleteEntry(it.id) },
                Sample("sync-response-post-api-recipes.json") { SyncOperation.CreateRecipe(it.body, "temp_recipe") },
                Sample("sync-response-patch-api-recipes-id.json") { SyncOperation.UpdateRecipe(it.id, it.body, it.cleared) },
                Sample("sync-response-patch-api-recipes-id.json") { SyncOperation.SetRecipeImage(it.id, null) },
                Sample("sync-response-put-api-recipes-id-labels.json") { SyncOperation.SetRecipeLabels(it.id, it.labels()) },
                Sample("sync-response-delete-api-recipes-id.json") {
                    SyncOperation.DeleteRecipe(it.id, it["query"]?.jsonObject?.get("force") != null)
                },
                Sample("sync-response-post-api-goals.json") { SyncOperation.SetGoals(it.body) },
                Sample("sync-response-post-api-weight.json") { SyncOperation.CreateWeight(it.body, "temp_weight") },
                Sample("sync-response-patch-api-weight-id.json") { SyncOperation.UpdateWeight(it.id, it.body, it.cleared) },
                Sample("sync-response-delete-api-weight-id.json") { SyncOperation.DeleteWeight(it.id) },
                Sample("sync-response-post-api-fasts.json") {
                    SyncOperation.UpsertFast(
                        it
                            .getValue("body")
                            .jsonObject
                            .getValue("id")
                            .jsonPrimitive.content,
                        it.body,
                    )
                },
                Sample("sync-response-delete-api-fasts-id.json") { SyncOperation.DeleteFast(it.id) },
                Sample("sync-response-put-api-training-sessions-id.json") {
                    SyncOperation.UpsertTraining(TrainingKind.SESSION, it.id, it.body)
                },
                Sample("sync-response-put-api-training-exercises-id.json") {
                    SyncOperation.UpsertTraining(TrainingKind.EXERCISE, it.id, it.body)
                },
                Sample("sync-response-delete-api-training-sessions-id.json") {
                    SyncOperation.DeleteTraining(TrainingKind.SESSION, it.id)
                },
                Sample("sync-response-post-api-supplements.json") { SyncOperation.CreateSupplement(it.body, "temp_supplement") },
                Sample("sync-response-patch-api-supplements-id.json") {
                    SyncOperation.UpdateSupplement(it.id, editedSupplement(it), it.cleared)
                },
                Sample("sync-response-delete-api-supplements-id.json") { SyncOperation.DeleteSupplement(it.id) },
                Sample("sync-response-post-api-supplements-id-log.json") { SyncOperation.LogSupplement(it.id, date(it)) },
                Sample("sync-response-delete-api-supplements-id-log-date.json") { SyncOperation.UnlogSupplement(it.id, date(it)) },
                Sample("sync-response-put-api-day-properties.json") { SyncOperation.SetDayProperties(date(it), it.body, it.cleared) },
                Sample("sync-response-delete-api-day-properties.json") { SyncOperation.DeleteDayProperties(date(it)) },
                Sample("sync-response-patch-api-preferences.json") { SyncOperation.UpdatePreferences(it.body, it.cleared) },
                Sample("sync-response-post-api-sleep.json") { SyncOperation.CreateSleep(it.body, "temp_sleep") },
                Sample("sync-response-patch-api-sleep-id.json") { SyncOperation.UpdateSleep(it.id, it.body, it.cleared) },
                Sample("sync-response-delete-api-sleep-id.json") { SyncOperation.DeleteSleep(it.id) },
                Sample("sync-response-post-api-reminders.json") { SyncOperation.CreateReminder(it.body, "temp_reminder") },
                Sample("sync-response-patch-api-reminders-id.json") { SyncOperation.UpdateReminder(it.id, it.body) },
                Sample("sync-response-delete-api-reminders-id.json") { SyncOperation.DeleteReminder(it.id) },
                Sample("sync-response-post-api-meal-plan.json") { SyncOperation.UpsertPlannedMeal(bodyText(it, "id"), it.body) },
                Sample("sync-response-patch-api-meal-plan-id.json") { SyncOperation.UpdatePlannedMeal(it.id, it.body, it.cleared) },
                Sample("sync-response-delete-api-meal-plan-id.json") { SyncOperation.DeletePlannedMeal(it.id) },
                Sample("sync-response-post-api-shopping-items.json") { SyncOperation.UpsertShoppingItem(bodyText(it, "id"), it.body) },
                Sample("sync-response-patch-api-shopping-items-id.json") {
                    SyncOperation.UpdateShoppingItem(it.id, it.body, it.cleared)
                },
                Sample("sync-response-delete-api-shopping-items-id.json") { SyncOperation.DeleteShoppingItem(it.id) },
                Sample("sync-response-put-api-shopping-prefs.json") {
                    SyncOperation.SetShoppingPref(bodyText(it, "key"), it.body, it.cleared)
                },
            )

        /** How each generated error response must end, as `file case` to outcome. */
        val ERROR_OUTCOMES =
            mapOf(
                "sync-response-post-api-entries.json invalid" to "parked: HTTP 400",
                "sync-response-delete-api-recipes-id.json in_use" to "parked: ${ParkReason.CONFLICT}",
                "sync-response-delete-api-weight-id.json already_deleted" to "removed",
                "sync-response-patch-api-reminders-id.json stale" to "removed with a conflict notice",
                "sync-response-patch-api-meal-plan-id.json stale_409" to "removed with a conflict notice",
                "sync-response-delete-api-meal-plan-id.json already_deleted" to "removed",
                "sync-response-put-api-training-sessions-id.json stale" to "removed with a conflict notice",
                "sync-response-delete-api-training-sessions-id.json already_deleted" to "removed",
            )
    }
}
