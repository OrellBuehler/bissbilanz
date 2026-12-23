package com.bissbilanz.api

import com.bissbilanz.auth.AuthManager
import com.bissbilanz.test.fixedServerConfig
import com.bissbilanz.test.signedInAuthManager
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import kotlinx.coroutines.runBlocking
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull

class BissbilanzApiOpenFoodFactsTest {
    private val authManager: AuthManager = signedInAuthManager()

    private fun apiRespondingWith(
        status: HttpStatusCode,
        body: String,
        vararg headers: Pair<String, String>,
    ) = BissbilanzApi(
        serverConfig = fixedServerConfig("https://api.example.com"),
        authManager = authManager,
        clientPlatform = "android",
        clientVersion = "2.1.0",
        updateGate = UpdateGate(),
        engine =
            MockEngine {
                val all = listOf("Content-Type" to listOf("application/json")) + headers.map { it.first to listOf(it.second) }
                respond(body, status, headersOf(*all.toTypedArray()))
            },
    )

    @Test
    fun anAnswerWithoutTheUnavailableFieldDecodes() =
        runBlocking {
            val response = apiRespondingWith(HttpStatusCode.OK, """{"results":[]}""").searchOpenFoodFacts("oat")

            assertNull(response.unavailable)
            assertEquals(emptyList(), response.results)
        }

    @Test
    fun theUnavailableFieldDecodes() =
        runBlocking {
            val api = apiRespondingWith(HttpStatusCode.OK, """{"results":[],"unavailable":true}""")

            assertEquals(true, api.searchOpenFoodFacts("oat").unavailable)
        }

    @Test
    fun aRateLimitCarriesItsRetryAfter() =
        runBlocking {
            val api = apiRespondingWith(HttpStatusCode.TooManyRequests, """{"error":"slow down"}""", "Retry-After" to "12")

            val failure = assertFailsWith<ApiException> { api.searchOpenFoodFacts("oat") }

            assertEquals(429, failure.statusCode)
            assertEquals(12L, failure.retryAfterSeconds)
        }
}
