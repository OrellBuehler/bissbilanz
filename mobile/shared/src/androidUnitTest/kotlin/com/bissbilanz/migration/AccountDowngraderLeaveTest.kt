package com.bissbilanz.migration

import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.auth.AuthManager
import com.bissbilanz.mode.AppMode
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.test.appModeManager
import com.bissbilanz.test.inMemoryCacheDatabase
import com.bissbilanz.test.inMemoryUserDataDatabase
import io.mockk.coVerify
import io.mockk.coVerifyOrder
import io.mockk.mockk
import io.mockk.verify
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlin.test.Test
import kotlin.test.assertEquals

class AccountDowngraderLeaveTest {
    private val api = mockk<BissbilanzApi>(relaxed = true)
    private val authManager = mockk<AuthManager>(relaxed = true)
    private val appMode = appModeManager(AppMode.SYNCED)
    private val json = Json { ignoreUnknownKeys = true }
    private val syncQueue = SyncQueue(inMemoryCacheDatabase(), json, appMode)
    private val downgrader =
        AccountDowngrader(
            api = api,
            db = inMemoryUserDataDatabase(),
            syncQueue = syncQueue,
            authManager = authManager,
            appModeManager = appMode,
            json = json,
        )

    @Test
    fun detachLetsGoOfTheAccountWithoutDeletingIt() =
        runTest {
            downgrader.detach()

            coVerify(exactly = 0) { api.deleteAccount() }
            verify(exactly = 1) { authManager.logout() }
            assertEquals(AppMode.LOCAL, appMode.mode.value)
        }

    @Test
    fun finalizeStillDeletesTheAccountBeforeTheSessionIsDropped() =
        runTest {
            downgrader.finalize()

            coVerifyOrder {
                api.deleteAccount()
                authManager.logout()
            }
            assertEquals(AppMode.LOCAL, appMode.mode.value)
        }
}
