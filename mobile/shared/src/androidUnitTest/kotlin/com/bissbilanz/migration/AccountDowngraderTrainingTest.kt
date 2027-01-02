package com.bissbilanz.migration

import com.bissbilanz.api.ApiException
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.generated.model.AccountDataRange
import com.bissbilanz.api.generated.model.AccountResponse
import com.bissbilanz.api.generated.model.AccountUser
import com.bissbilanz.api.generated.model.ShoppingListResponse
import com.bissbilanz.api.generated.model.SupplementHistoryResponse
import com.bissbilanz.api.generated.model.SupplementsListResponse
import com.bissbilanz.mode.AppMode
import com.bissbilanz.repository.TrainingRepository
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.test.TestFixtures
import com.bissbilanz.test.appModeManager
import com.bissbilanz.test.inMemoryCacheDatabase
import com.bissbilanz.test.inMemoryUserDataDatabase
import com.bissbilanz.training.TrainingKind
import io.mockk.coEvery
import io.mockk.mockk
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull

class AccountDowngraderTrainingTest {
    private val json = Json { ignoreUnknownKeys = true }
    private val db = inMemoryUserDataDatabase()
    private val cacheDb = inMemoryCacheDatabase()
    private val appMode = appModeManager(AppMode.SYNCED)
    private val api =
        mockk<BissbilanzApi> {
            coEvery { getAccount() } returns
                AccountResponse(AccountUser(null, null, "2026-12-01T00:00:00.000Z"), AccountDataRange("2026-12-01", "2026-12-02"))
            coEvery { getFoods(any(), any()) } returns emptyList()
            coEvery { getRecipes() } returns emptyList()
            coEvery { getAllSupplements() } returns SupplementsListResponse(emptyList())
            coEvery { getEntriesRange(any(), any()) } returns emptyList()
            coEvery { getSupplementHistory(any(), any()) } returns SupplementHistoryResponse(emptyList())
            coEvery { getSleepEntries(any(), any()) } returns emptyList()
            coEvery { getDayPropertiesRange(any(), any()) } returns emptyList()
            coEvery { getWeightEntries() } returns emptyList()
            coEvery { getGoals() } returns null
            coEvery { getPreferences() } returns TestFixtures.preferences()
            coEvery { getMealPlan(any(), any()) } returns emptyList()
            coEvery { getShoppingList() } returns ShoppingListResponse(emptyList(), emptyList())
        }
    private val downgrader =
        AccountDowngrader(
            api = api,
            db = db,
            cacheDb = cacheDb,
            syncQueue = SyncQueue(cacheDb, json, appMode),
            authManager = mockk(relaxed = true),
            appModeManager = appMode,
            json = json,
        )

    private fun row(text: String): JsonObject = json.parseToJsonElement(text).jsonObject

    @Test
    fun everyKindOfTrainingDocumentIsKeptAsTheServerSentIt() =
        runTest {
            for (kind in TrainingKind.entries) {
                coEvery { api.getTrainingRows(kind) } returns listOf(row("""{"id":"${kind.key}-1","doc":{"later":true}}"""))
            }
            val session = """{"id":"session-1","date":"2026-12-02","startedAt":"2026-12-02T17:00:00.000Z","endedAt":null,"doc":{"x":1}}"""
            coEvery { api.getTrainingRows(TrainingKind.SESSION) } returns listOf(row(session))

            downgrader.downloadAll()

            val rows = db.userDataDatabaseQueries.selectAllTraining().executeAsList()
            assertEquals(TrainingKind.entries.map { it.key to "${it.key}-1" }.toSet(), rows.map { it.kind to it.id }.toSet())
            val stored = rows.single { it.kind == "session" }
            assertEquals(session, stored.jsonData)
            assertEquals("2026-12-02", stored.date)
            assertEquals("2026-12-02T17:00:00.000Z", stored.startedAt)
            assertEquals("""{"id":"plan-1","doc":{"later":true}}""", rows.single { it.kind == "plan" }.jsonData)
        }

    @Test
    fun aServerWithoutTheRoutesLeavesTheCopiesOnThisDevice() =
        runTest {
            db.userDataDatabaseQueries.insertTraining("session", "w1", "2026-12-02", "2026-12-02T17:00:00.000Z", "{}")
            coEvery { api.getTrainingRows(any()) } throws ApiException("not found", 404)

            downgrader.downloadAll()

            assertEquals(1L, db.userDataDatabaseQueries.countTraining().executeAsOne())
        }

    @Test
    fun theNextAccountsHistoryIsReadFromTheFirstWorkoutOn() =
        runTest {
            val meta = cacheDb.bissbilanzDatabaseQueries
            coEvery { api.deleteAccount() } returns Unit
            meta.upsertSyncMeta(TrainingRepository.SYNC_META, "2026-12-02T17:00:00.000Z")

            downgrader.finalize()

            assertNull(meta.selectSyncMeta(TrainingRepository.SYNC_META).executeAsOneOrNull())
        }

    @Test
    fun anyOtherFailureStopsTheDownload() =
        runTest {
            coEvery { api.getTrainingRows(any()) } throws ApiException("down", 503)

            assertFailsWith<ApiException> { downgrader.downloadAll() }
        }
}
