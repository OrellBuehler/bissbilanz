package com.bissbilanz.server

import com.bissbilanz.storage.KeyValueStore
import com.bissbilanz.test.FakeKeyValueStore
import io.mockk.mockk
import io.mockk.verify
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ServerConfigTest {
    private val official = "https://bissbilanz.orellbuehler.ch"
    private val store = FakeKeyValueStore()

    private fun config(
        tokensStored: Boolean = false,
        allowHttp: Boolean = false,
    ) = ServerConfig(official, store, allowHttp) { tokensStored }

    @Test
    fun withNothingStoredTheServerIsTheDefaultExactly() {
        val config = config()
        assertEquals(official, config.current)
        assertEquals(official, config.flow.value)
        assertFalse(config.isCustom)
        assertEquals("bissbilanz.orellbuehler.ch", config.host)
    }

    @Test
    fun theDefaultKeepsItsDebugAddressAsItIs() {
        val config = ServerConfig("http://10.0.2.2:4000", store, allowHttp = true)
        assertEquals("http://10.0.2.2:4000", config.current)
        assertFalse(config.isCustom)
    }

    @Test
    fun readingTheDefaultNeverWritesToStorage() {
        val storage = mockk<KeyValueStore>(relaxed = true)
        val config = ServerConfig(official, storage)
        config.current
        config.isCustom
        verify(exactly = 0) { storage.save(any(), any()) }
        verify(exactly = 0) { storage.delete(any()) }
    }

    @Test
    fun aCustomServerIsNormalizedStoredAndSurvivesARestart() {
        val config = config()
        val result = config.use("  Food.Example.com/today ")
        assertEquals(ServerUrlResult.Accepted("https://food.example.com"), result)
        assertEquals("https://food.example.com", config.current)
        assertTrue(config.isCustom)

        val restarted = config()
        assertEquals("https://food.example.com", restarted.current)
        assertTrue(restarted.isCustom)
    }

    @Test
    fun aRejectedAddressChangesNothing() {
        val config = config()
        val result = config.use("http://food.example.com")
        assertEquals(ServerUrlResult.Rejected(ServerUrlError.INSECURE), result)
        assertEquals(official, config.current)
        assertNull(store.load("server_url"))
    }

    @Test
    fun theDefaultAddressTypedInClearsTheChoice() {
        val config = config()
        config.use("food.example.com")
        config.use("bissbilanz.orellbuehler.ch")
        assertEquals(official, config.current)
        assertFalse(config.isCustom)
        assertNull(store.load("server_url"))
    }

    @Test
    fun useDefaultGoesBackAndForgets() {
        val config = config()
        config.use("food.example.com")
        config.useDefault()
        assertEquals(official, config.current)
        assertNull(store.load("server_url"))
        assertEquals(official, config().current)
    }

    @Test
    fun aStoredAddressThatIsNoLongerAcceptedFallsBackToTheDefault() {
        store.save("server_url", "http://food.example.com")
        assertEquals(official, config().current)
        store.save("server_url", "not a url")
        assertEquals(official, config().current)
    }

    @Test
    fun aStoredHttpAddressIsKeptInDebugBuilds() {
        store.save("server_url", "http://10.0.2.2:4001")
        assertEquals("http://10.0.2.2:4001", config(allowHttp = true).current)
    }

    @Test
    fun theServerCannotChangeWhileATokenIsStored() {
        val config = config(tokensStored = true)
        assertFalse(config.canChange)
        assertFailsWith<IllegalStateException> { config.use("food.example.com") }
        assertFailsWith<IllegalStateException> { config.useDefault() }
        assertEquals(official, config.current)
    }

    @Test
    fun theFlowFollowsAChange() {
        val config = config()
        config.use("food.example.com")
        assertEquals("https://food.example.com", config.flow.value)
        assertIs<ServerUrlResult.Accepted>(config.use("other.example.com"))
        assertEquals("https://other.example.com", config.flow.value)
    }
}
