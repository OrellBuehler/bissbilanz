package com.bissbilanz.auth

import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.ApiException
import com.bissbilanz.test.fixedServerConfig
import com.bissbilanz.util.Failures
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.MockRequestHandleScope
import io.ktor.client.engine.mock.respond
import io.ktor.client.engine.mock.respondError
import io.ktor.client.request.HttpResponseData
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.runBlocking
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * A proxy answers 502 with no JSON body while the server restarts (BISSBILANZ-4N). The sign-in
 * calls must report that as the HTTP failure it is, the way the API layer does, instead of
 * trying to read the body as JSON.
 */
class AuthManagerServerErrorTest {
    private val stored = mutableMapOf<String, String>()
    private val secureStorage: SecureStorage = mockk(relaxed = true)
    private val reported = mutableListOf<Throwable>()

    @BeforeTest
    fun setup() {
        every { secureStorage.load(any()) } answers { stored[firstArg()] }
        every { secureStorage.save(any(), any()) } answers { stored[firstArg()] = secondArg() }
        every { secureStorage.delete(any()) } answers { stored.remove(firstArg<String>()) }
        Failures.reporter =
            object : ErrorReporter {
                override fun captureException(e: Throwable) {
                    reported.add(e)
                }
            }
    }

    @AfterTest
    fun tearDown() {
        Failures.reporter = null
    }

    private fun manager(handler: suspend MockRequestHandleScope.() -> HttpResponseData) =
        AuthManager(
            serverConfig = fixedServerConfig("https://test.example.com"),
            secureStorage = secureStorage,
            engine = MockEngine { handler() },
        )

    @Test
    fun theProvidersComeFromASuccessfulResponse() =
        runBlocking {
            val auth =
                manager {
                    respond(
                        content = """{"providers":["infomaniak","apple"]}""",
                        status = HttpStatusCode.OK,
                        headers = headersOf(HttpHeaders.ContentType, "application/json"),
                    )
                }

            assertEquals(listOf("infomaniak", "apple"), auth.fetchLoginProviders())
            assertTrue(reported.isEmpty())
        }

    @Test
    fun theServersOwnSignInPageFollowsTheProviders() =
        runBlocking {
            val auth =
                manager {
                    respond(
                        content = """{"providers":["google"],"nativeProviders":[],"localAccounts":true,"passkeys":true}""",
                        status = HttpStatusCode.OK,
                        headers = headersOf(HttpHeaders.ContentType, "application/json"),
                    )
                }

            assertEquals(listOf("google", "local"), auth.fetchLoginProviders())
        }

    @Test
    fun aBadGatewayWhileLoadingTheProvidersIsReportedAsAnHttpFailure() =
        runBlocking {
            val auth = manager { respondError(HttpStatusCode.BadGateway) }

            assertNull(auth.fetchLoginProviders())

            val failure = assertIs<ApiException>(reported.single())
            assertEquals(502, failure.statusCode)
            assertEquals("Bad Gateway", failure.responseBody)
            assertEquals("GET /api/auth/providers failed: HTTP 502 Bad Gateway", failure.message)
        }

    @Test
    fun aServerErrorDuringTheCodeExchangeFailsTheSignInAndIsReported() =
        runBlocking {
            val auth = manager { respondError(HttpStatusCode.InternalServerError, """{"error":"boom"}""") }
            auth.buildLoginUrl("state-1")
            assertTrue(auth.validateState("state-1"))

            assertFalse(auth.handleCallback("code-1"))

            val failure = assertIs<ApiException>(reported.single())
            assertEquals(500, failure.statusCode)
            assertEquals("""{"error":"boom"}""", failure.responseBody)
            assertNull(stored["access_token"])
            assertFalse(auth.authState.value is AuthState.Authenticated)
        }
}
