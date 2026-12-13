package com.bissbilanz.server

import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.UpdateGate
import com.bissbilanz.auth.AuthManager
import com.bissbilanz.auth.SecureStorage
import com.bissbilanz.test.FakeKeyValueStore
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.client.request.HttpRequestData
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import io.mockk.mockk
import kotlinx.coroutines.runBlocking
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** What the clients send, and to where, for the default server and after the user picked another one. */
class ServerConfigRequestsTest {
    private val official = "https://bissbilanz.orellbuehler.ch"
    private val config = ServerConfig(official, FakeKeyValueStore())
    private val requests = mutableListOf<HttpRequestData>()
    private val secureStorage: SecureStorage = mockk(relaxed = true)

    private fun engine(body: String) =
        MockEngine {
            requests.add(it)
            respond(body, HttpStatusCode.OK, headersOf(HttpHeaders.ContentType, "application/json"))
        }

    private fun auth(body: String = """{"providers":["infomaniak"]}""") =
        AuthManager(serverConfig = config, secureStorage = secureStorage, engine = engine(body))

    private fun api() =
        BissbilanzApi(
            serverConfig = config,
            authManager = auth(),
            updateGate = UpdateGate(),
            engine = engine("""{"recipes":[],"total":0}"""),
        )

    @Test
    fun theDefaultServerIsTheBuildsAddressForSignInAndProviders() =
        runBlocking {
            val auth = auth()
            assertTrue(auth.buildLoginUrl("state-1").startsWith("$official/api/auth/mobile/login?state=state-1&provider=infomaniak&"))
            auth.fetchLoginProviders()
            assertEquals(listOf("$official/api/auth/providers"), requests.map { it.url.toString() })
        }

    @Test
    fun theDefaultServerIsTheBuildsAddressForApiCallsAndNothingElseIsAsked() =
        runBlocking {
            api().getRecipes()
            assertEquals(listOf(official), requests.map { "${it.url.protocol.name}://${it.url.host}" })
            assertTrue(requests.none { it.url.encodedPath.contains("/api/health") })
        }

    @Test
    fun aChosenServerIsUsedFromTheNextRequestOnWithoutRebuildingTheClients() =
        runBlocking {
            val auth = auth()
            val api = api()
            api.getRecipes()
            config.use("food.example.com:8443")
            api.getRecipes()
            auth.fetchLoginProviders()
            assertTrue(auth.buildLoginUrl("state-2").startsWith("https://food.example.com:8443/api/auth/mobile/login?"))
            assertEquals(
                listOf(
                    "https://bissbilanz.orellbuehler.ch/api/recipes",
                    "https://food.example.com:8443/api/recipes",
                    "https://food.example.com:8443/api/auth/providers",
                ),
                requests.map { it.url.toString() },
            )
            assertEquals("https://food.example.com:8443", api.baseUrl)
        }
}
