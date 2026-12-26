package com.bissbilanz.server

import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.MockRequestHandleScope
import io.ktor.client.engine.mock.respond
import io.ktor.client.request.HttpRequestData
import io.ktor.client.request.HttpResponseData
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import kotlinx.coroutines.test.runTest
import java.io.IOException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertTrue

class ServerCheckerTest {
    private val requests = mutableListOf<HttpRequestData>()

    private fun MockRequestHandleScope.json(
        body: String,
        status: HttpStatusCode = HttpStatusCode.OK,
    ): HttpResponseData = respond(body, status, headersOf(HttpHeaders.ContentType, "application/json"))

    private fun checker(handler: suspend MockRequestHandleScope.(HttpRequestData) -> HttpResponseData) =
        ServerChecker(engineFactory = {
            MockEngine {
                requests.add(it)
                handler(it)
            }
        })

    private fun MockRequestHandleScope.ok(
        version: String? = "2.3.1",
        providers: String = """["infomaniak","google"]""",
        more: String = "",
    ): (HttpRequestData) -> HttpResponseData =
        { request ->
            if (request.url.encodedPath == "/api/health") {
                json(if (version == null) """{"status":"ok"}""" else """{"status":"ok","version":"$version"}""")
            } else {
                json("""{"providers":$providers,"nativeProviders":["apple"]$more}""")
            }
        }

    @Test
    fun aHealthyServerWithProvidersIsUsable() =
        runTest {
            val checker = checker { ok()(it) }
            val result = checker.check("https://food.example.com:8443")
            assertEquals(ServerCheckResult.Usable("food.example.com:8443", "2.3.1", listOf("infomaniak", "google")), result)
            assertEquals(listOf("/api/health", "/api/auth/providers"), requests.map { it.url.encodedPath })
            assertTrue(requests.none { it.headers.contains(HttpHeaders.Authorization) })
        }

    @Test
    fun aServerWithoutAVersionIsStillUsable() =
        runTest {
            val result = checker { ok(version = null)(it) }.check("https://food.example.com")
            assertEquals("", (result as ServerCheckResult.Usable).version)
        }

    @Test
    fun anOldServerIsTooOldAndProvidersAreNotAsked() =
        runTest {
            val result = checker { ok(version = "v2.2.9")(it) }.check("https://food.example.com")
            assertEquals(ServerCheckResult.TooOld("v2.2.9", "2.3.0"), result)
            assertEquals(listOf("/api/health"), requests.map { it.url.encodedPath })
        }

    @Test
    fun anOldServerIsUsableWhenTheMinimumIsNotRequired() =
        runTest {
            val result = checker { ok(version = "2.2.2")(it) }.check("https://bissbilanz.orellbuehler.ch", requireMinimumVersion = false)
            assertEquals(ServerCheckResult.Usable("bissbilanz.orellbuehler.ch", "2.2.2", listOf("infomaniak", "google")), result)
            assertEquals(listOf("/api/health", "/api/auth/providers"), requests.map { it.url.encodedPath })
        }

    @Test
    fun withoutTheMinimumTheServerMustStillAnswerAndOfferASignIn() =
        runTest {
            val url = "https://bissbilanz.orellbuehler.ch"
            val noProviders = checker { ok(version = "2.2.2", providers = "[]")(it) }
            assertEquals(ServerCheckResult.NoProviders, noProviders.check(url, requireMinimumVersion = false))
            val offline = checker { throw IOException("no route") }
            assertEquals(ServerCheckResult.Unreachable, offline.check(url, requireMinimumVersion = false))
            val website = checker { respond("<html>hello</html>", HttpStatusCode.OK, headersOf(HttpHeaders.ContentType, "text/html")) }
            assertIs<ServerCheckResult.NotBissbilanz>(website.check(url, requireMinimumVersion = false))
        }

    @Test
    fun aServerWithoutProvidersIsRefused() =
        runTest {
            val result = checker { ok(providers = "[]")(it) }.check("https://food.example.com")
            assertEquals(ServerCheckResult.NoProviders, result)
        }

    @Test
    fun aServerWithOnlyAccountsOfItsOwnIsUsable() =
        runTest {
            val more = ""","localAccounts":true,"passkeys":true"""
            val result = checker { ok(providers = "[]", more = more)(it) }.check("https://food.example.com")
            assertEquals(ServerCheckResult.Usable("food.example.com", "2.3.1", listOf("local")), result)
        }

    @Test
    fun passkeysAloneCannotCreateAnAccount() =
        runTest {
            val more = ""","localAccounts":false,"passkeys":true"""
            val none = checker { ok(providers = "[]", more = more)(it) }.check("https://food.example.com")
            assertEquals(ServerCheckResult.NoProviders, none)
            val withGoogle = checker { ok(providers = """["google"]""", more = more)(it) }.check("https://food.example.com")
            assertEquals(ServerCheckResult.Usable("food.example.com", "2.3.1", listOf("google", "passkey")), withGoogle)
        }

    @Test
    fun aServerThatDoesNotAnswerIsUnreachable() =
        runTest {
            val result = checker { throw IOException("no route") }.check("https://food.example.com")
            assertEquals(ServerCheckResult.Unreachable, result)
        }

    @Test
    fun providersThatFailAfterAHealthyAnswerAreUnreachable() =
        runTest {
            val result =
                checker { request ->
                    if (request.url.encodedPath ==
                        "/api/health"
                    ) {
                        json("""{"status":"ok","version":"2.3.0"}""")
                    } else {
                        throw IOException("reset")
                    }
                }.check("https://food.example.com")
            assertEquals(ServerCheckResult.Unreachable, result)
        }

    @Test
    fun aWebsiteThatIsNotBissbilanzIsRefused() =
        runTest {
            val html = checker { respond("<html>hello</html>", HttpStatusCode.OK, headersOf(HttpHeaders.ContentType, "text/html")) }
            assertIs<ServerCheckResult.NotBissbilanz>(html.check("https://example.com"))
            val notFound = checker { respond("", HttpStatusCode.NotFound) }
            assertIs<ServerCheckResult.NotBissbilanz>(notFound.check("https://example.com"))
            val otherJson = checker { json("""{"ok":true}""") }
            assertIs<ServerCheckResult.NotBissbilanz>(otherJson.check("https://example.com"))
            val array = checker { json("[1]") }
            assertIs<ServerCheckResult.NotBissbilanz>(array.check("https://example.com"))
            val oddVersion = checker { json("""{"status":"ok","version":{"a":1}}""") }
            assertEquals(ServerHealth.Healthy(""), oddVersion.health("https://example.com"))
        }

    @Test
    fun providersThatAreNotTheExpectedShapeAreNotBissbilanz() =
        runTest {
            val result =
                checker { request ->
                    if (request.url.encodedPath == "/api/health") json("""{"status":"ok","version":"2.3.0"}""") else json("""{"nope":1}""")
                }.check("https://food.example.com")
            assertIs<ServerCheckResult.NotBissbilanz>(result)
        }

    @Test
    fun aRedirectIsNotFollowedAndSaysSo() =
        runTest {
            val checker =
                checker {
                    respond(
                        "",
                        HttpStatusCode.MovedPermanently,
                        headersOf(HttpHeaders.Location, "https://elsewhere.example.com/api/health"),
                    )
                }
            assertEquals(ServerCheckResult.Redirects, checker.check("https://food.example.com"))
            assertEquals(1, requests.size)
        }

    @Test
    fun aRedirectOnTheProvidersCallSaysSoToo() =
        runTest {
            val result =
                checker { request ->
                    if (request.url.encodedPath == "/api/health") {
                        json("""{"status":"ok","version":"2.3.0"}""")
                    } else {
                        respond("", HttpStatusCode.Found, headersOf(HttpHeaders.Location, "https://elsewhere.example.com"))
                    }
                }.check("https://food.example.com")
            assertEquals(ServerCheckResult.Redirects, result)
        }

    @Test
    fun aProxyWithoutAServerBehindItIsUnreachableNotWrong() =
        runTest {
            for (status in listOf(HttpStatusCode.BadGateway, HttpStatusCode.ServiceUnavailable, HttpStatusCode.GatewayTimeout)) {
                val result = checker { respond("<html>bad gateway</html>", status) }.check("https://food.example.com")
                assertEquals(ServerCheckResult.Unreachable, result)
            }
        }

    @Test
    fun aDegradedServerIsUnreachable() =
        runTest {
            val health = checker { json("""{"status":"degraded"}""", HttpStatusCode.ServiceUnavailable) }.health("https://food.example.com")
            assertEquals(ServerHealth.Unreachable, health)
        }

    @Test
    fun aMinimumOfTheCallersChoosing() =
        runTest {
            val checker =
                ServerChecker(minimumVersion = "3.0.0", engineFactory = {
                    MockEngine { request ->
                        if (request.url.encodedPath ==
                            "/api/health"
                        ) {
                            json("""{"status":"ok","version":"2.9.9"}""")
                        } else {
                            json("""{"providers":["google"]}""")
                        }
                    }
                })
            assertFalse(checker.check("https://food.example.com") is ServerCheckResult.Usable)
        }
}
