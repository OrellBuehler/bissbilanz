package com.bissbilanz.android.sync

import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.aitasks.McpConnectionStore
import com.bissbilanz.migration.AccountDowngrader
import com.bissbilanz.migration.MovedFromServer
import com.bissbilanz.repository.PreferencesRepository
import com.bissbilanz.server.ServerConfig
import com.bissbilanz.storage.KeyValueStore
import com.bissbilanz.sync.SyncManager
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.coVerifyOrder
import io.mockk.mockk
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals

@OptIn(ExperimentalCoroutinesApi::class)
class AccountDowngradeControllerTest {
    private lateinit var downgrader: AccountDowngrader
    private lateinit var syncManager: SyncManager
    private lateinit var mcpConnectionStore: McpConnectionStore
    private lateinit var preferencesRepository: PreferencesRepository
    private lateinit var controller: AccountDowngradeController
    private val movedStore = FakeStore()
    private val movedFromServer = MovedFromServer(movedStore)

    @BeforeTest
    fun setup() {
        downgrader = mockk(relaxed = true)
        syncManager = mockk(relaxed = true)
        mcpConnectionStore = mockk(relaxed = true)
        preferencesRepository = mockk(relaxed = true)
        controller =
            AccountDowngradeController(
                downgrader,
                syncManager,
                mockk<ErrorReporter>(relaxed = true),
                CoroutineScope(UnconfinedTestDispatcher()),
                mcpConnectionStore,
                preferencesRepository,
                movedFromServer,
                ServerConfig("https://bissbilanz.orellbuehler.ch", FakeStore()).also { it.use("food.example.com") },
            )
    }

    private class FakeStore : KeyValueStore {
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

    @Test
    fun clearsTheCachedAssistantConnectionOnceTheAccountIsDeleted() =
        runTest {
            coEvery { downgrader.pendingOps() } returns 0L
            coEvery { downgrader.parkedOps() } returns 0L

            controller.start()

            coVerifyOrder {
                downgrader.finalize()
                mcpConnectionStore.clear()
                preferencesRepository.clearClaudeCapability()
            }
        }

    @Test
    fun keepsTheCachedAssistantConnectionWhenTheDowngradeIsRefused() =
        runTest {
            coEvery { downgrader.pendingOps() } returns 0L
            coEvery { downgrader.parkedOps() } returns 2L

            controller.start()

            coVerify(exactly = 0) { mcpConnectionStore.clear() }
        }

    @Test
    fun refusesWhenParkedChangesExistBeforeTouchingTheServerAccount() =
        runTest {
            coEvery { downgrader.pendingOps() } returns 0L
            coEvery { downgrader.parkedOps() } returns 2L

            controller.start()

            assertEquals(
                AccountDowngradeController.State.Failed(R.string.settings_downgrade_error_parked),
                controller.state.value,
            )
            coVerify(exactly = 0) { downgrader.downloadAll(any()) }
            coVerify(exactly = 0) { downgrader.finalize() }
        }

    @Test
    fun refusesWhenTheDrainParksAChange() =
        runTest {
            coEvery { downgrader.pendingOps() } returnsMany listOf(2L, 1L)
            coEvery { downgrader.parkedOps() } returnsMany listOf(0L, 1L)

            controller.start()

            assertEquals(
                AccountDowngradeController.State.Failed(R.string.settings_downgrade_error_parked),
                controller.state.value,
            )
            coVerify(exactly = 0) { downgrader.finalize() }
        }

    @Test
    fun proceedsWhenNothingIsPendingOrParked() =
        runTest {
            coEvery { downgrader.pendingOps() } returns 0L
            coEvery { downgrader.parkedOps() } returns 0L

            controller.start()

            assertEquals(AccountDowngradeController.State.Done, controller.state.value)
            coVerify(exactly = 1) { downgrader.finalize() }
        }

    @Test
    fun movingWithoutDeletingDownloadsThenLetsGoOfTheAccountAndNeverDeletesIt() =
        runTest {
            coEvery { downgrader.pendingOps() } returns 0L
            coEvery { downgrader.parkedOps() } returns 0L

            controller.startMove(deleteAccount = false)

            assertEquals(AccountDowngradeController.State.Done, controller.state.value)
            assertEquals(AccountDowngradeController.Purpose.Move, controller.purpose.value)
            coVerifyOrder {
                downgrader.downloadAll(any())
                downgrader.detach()
                mcpConnectionStore.clear()
                preferencesRepository.clearClaudeCapability()
            }
            coVerify(exactly = 0) { downgrader.finalize() }
        }

    @Test
    fun movingAndDeletingTakesTheExistingFinalizePath() =
        runTest {
            coEvery { downgrader.pendingOps() } returns 0L
            coEvery { downgrader.parkedOps() } returns 0L

            controller.startMove(deleteAccount = true)

            assertEquals(AccountDowngradeController.State.Done, controller.state.value)
            coVerifyOrder {
                downgrader.downloadAll(any())
                downgrader.finalize()
            }
            coVerify(exactly = 0) { downgrader.detach() }
        }

    @Test
    fun movingIsRefusedWhileChangesAreStillPendingAndCanBeRetried() =
        runTest {
            coEvery { downgrader.pendingOps() } returns 2L
            coEvery { downgrader.parkedOps() } returns 0L

            controller.startMove(deleteAccount = false)

            assertEquals(
                AccountDowngradeController.State.Failed(R.string.settings_move_error_pending),
                controller.state.value,
            )
            coVerify(exactly = 0) { downgrader.downloadAll(any()) }
            coVerify(exactly = 0) { downgrader.detach() }

            coEvery { downgrader.pendingOps() } returns 0L
            controller.startMove(deleteAccount = false)

            assertEquals(AccountDowngradeController.State.Done, controller.state.value)
            coVerify(exactly = 1) { downgrader.detach() }
        }

    @Test
    fun movingIsRefusedWhileChangesAreParked() =
        runTest {
            coEvery { downgrader.pendingOps() } returns 0L
            coEvery { downgrader.parkedOps() } returns 1L

            controller.startMove(deleteAccount = true)

            assertEquals(
                AccountDowngradeController.State.Failed(R.string.settings_downgrade_error_parked),
                controller.state.value,
            )
            coVerify(exactly = 0) { downgrader.finalize() }
        }

    @Test
    fun aFailedDownloadLeavesTheAccountAndTheSessionAlone() =
        runTest {
            coEvery { downgrader.pendingOps() } returns 0L
            coEvery { downgrader.parkedOps() } returns 0L
            coEvery { downgrader.downloadAll(any()) } throws java.io.IOException("offline")

            controller.startMove(deleteAccount = true)

            assertEquals(
                AccountDowngradeController.State.Failed(R.string.settings_move_error_failed),
                controller.state.value,
            )
            coVerify(exactly = 0) { downgrader.finalize() }
            coVerify(exactly = 0) { downgrader.detach() }
        }

    @Test
    fun theDowngradeKeepsItsOwnPurposeAndFailureMessage() =
        runTest {
            coEvery { downgrader.pendingOps() } returns 0L
            coEvery { downgrader.parkedOps() } returns 0L
            coEvery { downgrader.downloadAll(any()) } throws java.io.IOException("offline")

            controller.start()

            assertEquals(AccountDowngradeController.Purpose.Downgrade, controller.purpose.value)
            assertEquals(
                AccountDowngradeController.State.Failed(R.string.settings_downgrade_error_failed),
                controller.state.value,
            )
        }

    @Test
    fun movingWithoutDeletingRemembersWhichServerTheDataCameFrom() =
        runTest {
            coEvery { downgrader.pendingOps() } returns 0L
            coEvery { downgrader.parkedOps() } returns 0L

            controller.startMove(deleteAccount = false)

            assertEquals("food.example.com", movedFromServer.host)
        }

    @Test
    fun movingAndDeletingLeavesNothingToRemember() =
        runTest {
            coEvery { downgrader.pendingOps() } returns 0L
            coEvery { downgrader.parkedOps() } returns 0L

            controller.startMove(deleteAccount = true)

            assertEquals(null, movedFromServer.host)
        }

    @Test
    fun aMoveThatFailsRemembersNothing() =
        runTest {
            coEvery { downgrader.pendingOps() } returns 0L
            coEvery { downgrader.parkedOps() } returns 0L
            coEvery { downgrader.detach() } throws java.io.IOException("disk")

            controller.startMove(deleteAccount = false)

            assertEquals(null, movedFromServer.host)
        }
}
