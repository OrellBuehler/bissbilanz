package com.bissbilanz.fixtures

import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.generated.model.EntryCreate
import com.bissbilanz.api.generated.model.EntryUpdate
import com.bissbilanz.api.generated.model.FoodCreate
import com.bissbilanz.test.fixedServerConfig
import com.bissbilanz.test.signedInAuthManager
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.content.TextContent
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import kotlin.test.Test
import kotlin.test.fail

/**
 * The Android side of tests/fixtures/sync/sync-requests.json: each fixture body is decoded
 * into the generated request DTO the app queues (a food edit as the whole stored food with
 * the changes on top and its nulls as the cleared keys, as FoodRepository queues it), sent
 * through [BissbilanzApi] against a mock engine that answers with the server's own
 * generated response, and the body on the
 * wire must match the fixture. This checks the DTO codecs, the Json configuration and the
 * client's request building, not the repositories that fill the DTOs. A PATCH has to carry
 * every fixture key with its value, an explicit null included, since an absent key keeps
 * the stored value; for a POST, absent and null mean the same. A case with a `kotlin`
 * divergence must produce exactly the problems it lists, so a partial fix or a new gap fails.
 */
class SyncRequestFixturesTest {
    private val sent = mutableListOf<Pair<String, String>>()
    private var reply: Pair<Int, String> = 204 to ""

    private val api =
        BissbilanzApi(
            serverConfig = fixedServerConfig("https://api.example.com"),
            authManager = signedInAuthManager(),
            engine =
                MockEngine { request ->
                    val body = (request.body as? TextContent)?.text ?: ""
                    sent += "${request.method.value} ${request.url.encodedPath}" to body
                    respond(
                        reply.second,
                        HttpStatusCode.fromValue(reply.first),
                        headersOf("Content-Type", "application/json"),
                    )
                },
        )
    private val json: Json = api.json

    @Test
    fun apiClientEncodesEveryFixtureBody() =
        runBlocking {
            val failures = mutableListOf<String>()
            for (case in load("sync-requests.json").getValue("cases").jsonArray.map { it.jsonObject }) {
                val name = case.getValue("name").jsonPrimitive.content
                val operation = case.getValue("operation").jsonPrimitive.content
                val divergence =
                    case["divergences"]?.jsonArray.orEmpty().map { it.jsonObject }.firstOrNull {
                        it.getValue("platform").jsonPrimitive.content == "kotlin"
                    }
                val expected =
                    divergence
                        ?.getValue("problems")
                        ?.jsonArray
                        ?.map { it.jsonPrimitive.content }
                        ?.sorted()
                        .orEmpty()
                try {
                    val problems = check(case, operation).sorted()
                    when {
                        divergence != null && problems.isEmpty() -> failures += "$name: matches now, drop its kotlin divergence"
                        problems != expected ->
                            failures +=
                                "$name: expected problems $expected, got $problems (sent ${sent.map { it.second }})"
                    }
                } catch (e: Exception) {
                    failures += "$name: threw $e"
                }
            }
            if (failures.isNotEmpty()) {
                fail("Kotlin requests diverged from sync-requests.json:\n" + failures.joinToString("\n"))
            }
        }

    private suspend fun check(
        case: JsonObject,
        operation: String,
    ): List<String> {
        sent.clear()
        reply = serverReply(operation)
        val id =
            case["path"]
                ?.jsonObject
                ?.get("id")
                ?.jsonPrimitive
                ?.content ?: ""
        val body = case["body"] as? JsonObject
        when (operation) {
            "POST /api/entries" -> api.createEntry(json.decodeFromJsonElement(EntryCreate.serializer(), body!!))
            "PATCH /api/entries/{id}" ->
                api.updateEntry(
                    id,
                    json.decodeFromJsonElement(EntryUpdate.serializer(), body!!),
                    clearedKeys = body.filterValues { it is JsonNull }.keys,
                )
            "DELETE /api/entries/{id}" -> api.deleteEntry(id)
            "POST /api/foods" -> api.createFood(json.decodeFromJsonElement(FoodCreate.serializer(), body!!))
            "PATCH /api/foods/{id}" ->
                api.updateFood(id, editedFood(id, body!!), clearedKeys = body.filterValues { it is JsonNull }.keys)
            "DELETE /api/foods/{id}" -> api.deleteFood(id)
            else -> return listOf("no Kotlin writer for $operation")
        }
        val (method, template) = operation.split(" ")
        val expectedPath = template.replace("{id}", id)
        val request = sent.singleOrNull() ?: return listOf("sent ${sent.map { it.first }}")
        if (request.first != "$method $expectedPath") return listOf("sent ${request.first}")
        if (body == null) return emptyList()
        val unchanged = if (operation == "PATCH /api/foods/{id}") storedFood(id) else JsonObject(emptyMap())
        return mismatches(json.parseToJsonElement(request.second).jsonObject, body, method == "PATCH", unchanged)
    }

    /** The app edits a food by uploading the whole stored food with the user's changes on top. */
    private fun editedFood(
        id: String,
        changes: JsonObject,
    ): FoodCreate = json.decodeFromJsonElement(FoodCreate.serializer(), JsonObject(storedFood(id) + changes))

    private fun storedFood(id: String): JsonObject =
        load("sync-response-get-api-foods-id.json")
            .getValue("cases")
            .jsonArray
            .map {
                it.jsonObject
                    .getValue("body")
                    .jsonObject
                    .getValue("food")
                    .jsonObject
            }.first { it.getValue("id").jsonPrimitive.content == id }

    /**
     * A key the fixture does not name passes only when it resends the stored value
     * unchanged. A null the fixture does not ask for is a clear the user never made, so a
     * PATCH may only send one for a field that is already empty.
     */
    private fun mismatches(
        sent: JsonObject,
        expected: JsonObject,
        patch: Boolean,
        unchanged: JsonObject,
    ): List<String> {
        val out = mutableListOf<String>()
        for ((key, value) in expected) {
            val actual = sent[key]
            when {
                patch && value is JsonNull && actual == null -> out += "$key: left out instead of null"
                !same(actual, value) -> out += "$key: sent a different value"
            }
        }
        for ((key, value) in sent) {
            if (key in expected) continue
            val stored = unchanged[key]
            when {
                value is JsonNull -> if (patch && stored !is JsonNull) out += "$key: sent null but the fixture clears nothing there"
                !same(value, stored ?: JsonNull) -> out += "$key: sent but not in the fixture"
            }
        }
        return out
    }

    private fun same(
        actual: JsonElement?,
        expected: JsonElement,
    ): Boolean {
        if (expected is JsonNull) return actual == null || actual is JsonNull
        if (expected is JsonPrimitive && !expected.isString && actual is JsonPrimitive && !actual.isString) {
            return actual.doubleOrNull == expected.doubleOrNull || actual.content == expected.content
        }
        return actual == expected
    }

    private fun serverReply(operation: String): Pair<Int, String> {
        val (method, template) = operation.split(" ")
        val file =
            "sync-response-${method.lowercase()}-" +
                template
                    .drop(1)
                    .replace("{", "")
                    .replace("}", "")
                    .replace("/", "-") + ".json"
        val first =
            load(file)
                .getValue("cases")
                .jsonArray
                .first()
                .jsonObject
        val status = first.getValue("status").jsonPrimitive.intOrNull ?: 200
        val body = first.getValue("body")
        return status to if (body is JsonNull) "" else body.toString()
    }

    private fun load(file: String): JsonObject = json.parseToJsonElement(File("../../tests/fixtures/sync/$file").readText()).jsonObject
}
