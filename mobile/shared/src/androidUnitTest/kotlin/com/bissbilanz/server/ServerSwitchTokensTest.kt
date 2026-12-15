package com.bissbilanz.server

import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.UnauthorizedException
import com.bissbilanz.auth.AuthManager
import com.bissbilanz.auth.SecureStorage
import com.bissbilanz.test.FakeKeyValueStore
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.runBlocking
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** A sign-in belongs to the server that issued it: after it is removed, no other server is sent its token. */
class ServerSwitchTokensTest {
    private val official = "https://bissbilanz.orellbuehler.ch"
    private val stored = mutableMapOf<String, String>()
    private val secureStorage: SecureStorage = mockk(relaxed = true)
    private val config =
        ServerConfig(
            official,
            FakeKeyValueStore(),
            tokensStored = { stored.containsKey("access_token") || stored.containsKey("refresh_token") },
        )
    private val sent = mutableListOf<Pair<String, String?>>()
    private var issuedToken = ""
    private var refreshRejected = false
    private var apiRejects = false

    @BeforeTest
    fun setup() {
        every { secureStorage.load(any()) } answers { stored[firstArg()] }
        every { secureStorage.save(any(), any()) } answers { stored[firstArg()] = secondArg() }
        every { secureStorage.delete(any()) } answers { stored.remove(firstArg<String>()) }
    }

    private val auth =
        AuthManager(
            serverConfig = config,
            secureStorage = secureStorage,
            engine =
                MockEngine {
                    if (refreshRejected) {
                        respond("", HttpStatusCode.Unauthorized)
                    } else {
                        respond(
                            """{"access_token":"$issuedToken","refresh_token":"refresh-$issuedToken","token_type":"Bearer","expires_in":3600}""",
                            HttpStatusCode.OK,
                            headersOf(HttpHeaders.ContentType, "application/json"),
                        )
                    }
                },
        )

    private val api =
        BissbilanzApi(
            serverConfig = config,
            authManager = auth,
            engine =
                MockEngine {
                    sent += it.url.host to it.headers[HttpHeaders.Authorization]
                    if (apiRejects) {
                        respond("", HttpStatusCode.Unauthorized)
                    } else {
                        respond("""{"recipes":[],"total":0}""", HttpStatusCode.OK, headersOf(HttpHeaders.ContentType, "application/json"))
                    }
                },
        )

    private suspend fun signIn(token: String) {
        issuedToken = token
        assertTrue(auth.handleCallback("code-for-$token"))
    }

    @Test
    fun aServerIsNeverSentTheTokenOfTheServerBeforeIt() =
        runBlocking {
            signIn("token-official-1")
            api.getRecipes()

            auth.logout()
            config.use("food.example.com")
            signIn("token-custom")
            api.getRecipes()

            auth.logout()
            config.use(official)
            signIn("token-official-2")
            api.getRecipes()

            assertEquals(
                listOf<Pair<String, String?>>(
                    "bissbilanz.orellbuehler.ch" to "Bearer token-official-1",
                    "food.example.com" to "Bearer token-custom",
                    "bissbilanz.orellbuehler.ch" to "Bearer token-official-2",
                ),
                sent,
            )
        }

    @Test
    fun aSessionTheServerEndedIsForgottenToo() =
        runBlocking {
            signIn("token-official-1")
            apiRejects = true
            refreshRejected = true

            assertFailsWith<UnauthorizedException> { api.getRecipes() }
            assertNull(auth.getAccessToken())

            apiRejects = false
            sent.clear()
            config.use("food.example.com")
            assertFailsWith<UnauthorizedException> { api.getRecipes() }
            assertEquals(emptyList<Pair<String, String?>>(), sent)

            refreshRejected = false
            signIn("token-custom")
            api.getRecipes()
            assertEquals(listOf<Pair<String, String?>>("food.example.com" to "Bearer token-custom"), sent)
        }
}
