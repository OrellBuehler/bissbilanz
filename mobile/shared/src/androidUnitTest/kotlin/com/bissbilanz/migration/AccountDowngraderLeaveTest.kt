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
import kotlin.test.assertNull

class AccountDowngraderLeaveTest {
    private val api = mockk<BissbilanzApi>(relaxed = true)
    private val authManager = mockk<AuthManager>(relaxed = true)
    private val appMode = appModeManager(AppMode.SYNCED)
    private val json = Json { ignoreUnknownKeys = true }
    private val cacheDb = inMemoryCacheDatabase()
    private val syncQueue = SyncQueue(cacheDb, json, appMode)
    private val downgrader =
        AccountDowngrader(
            api = api,
            db = inMemoryUserDataDatabase(),
            cacheDb = cacheDb,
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
    fun detachForgetsWhatTheOldServerSyncedButKeepsTheMigrationMarkers() =
        runTest {
            val queries = cacheDb.bissbilanzDatabaseQueries
            queries.upsertSyncMeta("foods_delta_checkpoint", "2026-12-01T00:00:00Z")
            queries.upsertSyncMeta("foods_last_prune", "2026-12-02T00:00:00Z")
            queries.upsertSyncMeta("entries", "2026-12-03T00:00:00Z")
            queries.upsertSyncMeta(LocalDataMigrator.NORMALIZED_MARKER, "1")
            queries.upsertSyncMeta(LocalDataMigrator.MIGRATION_ID_MARKER, "abc")

            downgrader.detach()

            assertNull(queries.selectSyncMeta("foods_delta_checkpoint").executeAsOneOrNull())
            assertNull(queries.selectSyncMeta("foods_last_prune").executeAsOneOrNull())
            assertNull(queries.selectSyncMeta("entries").executeAsOneOrNull())
            assertEquals("1", queries.selectSyncMeta(LocalDataMigrator.NORMALIZED_MARKER).executeAsOneOrNull())
            assertEquals("abc", queries.selectSyncMeta(LocalDataMigrator.MIGRATION_ID_MARKER).executeAsOneOrNull())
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
