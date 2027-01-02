package com.bissbilanz.repository

import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.generated.model.EntryCreate
import com.bissbilanz.api.generated.model.EntryUpdate
import com.bissbilanz.api.generated.model.RecipeDetail
import com.bissbilanz.api.generated.model.RecipeIngredient
import com.bissbilanz.cache.BissbilanzDatabase
import com.bissbilanz.model.Entry
import com.bissbilanz.sync.QueuedRequest
import com.bissbilanz.sync.SyncOperation
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.test.NoopErrorReporter
import com.bissbilanz.test.TestFixtures
import com.bissbilanz.test.appModeManager
import com.bissbilanz.test.inMemoryCacheDatabase
import com.bissbilanz.test.inMemoryUserDataDatabase
import com.bissbilanz.userdata.UserDataDatabase
import com.bissbilanz.util.EntryField
import com.bissbilanz.util.resolvedCalories
import com.bissbilanz.util.resolvedCarbs
import com.bissbilanz.util.resolvedName
import com.bissbilanz.util.resolvedProtein
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.test.runTest
import kotlinx.datetime.TimeZone
import kotlinx.datetime.toLocalDateTime
import kotlinx.serialization.json.Json
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Clock
import kotlin.time.Instant

class EntryRepositoryTest {
    private lateinit var api: BissbilanzApi
    private lateinit var db: UserDataDatabase
    private lateinit var cacheDb: BissbilanzDatabase
    private lateinit var syncQueue: SyncQueue
    private lateinit var repository: EntryRepository
    private val json = Json { ignoreUnknownKeys = true }

    @BeforeTest
    fun setup() {
        api = mockk()
        db = inMemoryUserDataDatabase()
        cacheDb = inMemoryCacheDatabase()
        syncQueue = mockk(relaxed = true)
        coEvery { syncQueue.resolveId(any()) } answers { firstArg() }
        repository = EntryRepository(api, db, cacheDb, syncQueue, json, NoopErrorReporter(), appModeManager())
    }

    @Test
    fun aFailingListenerNeverFailsTheWriteOrTheRefresh() =
        runTest {
            val reported = mutableListOf<Throwable>()
            val reporter =
                object : com.bissbilanz.ErrorReporter {
                    override fun captureException(e: Throwable) {
                        reported += e
                    }
                }
            val repo = EntryRepository(api, db, cacheDb, syncQueue, json, reporter, appModeManager())
            repo.onEntryChanged = { error("widget redraw failed") }
            repo.onEntryCreated = { error("tip store failed") }
            repo.onEntriesRefreshed = { error("health export failed") }
            coEvery { api.getEntries("2024-01-15") } returns listOf(TestFixtures.entry(id = "1"))
            coEvery { syncQueue.all() } returns emptyList()

            val created = repo.createEntry(EntryCreate(mealType = "lunch", servings = 1.0, date = "2024-01-15", foodId = "f1"))
            repo.refresh("2024-01-15")

            assertTrue(created.id.startsWith("temp_"))
            assertEquals(3, reported.size)
        }

    @Test
    fun aChangedEntryNamesTheDaysItTouched() =
        runTest {
            val days = mutableListOf<Set<String>>()
            repository.onEntryChanged = { days += it }

            val created = repository.createEntry(EntryCreate(mealType = "lunch", servings = 1.0, date = "2024-01-15", foodId = "f1"))
            repository.updateEntry(created.id, EntryUpdate(date = "2024-01-16"))
            repository.deleteEntry(created.id)

            assertEquals(listOf(setOf("2024-01-15"), setOf("2024-01-15", "2024-01-16"), setOf("2024-01-16")), days)
        }

    @Test
    fun refreshCachesDataOnSuccess() =
        runTest {
            val entries = listOf(TestFixtures.entry(id = "1"), TestFixtures.entry(id = "2"))
            coEvery { api.getEntries("2024-01-15") } returns entries

            repository.refresh("2024-01-15")

            coVerify { api.getEntries("2024-01-15") }
        }

    @Test
    fun refreshThrowsOnFailure() =
        runTest {
            coEvery { api.getEntries("2024-01-15") } throws RuntimeException("Network error")

            try {
                repository.refresh("2024-01-15")
                assertTrue(false, "Should have thrown")
            } catch (e: RuntimeException) {
                assertEquals("Network error", e.message)
            }
        }

    @Test
    fun createEntrySavesLocallyAndEnqueuesSync() =
        runTest {
            val create =
                EntryCreate(
                    foodId = "f1",
                    mealType = "lunch",
                    servings = 1.0,
                    date = "2024-01-15",
                )

            val result = repository.createEntry(create)

            assertTrue(result.id.startsWith("temp_"))
            coVerify {
                syncQueue.enqueue(
                    match<SyncOperation> { it is SyncOperation.CreateEntry && it.localId == result.id },
                )
            }
        }

    private val loggedAt = Instant.parse("2026-11-30T12:00:00Z")
    private val loggedOn = loggedAt.toLocalDateTime(TimeZone.currentSystemDefault()).date.toString()

    private fun pinned() =
        EntryRepository(
            api,
            db,
            cacheDb,
            syncQueue,
            json,
            NoopErrorReporter(),
            appModeManager(),
            clock =
                object : Clock {
                    override fun now() = loggedAt
                },
        )

    @Test
    fun anEntryLoggedForTodayIsSentWithTheTimeItWasLogged() =
        runTest {
            val result = pinned().createEntry(EntryCreate(foodId = "f1", mealType = "lunch", servings = 1.0, date = loggedOn))

            assertEquals("2026-11-30T12:00:00Z", result.eatenAt)
            assertEquals("2026-11-30T12:00:00Z", result.createdAt)
            coVerify {
                syncQueue.enqueue(
                    match<SyncOperation> {
                        it is SyncOperation.CreateEntry && json.decodeFromString<EntryCreate>(it.body).eatenAt == "2026-11-30T12:00:00Z"
                    },
                )
            }
        }

    @Test
    fun anEntryForAnotherDayOrWithItsOwnTimeIsSentAsItIs() =
        runTest {
            val repository = pinned()

            val past = repository.createEntry(EntryCreate(foodId = "f1", mealType = "lunch", servings = 1.0, date = "2024-01-15"))
            val chosen =
                repository.createEntry(
                    EntryCreate(foodId = "f1", mealType = "lunch", servings = 1.0, date = loggedOn, eatenAt = "2026-11-30T06:00:00Z"),
                )

            assertNull(past.eatenAt)
            assertEquals("2026-11-30T06:00:00Z", chosen.eatenAt)
            coVerify {
                syncQueue.enqueue(
                    match<SyncOperation> {
                        it is SyncOperation.CreateEntry &&
                            it.localId == past.id &&
                            json.decodeFromString<EntryCreate>(it.body).eatenAt == null
                    },
                )
            }
        }

    @Test
    fun deleteTempEntryRemovesQueuedCreateInsteadOfEnqueuingDelete() =
        runTest {
            repository.deleteEntry("temp_abc")

            coVerify { syncQueue.removeByAffected("entries", "temp_abc") }
            coVerify(exactly = 0) { syncQueue.enqueue(any()) }
        }

    @Test
    fun deleteServerEntryEnqueuesDeleteOperation() =
        runTest {
            repository.deleteEntry("server-1")

            coVerify { syncQueue.enqueue(match<SyncOperation> { it is SyncOperation.DeleteEntry && it.id == "server-1" }) }
        }

    @Test
    fun refreshDoesNotClobberEntryWithPendingLocalUpdate() =
        runTest {
            val server = TestFixtures.entry(id = "e1")
            coEvery { api.getEntries("2024-01-15") } returns listOf(server)
            coEvery { syncQueue.all() } returns emptyList()

            // Initial load: cache holds the server value (servings = 1.0) and currentDate is set.
            repository.refresh("2024-01-15")

            // User edits the entry: optimistic local write + a queued, not-yet-uploaded update.
            coEvery { syncQueue.all() } returns
                listOf(
                    QueuedRequest(
                        id = 1L,
                        operation = SyncOperation.UpdateEntry("e1", "{}"),
                        createdAt = 0L,
                        retryCount = 0L,
                        idempotencyKey = "k",
                        clientEditedAt = "t",
                        nextAttemptAt = 0L,
                    ),
                )
            repository.updateEntry("e1", EntryUpdate(servings = 3.0))

            // A forced refresh races the upload; the server still returns the pre-edit value.
            repository.refresh("2024-01-15")

            val after = repository.entriesByDateOnce("2024-01-15").first { it.id == "e1" }
            assertEquals(3.0, after.servings)
        }

    @Test
    fun updateEntryWritesOptimisticallyWhenViewingAnotherDay() =
        runTest {
            val entry = TestFixtures.entry(id = "e1", date = "2024-01-10")
            coEvery { api.getEntries("2024-01-10") } returns listOf(entry)
            coEvery { api.getEntries("2024-01-20") } returns emptyList()

            repository.refresh("2024-01-10") // caches e1, currentDate = 2024-01-10
            repository.refresh("2024-01-20") // currentDate now 2024-01-20 (post-sync refreshAll(today))

            // Edit e1 (which lives on 2024-01-10) while the shared currentDate points elsewhere.
            repository.updateEntry("e1", EntryUpdate(servings = 5.0))

            val after = repository.entriesByDateOnce("2024-01-10").first { it.id == "e1" }
            assertEquals(5.0, after.servings)
        }

    @Test
    fun aBackgroundDayRefreshCachesTheDayWithoutChangingTheViewedDay() =
        runTest {
            coEvery { api.getEntries("2024-01-10") } returns emptyList()
            coEvery { api.getEntries("2024-01-20") } returns listOf(TestFixtures.entry(id = "e2", date = "2024-01-20"))

            repository.refresh("2024-01-10")
            repository.refreshWithoutViewing("2024-01-20")
            val uncached = repository.updateEntry("missing", EntryUpdate(servings = 2.0))

            assertEquals("2024-01-10", uncached.date)
            assertEquals(listOf("e2"), repository.entriesByDateOnce("2024-01-20").map { it.id })
        }

    @Test
    fun refreshDoesNotResurrectLocallyDeletedEntry() =
        runTest {
            val entry = TestFixtures.entry(id = "e1")
            coEvery { api.getEntries("2024-01-15") } returns listOf(entry)
            coEvery { syncQueue.all() } returns emptyList()

            repository.refresh("2024-01-15")

            // User deletes e1: local row removed + a queued, not-yet-uploaded delete.
            coEvery { syncQueue.all() } returns
                listOf(
                    QueuedRequest(
                        id = 1L,
                        operation = SyncOperation.DeleteEntry("e1"),
                        createdAt = 0L,
                        retryCount = 0L,
                        idempotencyKey = "k",
                        clientEditedAt = "t",
                        nextAttemptAt = 0L,
                    ),
                )
            repository.deleteEntry("e1")

            // A forced refresh races the upload; the server still lists e1.
            repository.refresh("2024-01-15")

            assertTrue(repository.entriesByDateOnce("2024-01-15").none { it.id == "e1" })
        }

    /**
     * Emptying a field has to be spelled out: `EntryUpdate` encodes both "unchanged" and
     * "cleared" as null and the shared Json omits nulls, so before this the value stayed
     * put locally and on the server.
     */
    @Test
    fun clearingQuickMacrosNullsThemLocallyAndQueuesAnExplicitClear() =
        runTest {
            val quick =
                Entry(
                    id = "e1",
                    date = "2024-01-15",
                    mealType = "Lunch",
                    servings = 1.0,
                    quickName = "Kebab",
                    quickCalories = 700.0,
                    quickProtein = 30.0,
                    notes = "extra sauce",
                )
            coEvery { api.getEntries("2024-01-15") } returns listOf(quick)
            coEvery { syncQueue.all() } returns emptyList()
            repository.refresh("2024-01-15")

            repository.updateEntry(
                "e1",
                EntryUpdate(mealType = "Lunch", servings = 1.0),
                cleared = setOf(EntryField.QUICK_PROTEIN, EntryField.NOTES),
            )

            val after = repository.entriesByDateOnce("2024-01-15").first { it.id == "e1" }
            assertNull(after.quickProtein, "the cleared macro must be gone from the cache too")
            assertNull(after.notes)
            assertEquals(700.0, after.quickCalories)
            assertEquals("Kebab", after.quickName)
            coVerify {
                syncQueue.enqueue(
                    match<SyncOperation> {
                        it is SyncOperation.UpdateEntry && it.clearedKeys == listOf("notes", "quickProtein")
                    },
                )
            }
        }

    @Test
    fun clearingTheLastNutrientEmptiesTheMap() =
        runTest {
            val quick =
                Entry(
                    id = "e1",
                    date = "2024-01-15",
                    mealType = "Lunch",
                    servings = 1.0,
                    quickCalories = 100.0,
                    quickNutrients = mapOf("sodium" to 400.0),
                )
            coEvery { api.getEntries("2024-01-15") } returns listOf(quick)
            coEvery { syncQueue.all() } returns emptyList()
            repository.refresh("2024-01-15")

            // Removing one of two nutrients already worked (a shrunken map is sent);
            // removing the last one produced a null the wire dropped.
            repository.updateEntry(
                "e1",
                EntryUpdate(quickNutrients = null),
                cleared = setOf(EntryField.QUICK_NUTRIENTS),
            )

            val after = repository.entriesByDateOnce("2024-01-15").first { it.id == "e1" }
            assertNull(after.quickNutrients)
            coVerify {
                syncQueue.enqueue(
                    match<SyncOperation> {
                        it is SyncOperation.UpdateEntry && it.clearedKeys == listOf("quickNutrients")
                    },
                )
            }
        }

    @Test
    fun anUpdateWithoutClearsKeepsTheExistingValues() =
        runTest {
            val quick =
                Entry(
                    id = "e1",
                    date = "2024-01-15",
                    mealType = "Lunch",
                    servings = 1.0,
                    quickProtein = 30.0,
                    notes = "extra sauce",
                )
            coEvery { api.getEntries("2024-01-15") } returns listOf(quick)
            coEvery { syncQueue.all() } returns emptyList()
            repository.refresh("2024-01-15")

            repository.updateEntry("e1", EntryUpdate(servings = 2.0))

            val after = repository.entriesByDateOnce("2024-01-15").first { it.id == "e1" }
            assertEquals(30.0, after.quickProtein)
            assertEquals("extra sauce", after.notes)
        }

    /**
     * `/api/entries` resolves a quick entry's name and macros into the flat fields, and
     * those win over the quick values when the day is totalled, so an edit that only
     * changed the quick values kept showing the old ones until the next refresh.
     */
    @Test
    fun editingAQuickEntryUpdatesItsResolvedNameAndMacros() =
        runTest {
            val quick =
                Entry(
                    id = "e1",
                    date = "2024-01-15",
                    mealType = "Lunch",
                    servings = 2.0,
                    quickName = "Kebab",
                    quickCalories = 700.0,
                    quickProtein = 30.0,
                    foodName = "Kebab",
                    calories = 700.0,
                    protein = 30.0,
                    carbs = 0.0,
                    fat = 0.0,
                    fiber = 0.0,
                )
            coEvery { api.getEntries("2024-01-15") } returns listOf(quick)
            coEvery { syncQueue.all() } returns emptyList()
            repository.refresh("2024-01-15")

            repository.updateEntry(
                "e1",
                EntryUpdate(quickName = "Döner", quickCalories = 650.0, quickCarbs = 60.0),
                cleared = setOf(EntryField.QUICK_PROTEIN),
            )

            val after = repository.entriesByDateOnce("2024-01-15").first { it.id == "e1" }
            assertEquals("Döner", after.resolvedName())
            assertEquals(1300.0, after.resolvedCalories())
            assertEquals(0.0, after.resolvedProtein())
            assertEquals(120.0, after.resolvedCarbs())
        }

    @Test
    fun editingAFoodEntryKeepsItsResolvedMacros() =
        runTest {
            val logged =
                Entry(
                    id = "e1",
                    foodId = "f1",
                    date = "2024-01-15",
                    mealType = "Lunch",
                    servings = 1.0,
                    foodName = "Rice",
                    calories = 130.0,
                    protein = 2.7,
                )
            coEvery { api.getEntries("2024-01-15") } returns listOf(logged)
            coEvery { syncQueue.all() } returns emptyList()
            repository.refresh("2024-01-15")

            repository.updateEntry("e1", EntryUpdate(servings = 2.0))

            val after = repository.entriesByDateOnce("2024-01-15").first { it.id == "e1" }
            assertEquals("Rice", after.resolvedName())
            assertEquals(260.0, after.resolvedCalories())
            assertEquals(5.4, after.resolvedProtein())
        }

    /**
     * The Android edit sheet lets the user move an entry to another day (MCP agents
     * sometimes log on the wrong day) by sending an updated `date` alongside the rest
     * of the patch. The single cached row has to follow: it must disappear from the
     * old day's flow and appear under the new one without waiting for a server round
     * trip.
     */
    @Test
    fun updateEntryWithNewDateMovesTheCachedRowToTheNewDay() =
        runTest {
            val entry = TestFixtures.entry(id = "e1", date = "2024-01-10")
            coEvery { api.getEntries("2024-01-10") } returns listOf(entry)
            coEvery { syncQueue.all() } returns emptyList()
            repository.refresh("2024-01-10")

            repository.updateEntry("e1", EntryUpdate(date = "2024-01-20"))

            assertTrue(repository.entriesByDateOnce("2024-01-10").none { it.id == "e1" })
            val moved = repository.entriesByDateOnce("2024-01-20").first { it.id == "e1" }
            assertEquals("2024-01-20", moved.date)
            coVerify {
                syncQueue.enqueue(
                    match<SyncOperation> { it is SyncOperation.UpdateEntry && it.id == "e1" },
                )
            }
        }

    @Test
    fun refreshDropsTempRowWhoseCreateAlreadyUploaded() =
        runTest {
            coEvery { syncQueue.all() } returns emptyList()
            val temp =
                repository.createEntry(
                    EntryCreate(foodId = "f1", mealType = "Lunch", servings = 1.0, date = "2024-01-15"),
                )
            // The create drained: no queued operation references the temp id any more and
            // the server list carries the same entry under its real id. Keeping the local
            // copy would show the entry twice.
            coEvery { api.getEntries("2024-01-15") } returns listOf(TestFixtures.entry(id = "srv-1"))

            repository.refresh("2024-01-15")

            assertEquals(listOf("srv-1"), repository.entriesByDateOnce("2024-01-15").map { it.id })
            assertTrue(repository.entriesByDateOnce("2024-01-15").none { it.id == temp.id })
        }

    @Test
    fun theDaysUsingAFoodIncludeTheDaysOfRecipesMadeWithIt() =
        runTest {
            coEvery { syncQueue.all() } returns emptyList()
            coEvery { api.getEntries("2024-01-15") } returns listOf(TestFixtures.entry(id = "a", date = "2024-01-15"))
            val recipeEntry = TestFixtures.entry(id = "b", date = "2024-01-16").copy(foodId = null, food = null, recipeId = "r1")
            coEvery { api.getEntries("2024-01-16") } returns listOf(recipeEntry)
            coEvery { api.getEntries("2024-01-17") } returns listOf(TestFixtures.entry(id = "c", date = "2024-01-17"))
            listOf("2024-01-15", "2024-01-16", "2024-01-17").forEach { repository.refreshWithoutViewing(it) }
            val recipe =
                RecipeDetail(
                    id = "r1",
                    userId = "u",
                    name = "Bowl",
                    totalServings = 1.0,
                    isFavorite = false,
                    imageUrl = null,
                    calories = 0.0,
                    protein = 0.0,
                    carbs = 0.0,
                    fat = 0.0,
                    fiber = 0.0,
                    ingredients =
                        listOf(
                            RecipeIngredient(
                                foodId = "food-x",
                                quantity = 1.0,
                                servingUnit = RecipeIngredient.ServingUnit.g,
                                sortOrder = 0,
                            ),
                        ),
                )
            db.userDataDatabaseQueries.insertRecipe(
                "r1",
                "Bowl",
                1.0,
                0L,
                0.0,
                0.0,
                0.0,
                0.0,
                0.0,
                json.encodeToString(RecipeDetail.serializer(), recipe),
            )

            assertEquals(setOf("2024-01-15", "2024-01-16"), repository.cachedDaysUsing(setOf("food-a", "food-x"), emptySet()))
            assertEquals(setOf("2024-01-16"), repository.cachedDaysUsing(emptySet(), setOf("r1")))
            assertEquals(emptySet(), repository.cachedDaysUsing(setOf("food-unused"), emptySet()))
        }

    @Test
    fun theHistoryIsTheServersWithWhatIsStillQueuedAndNothingIsWritten() =
        runTest {
            coEvery { syncQueue.all() } returns emptyList()
            val cached = repository.createEntry(EntryCreate(mealType = "lunch", servings = 1.0, date = "2024-01-15", foodId = "f1"))
            coEvery { syncQueue.all() } returns
                listOf(
                    QueuedRequest(
                        id = 1,
                        operation = SyncOperation.CreateEntry("{}", localId = cached.id),
                        createdAt = 0,
                        retryCount = 0,
                        idempotencyKey = "key",
                        clientEditedAt = "2024-01-15T00:00:00Z",
                        nextAttemptAt = 0,
                    ),
                )
            coEvery { api.getEntriesRange("2024-01-01", "2024-01-31") } returns
                listOf(
                    mockk(relaxed = true) {
                        every { id } returns "server"
                        every { date } returns "2024-01-10"
                        every { servingUnit } returns null
                    },
                )

            val history = repository.historyBetween("2024-01-01", "2024-01-31")

            assertEquals(listOf("server", cached.id), history.map { it.id })
            assertEquals(listOf(cached.id), repository.entriesBetween("2024-01-01", "2024-01-31").map { it.id })

            coEvery { api.getEntriesRange(any(), any()) } throws IllegalStateException("offline")
            assertEquals(listOf(cached.id), repository.historyBetween("2024-01-01", "2024-01-31").map { it.id })
        }
}
