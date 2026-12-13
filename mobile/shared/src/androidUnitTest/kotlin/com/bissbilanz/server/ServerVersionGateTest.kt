package com.bissbilanz.server

import com.bissbilanz.test.FakeKeyValueStore
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.client.request.HttpRequestData
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import kotlinx.coroutines.test.runTest
import java.io.IOException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class ServerVersionGateTest {
    private val official = "https://bissbilanz.orellbuehler.ch"
    private val requests = mutableListOf<HttpRequestData>()
    private var version = "2.2.0"
    private var offline = false
    private var engineCreated = false

    private val checker =
        ServerChecker(engineFactory = {
            engineCreated = true
            MockEngine {
                requests.add(it)
                if (offline) throw IOException("offline")
                respond(
                    """{"status":"ok","version":"$version"}""",
                    HttpStatusCode.OK,
                    headersOf(HttpHeaders.ContentType, "application/json"),
                )
            }
        })

    private val config = ServerConfig(official, FakeKeyValueStore())
    private val gate = ServerVersionGate(config, checker)

    @Test
    fun theDefaultServerIsNeverAskedAndNoHttpClientIsBuilt() =
        runTest {
            gate.refresh()
            assertNull(gate.tooOld.value)
            assertEquals(emptyList(), requests)
            assertEquals(false, engineCreated)
        }

    @Test
    fun anOldCustomServerIsFlaggedWithItsVersion() =
        runTest {
            config.use("food.example.com")
            gate.refresh()
            assertEquals(ServerCheckResult.TooOld("2.2.0", "2.3.0"), gate.tooOld.value)
            assertEquals(listOf("/api/health"), requests.map { it.url.encodedPath })
        }

    @Test
    fun aSupportedCustomServerIsNotFlagged() =
        runTest {
            version = "2.3.0"
            config.use("food.example.com")
            gate.refresh()
            assertNull(gate.tooOld.value)
        }

    @Test
    fun offlineNeverBlocksAndKeepsWhatWasKnown() =
        runTest {
            config.use("food.example.com")
            offline = true
            gate.refresh()
            assertNull(gate.tooOld.value)
            offline = false
            gate.refresh()
            offline = true
            gate.refresh()
            assertEquals("2.2.0", gate.tooOld.value?.version)
        }

    @Test
    fun anUpdatedServerClearsTheFlag() =
        runTest {
            config.use("food.example.com")
            gate.refresh()
            version = "2.4.0"
            gate.refresh()
            assertNull(gate.tooOld.value)
        }

    @Test
    fun goingBackToTheDefaultClearsTheFlagWithoutAsking() =
        runTest {
            config.use("food.example.com")
            gate.refresh()
            config.useDefault()
            requests.clear()
            gate.refresh()
            assertNull(gate.tooOld.value)
            assertEquals(emptyList(), requests)
        }
}
