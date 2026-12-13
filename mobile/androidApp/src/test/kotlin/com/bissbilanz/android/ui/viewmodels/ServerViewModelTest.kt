package com.bissbilanz.android.ui.viewmodels

import com.bissbilanz.ErrorReporter
import com.bissbilanz.auth.AuthManager
import com.bissbilanz.mode.AppMode
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.server.ServerCheckResult
import com.bissbilanz.server.ServerChecker
import com.bissbilanz.server.ServerConfig
import com.bissbilanz.server.ServerUrlError
import com.bissbilanz.storage.KeyValueStore
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.mockk
import io.mockk.verify
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

@OptIn(ExperimentalCoroutinesApi::class)
class ServerViewModelTest {
    private class MemoryStore : KeyValueStore {
        val values = mutableMapOf<String, String>()

        override fun save(
            key: String,
            value: String,
        ) {
            values[key] = value
        }

        override fun load(key: String): String? = values[key]

        override fun delete(key: String) {
            values.remove(key)
        }
    }

    private val official = "https://bissbilanz.orellbuehler.ch"
    private val usable = ServerCheckResult.Usable("food.example.com", "2.3.1", listOf("google"))
    private lateinit var store: MemoryStore
    private lateinit var checker: ServerChecker
    private lateinit var authManager: AuthManager
    private lateinit var appMode: AppModeManager
    private var tokens = false

    @BeforeTest
    fun setup() {
        Dispatchers.setMain(UnconfinedTestDispatcher())
        store = MemoryStore()
        checker = mockk(relaxed = true)
        authManager = mockk(relaxed = true)
        appMode = AppModeManager(MemoryStore())
        tokens = false
    }

    @AfterTest
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun viewModel() =
        ServerViewModel(
            ServerConfig(official, store) { tokens },
            checker,
            authManager,
            appMode,
            mockk<ErrorReporter>(relaxed = true),
        )

    @Test
    fun opensEmptyOnTheDefaultServerAndOnTheAddressOfACustomOne() {
        val viewModel = viewModel()
        viewModel.open()
        assertEquals("", viewModel.state.value.input)
        assertFalse(viewModel.isCustom)

        store.save("server_url", "https://food.example.com")
        val custom = viewModel()
        custom.open()
        assertEquals("https://food.example.com", custom.state.value.input)
        assertTrue(custom.isCustom)
    }

    @Test
    fun anInvalidAddressShowsItsErrorAndNeverCallsTheServer() {
        val viewModel = viewModel()
        viewModel.onInputChange("http://food.example.com")
        viewModel.check()

        assertEquals(ServerUrlError.INSECURE, viewModel.state.value.inputError)
        coVerify(exactly = 0) { checker.check(any(), any()) }
    }

    @Test
    fun aPassingCheckShowsTheResultAndOnlyThenTheServerCanBeUsed() {
        coEvery { checker.check("https://food.example.com") } returns usable
        val viewModel = viewModel()
        viewModel.onInputChange("Food.Example.com")

        viewModel.useServer()
        assertFalse(viewModel.state.value.done)

        viewModel.check()
        assertEquals(usable, viewModel.state.value.result)
        assertEquals("https://food.example.com", viewModel.state.value.input)
        assertFalse(viewModel.state.value.checking)

        viewModel.useServer()
        assertTrue(viewModel.state.value.done)
        assertEquals("https://food.example.com", store.load("server_url"))
        verify { authManager.clearPendingLogin() }
    }

    @Test
    fun anotherAddressIsHeldToTheMinimumVersion() {
        coEvery { checker.check("https://food.example.com", true) } returns ServerCheckResult.TooOld("2.2.2", "2.3.0")
        val viewModel = viewModel()
        viewModel.onInputChange("food.example.com")
        viewModel.check()

        coVerify(exactly = 1) { checker.check("https://food.example.com", true) }
        assertEquals(ServerCheckResult.TooOld("2.2.2", "2.3.0"), viewModel.state.value.result)
    }

    @Test
    fun theDefaultServersAddressIsNotHeldToTheMinimumVersion() {
        val officialUsable = ServerCheckResult.Usable("bissbilanz.orellbuehler.ch", "2.2.2", listOf("infomaniak"))
        coEvery { checker.check(official, false) } returns officialUsable
        store.save("server_url", "https://food.example.com")
        val viewModel = viewModel()
        viewModel.onInputChange("Bissbilanz.OrellBuehler.ch")
        viewModel.check()

        coVerify(exactly = 1) { checker.check(official, false) }
        coVerify(exactly = 0) { checker.check(any(), true) }
        assertEquals(officialUsable, viewModel.state.value.result)

        viewModel.useServer()
        assertTrue(viewModel.state.value.done)
        assertFalse(viewModel.isCustom)
        assertNull(store.load("server_url"))
    }

    @Test
    fun aFailedCheckKeepsTheServerUnchanged() {
        coEvery { checker.check(any()) } returns ServerCheckResult.TooOld("2.2.0", "2.3.0")
        val viewModel = viewModel()
        viewModel.onInputChange("food.example.com")
        viewModel.check()
        viewModel.useServer()

        assertEquals(ServerCheckResult.TooOld("2.2.0", "2.3.0"), viewModel.state.value.result)
        assertFalse(viewModel.state.value.done)
        assertNull(store.load("server_url"))
    }

    @Test
    fun editingTheAddressAfterACheckDropsTheResult() {
        coEvery { checker.check(any()) } returns usable
        val viewModel = viewModel()
        viewModel.onInputChange("food.example.com")
        viewModel.check()
        viewModel.onInputChange("other.example.com")

        assertNull(viewModel.state.value.result)
        viewModel.useServer()
        assertNull(store.load("server_url"))
    }

    @Test
    fun theDefaultServerIsOneTapAwayFromACustomOne() {
        store.save("server_url", "https://food.example.com")
        val viewModel = viewModel()
        viewModel.useDefault()

        assertFalse(viewModel.isCustom)
        assertNull(store.load("server_url"))
        assertTrue(viewModel.state.value.done)
        verify { authManager.clearPendingLogin() }
    }

    @Test
    fun theServerCannotChangeWhileATokenIsStored() {
        tokens = true
        val viewModel = viewModel()
        assertFalse(viewModel.canChange)
        viewModel.onInputChange("food.example.com")
        viewModel.check()
        viewModel.useDefault()

        coVerify(exactly = 0) { checker.check(any(), any()) }
        assertNull(store.load("server_url"))
    }

    @Test
    fun theServerCannotChangeWithASyncedDiaryOnTheDevice() {
        appMode.setMode(AppMode.SYNCED)
        assertFalse(viewModel().canChange)
        appMode.setMode(AppMode.LOCAL)
        assertTrue(viewModel().canChange)
    }

    @Test
    fun openingTheSheetOnTheDefaultServerCallsNothing() {
        val viewModel = viewModel()
        viewModel.open()
        coVerify(exactly = 0) { checker.check(any(), any()) }
        coVerify(exactly = 0) { checker.health(any()) }
    }
}
