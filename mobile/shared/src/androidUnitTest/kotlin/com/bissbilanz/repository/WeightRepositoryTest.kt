package com.bissbilanz.repository

import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.generated.model.WeightCreate
import com.bissbilanz.api.generated.model.WeightEntry
import com.bissbilanz.api.generated.model.WeightUpdate
import com.bissbilanz.cache.BissbilanzDatabase
import com.bissbilanz.mode.AppMode
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.test.NoopErrorReporter
import com.bissbilanz.test.appModeManager
import com.bissbilanz.test.inMemoryCacheDatabase
import com.bissbilanz.test.inMemoryUserDataDatabase
import io.mockk.coEvery
import io.mockk.mockk
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals

class WeightRepositoryTest {
    private val api: BissbilanzApi = mockk()
    private val cacheDb: BissbilanzDatabase = inMemoryCacheDatabase()
    private val json = Json { ignoreUnknownKeys = true }
    private val appMode = appModeManager(AppMode.SYNCED)
    private val repository =
        WeightRepository(
            api,
            inMemoryUserDataDatabase(),
            cacheDb,
            SyncQueue(cacheDb, json, appMode),
            json,
            NoopErrorReporter(),
            appMode,
        )
    private val edited = mutableListOf<Set<String>>()

    @BeforeTest
    fun setup() {
        repository.onWeightChanged = { edited += it }
        repository.onWeightRefreshed = { edited += it }
    }

    private suspend fun refresh(vararg entries: WeightEntry) {
        coEvery { api.getWeightEntries(any()) } returns entries.toList()
        repository.refresh()
    }

    private fun entry(
        id: String,
        date: String,
        kg: Double = 80.0,
    ) = WeightEntry(id = id, userId = "u1", weightKg = kg, entryDate = date, notes = null)

    @Test
    fun refreshNamesTheDaysChangedElsewhere() =
        runTest {
            refresh(entry("a", "2024-01-10"), entry("b", "2024-01-11"), entry("c", "2024-01-12"), entry("d", "2024-01-13"))
            refresh(entry("b", "2024-01-11", kg = 79.0), entry("c", "2024-01-14"), entry("d", "2024-01-13"), entry("e", "2024-01-15"))

            assertEquals(listOf(emptySet(), setOf("2024-01-10", "2024-01-11", "2024-01-12", "2024-01-14")), edited)
        }

    @Test
    fun aMutationNamesTheDaysItEditedOrDeleted() =
        runTest {
            refresh(entry("a", "2024-01-10"))
            edited.clear()

            repository.createEntry(WeightCreate(weightKg = 81.0, entryDate = "2024-01-11"))
            repository.updateEntry("a", WeightUpdate(notes = "after a run"))
            repository.updateEntry("a", WeightUpdate(weightKg = 79.0))
            repository.deleteEntry("a")

            assertEquals(listOf(emptySet(), emptySet(), setOf("2024-01-10"), setOf("2024-01-10")), edited)
        }
}
