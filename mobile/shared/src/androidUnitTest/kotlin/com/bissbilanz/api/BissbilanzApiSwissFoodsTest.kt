package com.bissbilanz.api

import com.bissbilanz.auth.AuthManager
import com.bissbilanz.test.fixedServerConfig
import com.bissbilanz.test.signedInAuthManager
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.client.request.HttpRequestData
import io.ktor.http.HttpMethod
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import kotlinx.coroutines.runBlocking
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull

class BissbilanzApiSwissFoodsTest {
    private val authManager: AuthManager = signedInAuthManager()
    private val requests = mutableListOf<HttpRequestData>()

    private fun apiRespondingWith(
        status: HttpStatusCode,
        body: String,
    ) = BissbilanzApi(
        serverConfig = fixedServerConfig("https://api.example.com"),
        authManager = authManager,
        clientPlatform = "android",
        clientVersion = "2.1.0",
        updateGate = UpdateGate(),
        engine =
            MockEngine { request ->
                requests += request
                respond(body, status, headersOf("Content-Type", "application/json"))
            },
    )

    private val productJson =
        """{"id":"290","name":"Apfel, roh","brand":"Schweizer Nährwertdatenbank, BLV","category":"Früchte",
        |"generic":true,"language":"de","servingSize":100,"servingUnit":"g","calories":52,"protein":0.3,
        |"carbs":11.4,"fat":0.2,"fiber":2.3,"sourceName":"Schweizer Nährwertdatenbank, BLV",
        |"sourceUrl":"https://naehrwertdaten.ch","vitaminC":7,"selenium":0}
        """.trimMargin()

    private val foodJson =
        """{"food":{"id":"f1","userId":"u1","name":"Apfel, roh","brand":"Schweizer Nährwertdatenbank, BLV",
        |"servingSize":100,"servingUnit":"g","calories":52,"protein":0.3,"carbs":11.4,"fat":0.2,"fiber":2.3,
        |"barcode":null,"isFavorite":false,"nutriScore":null,"novaGroup":null,"additives":null,
        |"ingredientsText":null,"imageUrl":null,"vitaminC":7}}
        """.trimMargin()

    @Test
    fun searchSendsTheQueryAndLanguageAndDecodesTheFullProfile() =
        runBlocking {
            val api = apiRespondingWith(HttpStatusCode.OK, """{"results":[$productJson],"unavailable":false}""")

            val product = api.searchSwissFoods("apfel roh", "de").results.single()

            val request = requests.single()
            assertEquals(HttpMethod.Get, request.method)
            assertEquals("/api/swiss-foods/search", request.url.encodedPath)
            assertEquals("apfel roh", request.url.parameters["q"])
            assertEquals("de", request.url.parameters["lang"])
            assertEquals(7.0, product.vitaminC)
            assertEquals(0.0, product.selenium)
            assertNull(product.iron)
        }

    @Test
    fun anUnavailableDatabaseDecodesAsAnEmptyAnswer() =
        runBlocking {
            val api = apiRespondingWith(HttpStatusCode.OK, """{"results":[],"unavailable":true}""")

            val response = api.searchSwissFoods("apfel", "de")

            assertEquals(true, response.unavailable)
            assertEquals(emptyList(), response.results)
        }

    @Test
    fun saveIsOnePostInTheLanguageAndAnswersTheFoodWhetherNewOrKept() =
        runBlocking {
            for (status in listOf(HttpStatusCode.Created, HttpStatusCode.OK)) {
                requests.clear()
                val api = apiRespondingWith(status, foodJson)

                val food = api.saveSwissFood("290", "de")

                val request = requests.single()
                assertEquals(HttpMethod.Post, request.method)
                assertEquals("/api/swiss-foods/290/save", request.url.encodedPath)
                assertEquals("de", request.url.parameters["lang"])
                assertEquals("f1", food.id)
                assertEquals(7.0, food.vitaminC)
            }
        }

    @Test
    fun anOlderServerWithoutTheRouteFailsWithItsStatus() =
        runBlocking {
            val api = apiRespondingWith(HttpStatusCode.NotFound, """{"error":"Not found"}""")

            assertEquals(404, assertFailsWith<ApiException> { api.searchSwissFoods("apfel", "de") }.statusCode)
        }
}
