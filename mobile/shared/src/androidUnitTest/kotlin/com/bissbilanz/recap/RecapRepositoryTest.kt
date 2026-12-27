package com.bissbilanz.recap

import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.UpdateGate
import com.bissbilanz.mode.AppMode
import com.bissbilanz.model.Entry
import com.bissbilanz.test.appModeManager
import com.bissbilanz.test.fixedServerConfig
import com.bissbilanz.test.inMemoryUserDataDatabase
import com.bissbilanz.test.signedInAuthManager
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpStatusCode
import io.ktor.http.content.TextContent
import io.ktor.http.headersOf
import kotlinx.coroutines.test.runTest
import kotlinx.datetime.DateTimeUnit
import kotlinx.datetime.LocalDate
import kotlinx.datetime.plus
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue

class RecapRepositoryTest {
    private val json = Json { ignoreUnknownKeys = true }
    private val db = inMemoryUserDataDatabase()
    private val archive = MemoryArchive()
    private val reported = mutableListOf<Throwable>()
    private val requests = mutableListOf<String>()
    private var today = "2026-12-31"
    private var status = HttpStatusCode.OK
    private var body = "{}"

    private class MemoryArchive : RecapArchive {
        val stored = mutableMapOf<Int, StoredRecap>()

        override fun years() = stored.keys.toList()

        override fun read(year: Int) = stored[year]

        override fun write(
            year: Int,
            recap: StoredRecap,
        ) {
            stored[year] = recap
        }

        override fun clear() = stored.clear()
    }

    private fun repository(mode: AppMode) =
        RecapRepository(
            api =
                BissbilanzApi(
                    serverConfig = fixedServerConfig("https://api.example.com"),
                    authManager = signedInAuthManager(),
                    updateGate = UpdateGate(),
                    engine =
                        MockEngine { request ->
                            val sent = (request.body as? TextContent)?.text.orEmpty()
                            requests += "${request.method.value} ${request.url.encodedPath} $sent".trim()
                            respond(body, status, headersOf("Content-Type", "application/json"))
                        },
                ),
            diary = RecapDiary(db, json) { emptyList() },
            archive = archive,
            json = json,
            appModeManager = appModeManager(mode),
            errorReporter =
                object : ErrorReporter {
                    override fun captureException(e: Throwable) {
                        reported += e
                    }
                },
            today = { today },
        )

    private fun logDays(
        year: Int,
        days: Int,
    ) = repeat(days) { day ->
        val date = LocalDate(year, 1, 1).plus(day, DateTimeUnit.DAY).toString()
        val entry = Entry(id = date, date = date, mealType = "Lunch", servings = 1.0, quickCalories = 500.0)
        db.userDataDatabaseQueries.insertEntry(
            date,
            date,
            "Lunch",
            1.0,
            null,
            null,
            null,
            0.0,
            0.0,
            0.0,
            0.0,
            0.0,
            json.encodeToString(entry),
            null,
            null,
        )
    }

    private fun RecapLoad.payload() = json.parseToJsonElement(assertIs<RecapLoad.Ready>(this).payload).jsonObject

    private fun recap(name: String) = JsonObject(mapOf("version" to JsonPrimitive(name)))

    @Test
    fun aLocalReviewOpensOn31DecemberWithEnoughDays() =
        runTest {
            val repository = repository(AppMode.LOCAL)
            logDays(2026, 59)
            assertEquals(emptyList(), repository.years())

            logDays(2026, 60)
            assertEquals(listOf(RecapYear(2026, preview = false)), repository.years())

            today = "2026-12-30"
            assertEquals(emptyList(), repository.years())
            assertEquals(RecapLoad.Missing, repository.load(2026))
            assertEquals(emptyList(), requests)
        }

    @Test
    fun aLocalReviewIsCalculatedAgainUntilItSettles() =
        runTest {
            val repository = repository(AppMode.LOCAL)
            logDays(2026, 60)
            assertTrue("input" in repository.load(2026).payload())

            repository.keep(2026, recap("first"))
            assertTrue("input" in repository.load(2026).payload())

            today = "2027-02-01"
            assertTrue("input" in repository.load(2026).payload())
            repository.keep(2026, recap("final"))
            repository.keep(2026, recap("late"))

            assertEquals(recap("final"), repository.load(2026).payload()["recap"])
            assertEquals(emptyList(), requests)
        }

    @Test
    fun aStoredLocalReviewOutlivesItsDiary() =
        runTest {
            archive.write(2026, StoredRecap(recap("kept"), settled = true))
            today = "2029-06-01"

            assertEquals(listOf(RecapYear(2026, preview = false)), repository(AppMode.LOCAL).years())
        }

    @Test
    fun theShareChoiceIsKeptAndCarriedIntoTheNextYear() =
        runTest {
            val repository = repository(AppMode.LOCAL)
            repository.keep(2026, recap("first"))
            repository.saveShareItems(2026, listOf("days"))
            repository.keep(2026, recap("second"))
            assertEquals(listOf("days"), archive.read(2026)?.shareItems)

            today = "2027-12-31"
            assertEquals("""["days"]""", repository.load(2027).payload()["shareItems"].toString())
        }

    @Test
    fun aSignedInReviewComesFromTheServer() =
        runTest {
            body = """{"year":2026,"preview":true,"finalized":false,"recap":{"version":1,"new":[1]},"shareItems":null}"""

            val load = repository(AppMode.SYNCED).load(2026)

            assertTrue(assertIs<RecapLoad.Ready>(load).preview)
            assertEquals("""{"version":1,"new":[1]}""", load.payload()["recap"].toString())
            assertEquals(JsonNull, load.payload()["shareItems"])
            assertEquals(listOf("GET /api/recaps/2026"), requests)
        }

    @Test
    fun aSignedInShareChoiceGoesToTheServerOnly() =
        runTest {
            body = """{"shareItems":["days","sleep"]}"""
            val repository = repository(AppMode.SYNCED)

            repository.saveShareItems(2026, listOf("days", "sleep"))
            repository.keep(2026, recap("ignored"))

            assertEquals(listOf("""PATCH /api/recaps/2026 {"shareItems":["days","sleep"]}"""), requests)
            assertNull(archive.read(2026))
        }

    @Test
    fun aServerWithoutReviewsHidesThem() =
        runTest {
            status = HttpStatusCode.NotFound
            val repository = repository(AppMode.SYNCED)

            assertEquals(emptyList(), repository.years())
            assertEquals(RecapLoad.Missing, repository.load(2026))
            assertEquals(emptyList(), reported)
        }

    @Test
    fun aServerErrorIsReportedAndCanBeRetried() =
        runTest {
            status = HttpStatusCode.InternalServerError

            assertEquals(RecapLoad.Failed, repository(AppMode.SYNCED).load(2026))
            assertEquals(1, reported.size)
        }
}
