package com.bissbilanz.repository

import app.cash.sqldelight.driver.jdbc.sqlite.JdbcSqliteDriver
import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.ApiException
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.OpenFoodFactsClient
import com.bissbilanz.api.OpenFoodFactsLookup
import com.bissbilanz.api.OpenFoodFactsSearch
import com.bissbilanz.api.generated.model.EntryCreate
import com.bissbilanz.api.generated.model.Food
import com.bissbilanz.api.generated.model.FoodCreate
import com.bissbilanz.api.generated.model.FoodEnrichResponse
import com.bissbilanz.api.generated.model.FoodEnrichmentJob
import com.bissbilanz.api.generated.model.FoodEnrichmentStatusResponse
import com.bissbilanz.api.generated.model.FoodUsageResponse
import com.bissbilanz.api.generated.model.FoodsListResponse
import com.bissbilanz.api.generated.model.OpenFoodFactsProduct
import com.bissbilanz.api.generated.model.OpenFoodFactsSearchResponse
import com.bissbilanz.api.generated.model.ServingUnit
import com.bissbilanz.cache.BissbilanzDatabase
import com.bissbilanz.mode.AppMode
import com.bissbilanz.model.Entry
import com.bissbilanz.sync.ConnectivityProvider
import com.bissbilanz.sync.QueuedRequest
import com.bissbilanz.sync.SyncOperation
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.test.NoopErrorReporter
import com.bissbilanz.test.TestFixtures
import com.bissbilanz.test.appModeManager
import com.bissbilanz.test.inMemoryCacheDatabase
import com.bissbilanz.test.inMemoryUserDataDatabase
import com.bissbilanz.userdata.UserDataDatabase
import com.bissbilanz.util.RatingEdit
import com.bissbilanz.util.resolvedCalories
import com.bissbilanz.util.resolvedName
import com.bissbilanz.util.resolvedProtein
import com.bissbilanz.util.totalMacros
import io.ktor.http.headersOf
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import kotlinx.io.IOException
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Clock
import kotlin.time.Duration.Companion.seconds
import kotlin.time.Instant

class FoodRepositoryTest {
    private lateinit var api: BissbilanzApi
    private lateinit var db: UserDataDatabase
    private lateinit var cacheDb: BissbilanzDatabase
    private lateinit var syncQueue: SyncQueue
    private lateinit var repository: FoodRepository
    private val json = Json { ignoreUnknownKeys = true }

    @BeforeTest
    fun setup() {
        api = mockk()
        db = inMemoryUserDataDatabase()
        cacheDb = inMemoryCacheDatabase()
        syncQueue = mockk(relaxed = true)
        coEvery { syncQueue.resolveId(any()) } answers { firstArg() }
        repository =
            FoodRepository(
                api,
                db,
                cacheDb,
                syncQueue,
                json,
                NoopErrorReporter(),
                appModeManager(),
                mockk<OpenFoodFactsClient>(relaxed = true),
                mockk<ConnectivityProvider>(relaxed = true) { every { isOnline } returns MutableStateFlow(true) },
                kotlinx.coroutines.Dispatchers.Unconfined,
            )
    }

    private fun deltaPage(
        foods: List<Food>,
        nextCursor: String? = null,
    ) = FoodsListResponse(foods = foods, total = foods.size, nextCursor = nextCursor)

    private fun cachedIds() =
        db.userDataDatabaseQueries
            .selectAllFoods()
            .executeAsList()
            .map { it.id }
            .toSet()

    private fun pendingUpdate(id: String) =
        QueuedRequest(
            id = 1L,
            operation = SyncOperation.UpdateFood(id, "{}"),
            createdAt = 0L,
            retryCount = 0L,
            idempotencyKey = "k",
            clientEditedAt = "t",
            nextAttemptAt = 0L,
        )

    @Test
    fun refreshFoodsCachesDataOnSuccess() =
        runTest {
            val foods =
                listOf(
                    TestFixtures.food(id = "1", name = "Apple"),
                    TestFixtures.food(id = "2", name = "Banana"),
                )
            coEvery { api.getFoodsDelta(any(), any(), any()) } returns deltaPage(foods)
            coEvery { api.getFoodIds() } returns listOf("1", "2")

            repository.refreshFoods()

            assertEquals(setOf("1", "2"), cachedIds())
        }

    @Test
    fun refreshFoodsFollowsTheCursorThroughEveryPage() =
        runTest {
            coEvery { api.getFoodsDelta(any(), any(), any()) } returnsMany
                listOf(
                    deltaPage(listOf(TestFixtures.food(id = "a", name = "A")), nextCursor = "c1"),
                    deltaPage(listOf(TestFixtures.food(id = "b", name = "B")), nextCursor = "c2"),
                    deltaPage(listOf(TestFixtures.food(id = "c", name = "C"))),
                )
            coEvery { api.getFoodIds() } returns listOf("a", "b", "c")

            repository.refreshFoods(pageSize = 1)

            assertEquals(setOf("a", "b", "c"), cachedIds())
            coVerify(exactly = 1) { api.getFoodsDelta("1970-01-01T00:00:00Z", null, 1) }
            coVerify(exactly = 1) { api.getFoodsDelta(null, "c1", 1) }
            coVerify(exactly = 1) { api.getFoodsDelta(null, "c2", 1) }
        }

    @Test
    fun refreshFoodsStoresTheNewestServerWriteAndResumesWithOverlap() =
        runTest {
            val older = TestFixtures.food(id = "1", name = "Old").copy(serverModifiedAt = "2026-10-05T10:00:00.000Z")
            val newer = TestFixtures.food(id = "2", name = "New").copy(serverModifiedAt = "2026-10-05T10:05:00.000Z")
            coEvery { api.getFoodsDelta(any(), any(), any()) } returns deltaPage(listOf(older, newer))
            coEvery { api.getFoodIds() } returns listOf("1", "2")

            repository.refreshFoods()

            val stored = cacheDb.bissbilanzDatabaseQueries.selectSyncMeta("foods_delta_checkpoint_rating").executeAsOne()
            assertEquals("2026-10-05T10:05:00Z", stored)

            coEvery { api.getFoodsDelta(any(), any(), any()) } returns deltaPage(emptyList())
            coEvery { api.getFoodsPaginated(1, 0) } returns FoodsListResponse(foods = emptyList(), total = 2)

            repository.refreshFoods()

            coVerify(exactly = 1) { api.getFoodsDelta("2026-10-05T10:04:00Z", null, 1000) }
        }

    @Test
    fun refreshFoodsKeepsTheCheckpointWhenAnInterruptedSyncResumes() =
        runTest {
            val first = TestFixtures.food(id = "1", name = "One").copy(serverModifiedAt = "2026-10-05T10:00:00Z")
            coEvery { api.getFoodsDelta(any(), any(), any()) } returnsMany
                listOf(deltaPage(listOf(first), nextCursor = "c1")) andThenThrows RuntimeException("offline")

            assertFailsWith<RuntimeException> { repository.refreshFoods(pageSize = 1) }

            assertEquals(
                "2026-10-05T10:00:00Z",
                cacheDb.bissbilanzDatabaseQueries.selectSyncMeta("foods_delta_checkpoint_rating").executeAsOne(),
            )
            assertEquals(setOf("1"), cachedIds())
        }

    @Test
    fun refreshFoodsPrunesACacheFoodTheServerNoLongerHas() =
        runTest {
            // Simulates the duplicate-merge case (src/lib/server/food-merge.ts deletes
            // the losing food rows): the change feed cannot report a hard delete, so the
            // id diff against /api/foods/ids has to remove it.
            seedFoodInCache(TestFixtures.food(id = "merged-away", name = "Stale Duplicate"))
            coEvery { api.getFoodsDelta(any(), any(), any()) } returns deltaPage(listOf(TestFixtures.food(id = "1", name = "Survivor")))
            coEvery { api.getFoodIds() } returns listOf("1")

            repository.refreshFoods()

            assertEquals(setOf("1"), cachedIds())
        }

    @Test
    fun refreshFoodsReportsTruncationWhenThePageCapIsHit() =
        runTest {
            val reported = mutableListOf<Throwable>()
            val reporter =
                object : com.bissbilanz.ErrorReporter {
                    override fun captureException(e: Throwable) {
                        reported.add(e)
                    }
                }
            val capped =
                FoodRepository(
                    api,
                    db,
                    cacheDb,
                    syncQueue,
                    json,
                    reporter,
                    appModeManager(),
                    mockk<OpenFoodFactsClient>(relaxed = true),
                    mockk<ConnectivityProvider>(relaxed = true) { every { isOnline } returns MutableStateFlow(true) },
                    kotlinx.coroutines.Dispatchers.Unconfined,
                )
            coEvery { api.getFoodsDelta(any(), any(), any()) } returns
                deltaPage(listOf(TestFixtures.food(id = "1", name = "One")), nextCursor = "more")

            capped.refreshFoods(pageSize = 1, maxPages = 3)

            assertEquals(1, reported.size)
        }

    @Test
    fun refreshFoodsKeepsTempAndPendingFoodsWhenPruning() =
        runTest {
            seedFoodInCache(TestFixtures.food(id = "temp_offline", name = "Not Yet Uploaded"))
            seedFoodInCache(TestFixtures.food(id = "pending-edit", name = "Edited Offline"))
            coEvery { api.getFoodsDelta(any(), any(), any()) } returns deltaPage(emptyList())
            coEvery { api.getFoodIds() } returns emptyList()
            coEvery { syncQueue.all() } returns listOf(pendingUpdate("pending-edit"))

            repository.refreshFoods()

            assertEquals(setOf("temp_offline", "pending-edit"), cachedIds())
        }

    @Test
    fun refreshFoodsNeverPrunesAfterATruncatedFetch() =
        runTest {
            seedFoodInCache(TestFixtures.food(id = "not-fetched-yet", name = "Still There"))
            coEvery { api.getFoodsDelta(any(), any(), any()) } returns
                deltaPage(listOf(TestFixtures.food(id = "1", name = "One")), nextCursor = "more")
            coEvery { api.getFoodIds() } returns listOf("1")

            repository.refreshFoods(pageSize = 1, maxPages = 1)

            assertEquals(setOf("not-fetched-yet", "1"), cachedIds())
            coVerify(exactly = 0) { api.getFoodIds() }
        }

    @Test
    fun refreshFoodsSkipsTheIdListWhileCountsMatchAndPruneIsRecent() =
        runTest {
            coEvery { api.getFoodsDelta(any(), any(), any()) } returns deltaPage(listOf(TestFixtures.food(id = "1", name = "One")))
            coEvery { api.getFoodIds() } returns listOf("1")
            coEvery { api.getFoodsPaginated(1, 0) } returns FoodsListResponse(foods = emptyList(), total = 1)

            repository.refreshFoods()
            repository.refreshFoods()

            coVerify(exactly = 1) { api.getFoodIds() }
        }

    @Test
    fun refreshFoodsReconcilesIdsEarlyWhenTheServerCountDiffers() =
        runTest {
            coEvery { api.getFoodsDelta(any(), any(), any()) } returns deltaPage(listOf(TestFixtures.food(id = "1", name = "One")))
            coEvery { api.getFoodIds() } returns listOf("1")

            repository.refreshFoods()
            seedFoodInCache(TestFixtures.food(id = "2", name = "Merged Away"))
            coEvery { api.getFoodsPaginated(1, 0) } returns FoodsListResponse(foods = emptyList(), total = 1)
            repository.refreshFoods()

            assertEquals(setOf("1"), cachedIds())
            coVerify(exactly = 2) { api.getFoodIds() }
        }

    @Test
    fun refreshFavoritesCallsApi() =
        runTest {
            val favorites = listOf(TestFixtures.food(id = "1", name = "Chicken", isFavorite = true))
            coEvery { api.getFavorites() } returns favorites

            repository.refreshFavorites()

            coVerify { api.getFavorites() }
        }

    @Test
    fun refreshFavoritesKeepsAFavoriteToggleThatIsStillQueued() =
        runTest {
            seedFoodInCache(TestFixtures.food(id = "1", name = "Chicken", isFavorite = false))
            coEvery { api.getFavorites() } returns listOf(TestFixtures.food(id = "1", name = "Chicken", isFavorite = true))
            coEvery { syncQueue.all() } returns listOf(pendingUpdate("1"))

            repository.refreshFavorites()

            assertEquals(false, repository.getFoodCached("1")?.isFavorite)
        }

    @Test
    fun fetchFoodsPageFallsBackToTheCacheWhenTheServerIsUnreachable() =
        runTest {
            seedFoodInCache(TestFixtures.food(id = "1", name = "apple"))
            seedFoodInCache(TestFixtures.food(id = "2", name = "Banana"))
            coEvery { api.getFoodsPaginated(any(), any()) } throws kotlinx.io.IOException("offline")

            val page = repository.fetchFoodsPage(20, 0)

            assertEquals(listOf("1", "2"), page.foods.map { it.id })
            assertEquals(2, page.total)
            assertTrue(page.fromCache)
        }

    @Test
    fun fetchFoodsPageThrowsAServerErrorInsteadOfServingTheCache() =
        runTest {
            seedFoodInCache(TestFixtures.food(id = "1", name = "Apple"))
            coEvery { api.getFoodsPaginated(any(), any()) } throws ApiException("boom", 500)

            assertFailsWith<ApiException> { repository.fetchFoodsPage(20, 0) }
        }

    @Test
    fun fetchFoodsPageReadsOnlyTheCacheWhenAsked() =
        runTest {
            seedFoodInCache(TestFixtures.food(id = "1", name = "Apple"))

            val page = repository.fetchFoodsPage(20, 0, cacheOnly = true)

            assertEquals(listOf("1"), page.foods.map { it.id })
            assertTrue(page.fromCache)
            coVerify(exactly = 0) { api.getFoodsPaginated(any(), any()) }
        }

    @Test
    fun aFoodWithAQueuedDeleteDoesNotComeBackFromTheServer() =
        runTest {
            coEvery { api.getFoodsPaginated(any(), any()) } returns
                FoodsListResponse(
                    foods = listOf(TestFixtures.food(id = "1", name = "Gone"), TestFixtures.food(id = "2", name = "Kept")),
                    total = 2,
                )
            coEvery { syncQueue.all() } returns listOf(pendingUpdate("1").copy(operation = SyncOperation.DeleteFood("1")))

            val page = repository.fetchFoodsPaginated(20, 0)

            assertEquals(listOf("2"), page.foods.map { it.id })
            assertNull(repository.getFoodCached("1"))
        }

    @Test
    fun refreshFoodsKeepsTheLocalCopyOfAFoodWithAQueuedEdit() =
        runTest {
            seedFoodInCache(TestFixtures.food(id = "1", name = "Edited Offline"))
            coEvery { api.getFoodsDelta(any(), any(), any()) } returns deltaPage(listOf(TestFixtures.food(id = "1", name = "Server Copy")))
            coEvery { api.getFoodIds() } returns listOf("1")
            coEvery { syncQueue.all() } returns listOf(pendingUpdate("1"))

            repository.refreshFoods()

            assertEquals("Edited Offline", repository.getFoodCached("1")?.name)
        }

    @Test
    fun searchKeepsAFavoriteToggleThatIsStillQueued() =
        runTest {
            coEvery { syncQueue.all() } returns
                listOf(pendingUpdate("1").copy(operation = SyncOperation.ToggleFavorite("1", true)))
            seedFoodInCache(TestFixtures.food(id = "1", name = "Apple", isFavorite = false))

            val stale = TestFixtures.food(id = "1", name = "Apple", isFavorite = false)
            coEvery { api.searchFoods(any()) } returns listOf(stale)

            assertEquals(true, repository.searchFoods("app").single().isFavorite)
        }

    @Test
    fun fetchFoodsPaginatedKeepsTheLocalVersionOfAFoodWithAQueuedEdit() =
        runTest {
            seedFoodInCache(TestFixtures.food(id = "1", name = "Apple", isFavorite = true))
            coEvery { api.getFoodsPaginated(any(), any()) } returns
                FoodsListResponse(foods = listOf(TestFixtures.food(id = "1", name = "Apple", isFavorite = false)), total = 1)
            coEvery { syncQueue.all() } returns listOf(pendingUpdate("1"))

            val page = repository.fetchFoodsPaginated(20, 0)

            assertEquals(true, page.foods.single().isFavorite)
            assertEquals(true, repository.getFoodCached("1")?.isFavorite)
        }

    @Test
    fun searchOpenFoodFactsUsesServerProxyWhenSynced() =
        runTest {
            val hits = listOf(TestFixtures.offProduct())
            coEvery { api.searchOpenFoodFacts("juice") } returns OpenFoodFactsSearchResponse(hits)

            val found = repository.searchOpenFoodFacts("juice")

            assertEquals(hits, found.results)
            // A server from before 2.6.0 sends no `unavailable`.
            assertNull(found.unavailable)
        }

    @Test
    fun searchOpenFoodFactsKeepsTheOlderAnswerOfAServerThatCannotAsk() =
        runTest {
            val hits = listOf(TestFixtures.offProduct())
            coEvery { api.searchOpenFoodFacts("juice") } returns OpenFoodFactsSearchResponse(hits, unavailable = true)

            val found = repository.searchOpenFoodFacts("juice")

            assertEquals(hits, found.results)
            assertEquals(true, found.unavailable)
        }

    private val reporter = mockk<ErrorReporter>(relaxed = true)
    private var now = Instant.parse("2026-11-30T12:00:00Z")
    private val movingClock =
        object : Clock {
            override fun now() = now
        }

    private fun searching(
        mode: AppMode? = null,
        online: Boolean = true,
    ) = repositoryWith(mode, online, reporter, movingClock)

    @Test
    fun aFailedProxySearchIsUnavailableAndReported() =
        runTest {
            coEvery { api.searchOpenFoodFacts(any()) } throws RuntimeException("boom")

            val found = searching().searchOpenFoodFacts("juice")

            assertEquals(emptyList(), found.results)
            assertEquals(true, found.unavailable)
            verify { reporter.captureException(match { it.message == "boom" }) }
        }

    @Test
    fun anUnreachableServerOnlyLeavesABreadcrumb() =
        runTest {
            val repository = searching()
            for (failure in listOf(IOException("timed out"), ApiException("gateway", statusCode = 503))) {
                coEvery { api.searchOpenFoodFacts(any()) } throws failure

                assertEquals(true, repository.searchOpenFoodFacts("juice").unavailable)
            }

            verify(exactly = 2) { reporter.addBreadcrumb(any(), "openfoodfacts") }
            verify(exactly = 0) { reporter.captureException(any()) }
        }

    @Test
    fun aRateLimitOfTheServerHoldsSearchesBackUntilItsRetryAfterHasPassed() =
        runTest {
            val repository = searching()
            coEvery { api.searchOpenFoodFacts("juice") } throws ApiException("slow down", statusCode = 429, retryAfterSeconds = 30)
            assertEquals(true, repository.searchOpenFoodFacts("juice").unavailable)
            coEvery { api.searchOpenFoodFacts(any()) } returns OpenFoodFactsSearchResponse(listOf(TestFixtures.offProduct()))

            now += 29.seconds
            assertEquals(true, repository.searchOpenFoodFacts("milk").unavailable)
            coVerify(exactly = 1) { api.searchOpenFoodFacts(any()) }

            now += 1.seconds
            assertEquals(1, repository.searchOpenFoodFacts("milk").results.size)
            coVerify(exactly = 2) { api.searchOpenFoodFacts(any()) }
            verify(exactly = 0) { reporter.captureException(any()) }
        }

    @Test
    fun aRateLimitWithoutRetryAfterHoldsSearchesBackForAMinute() =
        runTest {
            val repository = searching()
            coEvery { api.searchOpenFoodFacts(any()) } throws ApiException("slow down", statusCode = 429)
            repository.searchOpenFoodFacts("juice")

            now += 59.seconds
            repository.searchOpenFoodFacts("juice")
            coVerify(exactly = 1) { api.searchOpenFoodFacts(any()) }

            now += 1.seconds
            repository.searchOpenFoodFacts("juice")
            coVerify(exactly = 2) { api.searchOpenFoodFacts(any()) }
        }

    @Test
    fun nothingIsAskedOfOpenFoodFactsOffline() =
        runTest {
            for (mode in listOf(null, AppMode.LOCAL)) {
                val found = searching(mode, online = false).searchOpenFoodFacts("juice")

                assertEquals(OpenFoodFactsSearchResponse(emptyList()), found)
            }

            coVerify(exactly = 0) { api.searchOpenFoodFacts(any()) }
            coVerify(exactly = 0) { offClient.searchProducts(any()) }
        }

    @Test
    fun aRefusalOnDeviceIsABreadcrumbAndASearchNotSentLeavesNothing() =
        runTest {
            val repository = searching(AppMode.LOCAL)
            coEvery { offClient.searchProducts("juice") } returns OpenFoodFactsSearch.Unavailable(429)
            coEvery { offClient.searchProducts("milk") } returns OpenFoodFactsSearch.Unavailable()

            assertEquals(true, repository.searchOpenFoodFacts("juice").unavailable)
            assertEquals(true, repository.searchOpenFoodFacts("milk").unavailable)

            verify(exactly = 1) { reporter.addBreadcrumb(any(), "openfoodfacts") }
            verify(exactly = 0) { reporter.captureException(any()) }
        }

    @Test
    fun anUnreadableOrUnexpectedAnswerOnDeviceIsReported() =
        runTest {
            val repository = searching(AppMode.LOCAL)
            val unreadable = IllegalStateException("unreadable")
            coEvery { offClient.searchProducts("juice") } returns OpenFoodFactsSearch.Unavailable(200, unreadable)
            coEvery { offClient.searchProducts("milk") } returns OpenFoodFactsSearch.Unavailable(400)

            assertEquals(true, repository.searchOpenFoodFacts("juice").unavailable)
            assertEquals(true, repository.searchOpenFoodFacts("milk").unavailable)

            verify { reporter.captureException(unreadable) }
            verify(exactly = 2) { reporter.captureException(any()) }
        }

    @Test
    fun aTimeoutOnDeviceOnlyLeavesABreadcrumb() =
        runTest {
            coEvery { offClient.searchProducts(any()) } throws IOException("timed out")

            val found = searching(AppMode.LOCAL).searchOpenFoodFacts("juice")

            assertEquals(true, found.unavailable)
            verify { reporter.addBreadcrumb(any(), "openfoodfacts") }
            verify(exactly = 0) { reporter.captureException(any()) }
        }

    @Test
    fun searchFoodsReturnsResults() =
        runTest {
            val results =
                listOf(
                    TestFixtures.food(id = "1", name = "Apple"),
                    TestFixtures.food(id = "2", name = "Apple Pie"),
                )
            coEvery { api.searchFoods("apple") } returns results

            val found = repository.searchFoods("apple")

            assertEquals(2, found.size)
        }

    @Test
    fun createFoodSavesLocallyAndEnqueuesSync() =
        runTest {
            val create =
                FoodCreate(
                    name = "Rice",
                    servingSize = 100.0,
                    servingUnit = ServingUnit.g,
                    calories = 130.0,
                    protein = 2.7,
                    carbs = 28.0,
                    fat = 0.3,
                    fiber = 0.4,
                )

            val result = repository.createFood(create)

            assertEquals("Rice", result.name)
            assertTrue(result.id.startsWith("temp_"))
            coVerify {
                syncQueue.enqueue(
                    match<SyncOperation> { it is SyncOperation.CreateFood && it.localId == result.id },
                )
            }
        }

    @Test
    fun deleteTempFoodRemovesQueuedCreateInsteadOfEnqueuingDelete() =
        runTest {
            repository.deleteFood("temp_abc")

            coVerify { syncQueue.removeByAffected("foods", "temp_abc") }
            coVerify(exactly = 0) { syncQueue.enqueue(any()) }
        }

    @Test
    fun findByBarcodeReturnsFood() =
        runTest {
            val food = TestFixtures.food(id = "1", name = "Milk")
            coEvery { api.getFoodByBarcode("123456") } returns food

            val result = repository.findByBarcode("123456")

            assertEquals("Milk", result?.name)
            val cached = db.userDataDatabaseQueries.selectFoodByBarcode("123456").executeAsOneOrNull()
            assertNull(cached)
        }

    @Test
    fun findByBarcodeReturnsNullWhenNotFound() =
        runTest {
            coEvery { api.getFoodByBarcode("000000") } returns null

            val result = repository.findByBarcode("000000")

            assertNull(result)
        }

    @Test
    fun findByBarcodeReturnsCachedWhenApiReturnsNull() =
        runTest {
            val food = TestFixtures.food(id = "1", name = "Cached Milk")
            seedFoodInCache(food.copy(barcode = "123456"))
            coEvery { api.getFoodByBarcode("123456") } returns null

            val result = repository.findByBarcode("123456")

            assertEquals("Cached Milk", result?.name)
        }

    @Test
    fun findByBarcodeReturnsCachedWhenApiFailsOffline() =
        runTest {
            val food = TestFixtures.food(id = "1", name = "Offline Milk")
            seedFoodInCache(food.copy(barcode = "123456"))
            coEvery { api.getFoodByBarcode("123456") } throws RuntimeException("Network error")

            val result = repository.findByBarcode("123456")

            assertEquals("Offline Milk", result?.name)
        }

    @Test
    fun findByBarcodeCachesApiResult() =
        runTest {
            val food = TestFixtures.food(id = "1", name = "Fresh Milk").copy(barcode = "123456")
            coEvery { api.getFoodByBarcode("123456") } returns food

            repository.findByBarcode("123456")

            val cached = db.userDataDatabaseQueries.selectFoodByBarcode("123456").executeAsOneOrNull()
            assertNotNull(cached)
            assertEquals("1", cached.id)
        }

    @Test
    fun deleteFoodDeletesLocallyAndEnqueuesSync() =
        runTest {
            val food = TestFixtures.food(id = "1", name = "To Delete")
            seedFoodInCache(food)

            repository.deleteFood("1")

            val cached = db.userDataDatabaseQueries.selectFoodById("1").executeAsOneOrNull()
            assertNull(cached)
            coVerify { syncQueue.enqueue(match<SyncOperation> { it is SyncOperation.DeleteFood && it.id == "1" }) }
        }

    @Test
    fun recentFoodsStateFlowStartsEmpty() {
        assertTrue(repository.recentFoods.value.isEmpty())
    }

    @Test
    fun resolveByNamePrefersExactCaseInsensitiveMatch() {
        seedFoodInCache(TestFixtures.food(id = "1", name = "Banana Bread"))
        seedFoodInCache(TestFixtures.food(id = "2", name = "banana"))

        val result = repository.resolveByName("Banana")

        assertEquals("2", result?.id)
    }

    @Test
    fun resolveByNameFallsBackToPrefixMatch() {
        seedFoodInCache(TestFixtures.food(id = "1", name = "Greek Yogurt"))
        seedFoodInCache(TestFixtures.food(id = "2", name = "Yogurt Drink"))

        val result = repository.resolveByName("Yogurt")

        assertEquals("2", result?.id)
    }

    @Test
    fun resolveByNameFallsBackToContainsMatch() {
        seedFoodInCache(TestFixtures.food(id = "1", name = "Whole Wheat Bread"))

        val result = repository.resolveByName("Wheat")

        assertEquals("1", result?.id)
    }

    @Test
    fun resolveByNameReturnsNullWhenNothingMatches() {
        seedFoodInCache(TestFixtures.food(id = "1", name = "Apple"))

        val result = repository.resolveByName("Pizza")

        assertNull(result)
    }

    private fun queueBulkUpload(
        id: String,
        state: String = "pending",
    ) {
        db.userDataDatabaseQueries.insertBulkJob(id, "user-1")
        if (state == "failed") db.userDataDatabaseQueries.markBulkJobFailed("rejected", id)
    }

    @Test
    fun refreshFoodsKeepsBulkImportedFoodsThatAreStillWaitingForTheirUpload() =
        runTest {
            seedFoodInCache(TestFixtures.food(id = "bulk-pending", name = "Waiting"))
            seedFoodInCache(TestFixtures.food(id = "bulk-failed", name = "Rejected"))
            seedFoodInCache(TestFixtures.food(id = "gone", name = "Merged Away"))
            queueBulkUpload("bulk-pending")
            queueBulkUpload("bulk-failed", state = "failed")
            coEvery { api.getFoodsDelta(any(), any(), any()) } returns deltaPage(emptyList())
            coEvery { api.getFoodIds() } returns emptyList()
            coEvery { syncQueue.all() } returns emptyList()

            repository.refreshFoods()

            assertEquals(setOf("bulk-pending", "bulk-failed"), cachedIds())
        }

    @Test
    fun refreshFoodsDoesNotCountUploadingFoodsAgainstTheServerTotal() =
        runTest {
            coEvery { api.getFoodsDelta(any(), any(), any()) } returns deltaPage(listOf(TestFixtures.food(id = "1", name = "One")))
            coEvery { api.getFoodIds() } returns listOf("1")
            coEvery { api.getFoodsPaginated(1, 0) } returns FoodsListResponse(foods = emptyList(), total = 1)
            coEvery { syncQueue.all() } returns emptyList()
            repository.refreshFoods()
            seedFoodInCache(TestFixtures.food(id = "bulk-pending", name = "Waiting"))
            queueBulkUpload("bulk-pending")

            repository.refreshFoods()

            coVerify(exactly = 1) { api.getFoodIds() }
        }

    @Test
    fun editingAFoodThatIsWaitingForItsBulkUploadStaysOnTheDevice() =
        runTest {
            val original = TestFixtures.food(id = "bulk-pending", name = "Waiting").copy(labels = listOf("bread"))
            seedFoodInCache(original)
            queueBulkUpload("bulk-pending")
            val create =
                FoodCreate(
                    name = "Renamed",
                    servingSize = 100.0,
                    servingUnit = ServingUnit.g,
                    calories = 10.0,
                    protein = 1.0,
                    carbs = 1.0,
                    fat = 1.0,
                    fiber = 1.0,
                )

            repository.updateFood("bulk-pending", create)
            repository.toggleFavorite("bulk-pending", true)
            repository.setLabels("bulk-pending", listOf("cake"))

            io.mockk.coVerify(exactly = 0) { syncQueue.enqueue(any()) }
            val stored =
                json.decodeFromString<Food>(
                    db.userDataDatabaseQueries
                        .selectFoodById("bulk-pending")
                        .executeAsOne()
                        .jsonData,
                )
            assertEquals("Renamed", stored.name)
            assertTrue(stored.isFavorite)
            assertEquals(listOf("cake"), stored.labels)
        }

    private fun storedFood(id: String): Food =
        json.decodeFromString(
            db.userDataDatabaseQueries
                .selectFoodById(id)
                .executeAsOne()
                .jsonData,
        )

    @Test
    fun ratingAFoodQueuesOnlyTheRatingAndUpdatesTheDevicesCopy() =
        runTest {
            seedFoodInCache(TestFixtures.food(id = "srv-1", name = "Every Curry"))
            val queued = mutableListOf<SyncOperation>()
            coEvery { syncQueue.enqueue(capture(queued)) } returns Unit

            val rated = repository.rateFood("srv-1", RatingEdit.Stars(4))
            repository.rateFood("srv-1", RatingEdit.Note("  Extra rice  "))

            assertEquals(4, rated?.rating)
            assertEquals(
                listOf<SyncOperation>(
                    SyncOperation.PatchFood("srv-1", """{"rating":4}""", emptyList()),
                    SyncOperation.PatchFood("srv-1", """{"ratingNote":"Extra rice"}""", emptyList()),
                ),
                queued,
            )
            assertEquals(4, storedFood("srv-1").rating)
            assertEquals("Extra rice", storedFood("srv-1").ratingNote)
            assertEquals(listOf("srv-1"), repository.ratedFoods().first().map { it.id })
        }

    @Test
    fun clearingTheStarsKeepsTheNoteAndSendsAnExplicitNull() =
        runTest {
            seedFoodInCache(TestFixtures.food(id = "srv-1", name = "Every Curry").copy(rating = 2, ratingNote = "Too salty"))
            val queued = mutableListOf<SyncOperation>()
            coEvery { syncQueue.enqueue(capture(queued)) } returns Unit

            val cleared = repository.rateFood("srv-1", RatingEdit.Stars(null))

            assertNull(cleared?.rating)
            assertEquals("Too salty", cleared?.ratingNote)
            assertEquals(listOf<SyncOperation>(SyncOperation.PatchFood("srv-1", "{}", listOf("rating"))), queued)
            assertEquals(emptyList(), repository.ratedFoods().first())
        }

    @Test
    fun removingTheRatingClearsStarsAndNoteInOneUpdateAndCanBePutBack() =
        runTest {
            seedFoodInCache(TestFixtures.food(id = "srv-1", name = "Every Curry").copy(rating = 2, ratingNote = "Too salty"))
            val queued = mutableListOf<SyncOperation>()
            coEvery { syncQueue.enqueue(capture(queued)) } returns Unit

            val removed = repository.rateFood("srv-1", RatingEdit.Removed)

            assertNull(removed?.rating)
            assertNull(removed?.ratingNote)
            assertEquals(emptyList(), repository.ratedFoods().first())

            repository.rateFood("srv-1", RatingEdit.Verdict(2, "Too salty"))

            assertEquals(2, storedFood("srv-1").rating)
            assertEquals("Too salty", storedFood("srv-1").ratingNote)
            assertEquals(
                listOf<SyncOperation>(
                    SyncOperation.PatchFood("srv-1", "{}", listOf("rating", "ratingNote")),
                    SyncOperation.PatchFood("srv-1", """{"rating":2,"ratingNote":"Too salty"}""", emptyList()),
                ),
                queued,
            )
        }

    @Test
    fun ratingAFoodThatIsNotUploadedYetGoesIntoItsQueuedCreate() =
        runTest {
            val queue = SyncQueue(cacheDb, json, appModeManager())
            val offline =
                FoodRepository(
                    api,
                    db,
                    cacheDb,
                    queue,
                    json,
                    NoopErrorReporter(),
                    appModeManager(),
                    mockk<OpenFoodFactsClient>(relaxed = true),
                    mockk<ConnectivityProvider>(relaxed = true) { every { isOnline } returns MutableStateFlow(false) },
                    kotlinx.coroutines.Dispatchers.Unconfined,
                )
            val created =
                offline.createFood(
                    FoodCreate(
                        name = "Every Curry",
                        servingSize = 1.0,
                        servingUnit = ServingUnit.g,
                        calories = 520.0,
                        protein = 24.0,
                        carbs = 60.0,
                        fat = 18.0,
                        fiber = 9.0,
                    ),
                )

            offline.rateFood(created.id, RatingEdit.Stars(5))
            offline.rateFood(created.id, RatingEdit.Note("Again"))
            offline.rateFood(created.id, RatingEdit.Stars(null))

            val create = queue.all().single().operation as SyncOperation.CreateFood
            val body = json.decodeFromString<FoodCreate>(create.body)
            assertNull(body.rating)
            assertEquals("Again", body.ratingNote)
            assertEquals("Every Curry", body.name)
        }

    @Test
    fun refreshKeepsARatingThatIsStillQueued() =
        runTest {
            seedFoodInCache(TestFixtures.food(id = "srv-1", name = "Every Curry").copy(rating = 4))
            coEvery { syncQueue.all() } returns
                listOf(
                    pendingUpdate("srv-1").copy(operation = SyncOperation.PatchFood("srv-1", """{"rating":4}""", emptyList())),
                )
            coEvery { api.getFoodsPaginated(any(), any()) } returns
                FoodsListResponse(foods = listOf(TestFixtures.food(id = "srv-1", name = "Every Curry")), total = 1)

            val page = repository.fetchFoodsPaginated()

            assertEquals(4, page.foods.single().rating)
            assertEquals(4, storedFood("srv-1").rating)
        }

    @Test
    fun editingASyncedFoodKeepsItsPhotoLabelsAndScoresLocally() =
        runTest {
            val original =
                TestFixtures.food(id = "srv-1", name = "Skyr").copy(
                    imageUrl = "https://img/skyr.jpg",
                    labels = listOf("yoghurt"),
                    nutriScore = "a",
                    novaGroup = 3,
                    additives = listOf("e330"),
                    ingredientsText = "milk",
                    createdAt = "2024-01-01T00:00:00Z",
                )
            seedFoodInCache(original)
            val create =
                FoodCreate(
                    name = "Skyr Natur",
                    servingSize = 150.0,
                    servingUnit = ServingUnit.g,
                    calories = 90.0,
                    protein = 16.0,
                    carbs = 4.0,
                    fat = 0.2,
                    fiber = 0.0,
                )

            val result = repository.updateFood("srv-1", create)

            assertEquals(
                original.copy(
                    name = "Skyr Natur",
                    servingSize = 150.0,
                    calories = 90.0,
                    protein = 16.0,
                    carbs = 4.0,
                    fat = 0.2,
                    fiber = 0.0,
                ),
                result,
            )
            val stored =
                json.decodeFromString<Food>(
                    db.userDataDatabaseQueries
                        .selectFoodById("srv-1")
                        .executeAsOne()
                        .jsonData,
                )
            assertEquals(result, stored)
            assertEquals(listOf("yoghurt"), repository.getFoodCached("srv-1")?.labels)
        }

    @Test
    fun editingAFoodQueuesTheFieldsTheFormEmptiedAsClearedKeys() =
        runTest {
            val loaded =
                TestFixtures.food(id = "srv-1", name = "Skyr").copy(
                    brand = "Emmi",
                    barcode = "7610000000000",
                    sodium = 0.1,
                    sugar = 4.0,
                    nutriScore = "a",
                    ingredientsText = "milk",
                )
            seedFoodInCache(loaded)
            val create =
                FoodCreate(
                    name = "Skyr",
                    servingSize = 100.0,
                    servingUnit = ServingUnit.g,
                    calories = 60.0,
                    protein = 11.0,
                    carbs = 4.0,
                    fat = 0.2,
                    fiber = 0.0,
                    sugar = 4.0,
                )

            val result = repository.updateFood("srv-1", create, before = loaded)

            coVerify {
                syncQueue.enqueue(
                    match { it is SyncOperation.UpdateFood && it.clearedKeys == listOf("barcode", "brand", "sodium") },
                )
            }
            assertNull(result.brand)
            assertNull(result.barcode)
            assertNull(result.sodium)
            assertEquals("a", result.nutriScore)
            assertEquals("milk", result.ingredientsText)
        }

    @Test
    fun aValueARefreshAddedWhileTheFormWasOpenIsNotCleared() =
        runTest {
            val loaded = TestFixtures.food(id = "srv-1", name = "Skyr").copy(brand = "Emmi", sugar = 4.0)
            seedFoodInCache(loaded.copy(sodium = 0.1, iron = 0.2))
            val create =
                FoodCreate(
                    name = "Skyr",
                    servingSize = 100.0,
                    servingUnit = ServingUnit.g,
                    calories = 60.0,
                    protein = 11.0,
                    carbs = 4.0,
                    fat = 0.2,
                    fiber = 0.0,
                    sugar = 4.0,
                )

            val result = repository.updateFood("srv-1", create, before = loaded)

            coVerify {
                syncQueue.enqueue(match { it is SyncOperation.UpdateFood && it.clearedKeys == listOf("brand") })
            }
            assertNull(result.brand)
            assertEquals(0.1, result.sodium)
            assertEquals(0.2, result.iron)
            assertEquals(result, cachedFood("srv-1"))
        }

    @Test
    fun anEditWithoutTheLoadedFoodClearsNothing() =
        runTest {
            seedFoodInCache(TestFixtures.food(id = "srv-1", name = "Skyr").copy(brand = "Emmi", sodium = 0.1))
            val create =
                FoodCreate(
                    name = "Skyr",
                    servingSize = 100.0,
                    servingUnit = ServingUnit.g,
                    calories = 60.0,
                    protein = 11.0,
                    carbs = 4.0,
                    fat = 0.2,
                    fiber = 0.0,
                )

            val result = repository.updateFood("srv-1", create)

            coVerify { syncQueue.enqueue(match { it is SyncOperation.UpdateFood && it.clearedKeys.isEmpty() }) }
            assertEquals("Emmi", result.brand)
            assertEquals(0.1, result.sodium)
        }

    @Test
    fun openingAFoodKeepsItsQueuedEdit() =
        runTest {
            seedFoodInCache(TestFixtures.food(id = "srv-1", name = "Skyr Natur"))
            coEvery { syncQueue.all() } returns
                listOf(queued(SyncOperation.UpdateFood("srv-1", """{"name":"Skyr Natur"}""", listOf("brand"))))
            coEvery { api.getFood("srv-1") } returns TestFixtures.food(id = "srv-1", name = "Skyr").copy(brand = "Emmi")

            val food = repository.getFood("srv-1")

            assertEquals("Skyr Natur", food.name)
            assertNull(food.brand)
            assertEquals(food, cachedFood("srv-1"))
        }

    @Test
    fun openingAFoodWithNothingQueuedStoresTheServerCopy() =
        runTest {
            seedFoodInCache(TestFixtures.food(id = "srv-1", name = "Skyr"))
            coEvery { syncQueue.all() } returns emptyList()
            coEvery { api.getFood("srv-1") } returns TestFixtures.food(id = "srv-1", name = "Skyr Natur")

            assertEquals("Skyr Natur", repository.getFood("srv-1").name)
            assertEquals("Skyr Natur", cachedFood("srv-1")?.name)
        }

    @Test
    fun openingAFoodStillWaitingToUploadDoesNotAskTheServer() =
        runTest {
            seedFoodInCache(TestFixtures.food(id = "temp_f1", name = "Skyr"))

            assertEquals("Skyr", repository.getFood("temp_f1").name)
            coVerify(exactly = 0) { api.getFood(any()) }
        }

    @Test
    fun openingAFoodByItsTempIdFindsItOnceUploaded() =
        runTest {
            coEvery { syncQueue.resolveId("temp_f1") } returns "srv-1"
            coEvery { syncQueue.all() } returns emptyList()
            coEvery { api.getFood("srv-1") } returns TestFixtures.food(id = "srv-1", name = "Skyr")

            assertEquals("srv-1", repository.getFood("temp_f1").id)
        }

    @Test
    fun mergingAFoodByItsTempIdSendsItsServerIdOnceUploaded() =
        runTest {
            coEvery { syncQueue.resolveId("temp_f1") } returns "srv-1"
            seedFoodInCache(TestFixtures.food(id = "srv-1", name = "Skyr"))
            coEvery { api.mergeFoods("keeper", listOf("srv-1")) } returns TestFixtures.food(id = "keeper", name = "Skyr nature")

            repository.mergeFoods(keeperId = "keeper", sourceIds = listOf("temp_f1"))

            assertNull(repository.getFoodCached("srv-1"))
        }

    @Test
    fun whereUsedAsksTheServerForAFoodOpenedByItsTempIdOnceUploaded() =
        runTest {
            coEvery { syncQueue.resolveId("temp_f1") } returns "srv-1"
            coEvery { api.getFoodUsage("srv-1") } returns FoodUsageResponse(emptyList(), 3, emptyList(), emptyList())

            assertEquals(3, repository.whereUsed("temp_f1").totalEntries)
        }

    @Test
    fun serverEnrichAppliesAQueuedEditsClearedFields() =
        runTest {
            seedFoodInCache(barcodeFood().copy(brand = null))
            coEvery { syncQueue.all() } returns
                listOf(queued(SyncOperation.UpdateFood("f1", """{"name":"Skyr"}""", listOf("brand", "sugar"))))
            coEvery { api.enrichFood("f1") } returns
                FoodEnrichResponse(food = barcodeFood(sugar = 4.5).copy(brand = "Emmi"), outcome = "updated")

            val result = repository.enrichFood("f1", "4000000000000")

            assertNull(result.food.brand)
            assertNull(result.food.sugar)
            assertEquals(result.food, cachedFood("f1"))
        }

    @Test
    fun deletingAFoodThatIsWaitingForItsBulkUploadDropsItsJobWithoutAServerCall() =
        runTest {
            seedFoodInCache(TestFixtures.food(id = "bulk-pending", name = "Waiting"))
            queueBulkUpload("bulk-pending")

            repository.deleteFood("bulk-pending")

            assertEquals(emptySet(), cachedIds())
            assertNull(db.userDataDatabaseQueries.selectBulkJob("bulk-pending").executeAsOneOrNull())
            coVerify(exactly = 0) { syncQueue.enqueue(any()) }
        }

    @Test
    fun searchTopsUpTheServersAnswerWithBulkFoodsStillWaitingForTheirUpload() =
        runTest {
            seedFoodInCache(TestFixtures.food(id = "bulk-pending", name = "Haferflocken"))
            seedFoodInCache(TestFixtures.food(id = "uploaded", name = "Haferbrei"))
            seedFoodInCache(TestFixtures.food(id = "plain", name = "Haferschleim"))
            queueBulkUpload("bulk-pending")
            queueBulkUpload("uploaded")
            db.userDataDatabaseQueries.markBulkJobDone("uploaded")
            coEvery { api.searchFoods("Hafer") } returns listOf(TestFixtures.food(id = "uploaded", name = "Haferbrei"))

            val found = repository.searchFoods("Hafer")

            assertEquals(listOf("uploaded", "bulk-pending"), found.map { it.id })
        }

    @Test
    fun searchLeavesTheServersAnswerAloneWhenNothingIsWaiting() =
        runTest {
            seedFoodInCache(TestFixtures.food(id = "plain", name = "Haferschleim"))
            coEvery { api.searchFoods("Hafer") } returns emptyList()

            assertEquals(emptyList(), repository.searchFoods("Hafer"))
        }

    private val offClient = mockk<OpenFoodFactsClient>(relaxed = true)

    private fun repositoryWith(
        mode: AppMode? = null,
        online: Boolean = true,
        errorReporter: ErrorReporter = NoopErrorReporter(),
        clock: Clock = Clock.System,
    ) = FoodRepository(
        api,
        db,
        cacheDb,
        syncQueue,
        json,
        errorReporter,
        appModeManager(mode),
        offClient,
        mockk<ConnectivityProvider>(relaxed = true) { every { isOnline } returns MutableStateFlow(online) },
        kotlinx.coroutines.Dispatchers.Unconfined,
        clock,
    )

    private fun barcodeFood(
        id: String = "f1",
        nutriScore: String? = null,
        sugar: Double? = null,
        servingSize: Double = 100.0,
    ) = TestFixtures
        .food(id = id, name = "Skyr")
        .copy(barcode = "4000000000000", nutriScore = nutriScore, sugar = sugar, servingSize = servingSize)

    private fun product(
        sugar: Double? = 10.0,
        nutriScore: OpenFoodFactsProduct.NutriScore? = OpenFoodFactsProduct.NutriScore.b,
    ) = OpenFoodFactsProduct(
        id = "4000000000000",
        name = "Skyr",
        brand = null,
        barcode = "4000000000000",
        imageUrl = null,
        nutriScore = nutriScore,
        novaGroup = null,
        servingSize = 100.0,
        servingUnit = "g",
        calories = 60.0,
        protein = 11.0,
        carbs = 4.0,
        fat = 0.2,
        fiber = 0.0,
        additives = null,
        ingredientsText = null,
        sugar = sugar,
    )

    private fun queued(operation: SyncOperation) =
        QueuedRequest(
            id = 1L,
            operation = operation,
            createdAt = 0L,
            retryCount = 0L,
            idempotencyKey = "k",
            clientEditedAt = "t",
            nextAttemptAt = 0L,
        )

    private fun enrichError(
        status: Int,
        body: String,
        retryAfter: String? = null,
    ): ApiException {
        val response =
            retryAfter?.let { value ->
                mockk<io.ktor.client.statement.HttpResponse> { every { headers } returns headersOf("Retry-After", value) }
            }
        return ApiException("HTTP $status", status, response, body)
    }

    private fun cachedFood(id: String) =
        db.userDataDatabaseQueries
            .selectFoodById(id)
            .executeAsOneOrNull()
            ?.let { json.decodeFromString<Food>(it.jsonData) }

    @Test
    fun serverEnrichCachesTheFoodTheServerReturnsAndNeverQueues() =
        runTest {
            seedFoodInCache(barcodeFood())
            val enriched = barcodeFood(nutriScore = "b").copy(offCheckedAt = "2026-11-12T10:00:00Z")
            coEvery { api.enrichFood("f1") } returns FoodEnrichResponse(food = enriched, outcome = "updated")

            val result = repository.enrichFood("f1", "4000000000000")

            assertEquals(FoodEnrichOutcome.UPDATED, result.outcome)
            assertEquals("b", result.food.nutriScore)
            assertEquals("b", cachedFood("f1")?.nutriScore)
            assertEquals("2026-11-12T10:00:00Z", cachedFood("f1")?.offCheckedAt)
            coVerify(exactly = 0) { syncQueue.enqueue(any()) }
            coVerify(exactly = 0) { api.updateFood(any(), any(), any(), any()) }
            coVerify(exactly = 0) { api.lookupOpenFoodFacts(any()) }
        }

    @Test
    fun serverEnrichReportsNotFoundAndTreatsAnUnknownOutcomeAsUnchanged() =
        runTest {
            coEvery { api.enrichFood("f1") } returnsMany
                listOf(
                    FoodEnrichResponse(food = barcodeFood(), outcome = "not_found"),
                    FoodEnrichResponse(food = barcodeFood(), outcome = "unchanged"),
                    FoodEnrichResponse(food = barcodeFood(), outcome = "partially_updated"),
                )

            assertEquals(FoodEnrichOutcome.NOT_FOUND, repository.enrichFood("f1", "4000000000000").outcome)
            assertEquals(FoodEnrichOutcome.UNCHANGED, repository.enrichFood("f1", "4000000000000").outcome)
            assertEquals(FoodEnrichOutcome.UNCHANGED, repository.enrichFood("f1", "4000000000000").outcome)
        }

    @Test
    fun serverEnrichShowsTheEnrichedFoodWithAQueuedEditOnTop() =
        runTest {
            seedFoodInCache(barcodeFood().copy(name = "Edited offline"))
            coEvery { syncQueue.all() } returns listOf(queued(SyncOperation.UpdateFood("f1", """{"name":"Edited offline"}""")))
            coEvery { api.enrichFood("f1") } returns FoodEnrichResponse(food = barcodeFood(nutriScore = "b"), outcome = "updated")

            val result = repository.enrichFood("f1", "4000000000000")

            assertEquals("Edited offline", result.food.name)
            assertEquals("b", result.food.nutriScore)
            assertEquals(result.food, cachedFood("f1"))
            assertEquals(FoodEnrichOutcome.UPDATED, result.outcome)
        }

    @Test
    fun serverEnrichKeepsAQueuedFavoriteToggleAndStillShowsTheEnrichedFields() =
        runTest {
            seedFoodInCache(barcodeFood().copy(isFavorite = true))
            coEvery { syncQueue.all() } returns listOf(queued(SyncOperation.ToggleFavorite("f1", true)))
            coEvery { api.enrichFood("f1") } returns
                FoodEnrichResponse(food = barcodeFood(nutriScore = "b", sugar = 4.5).copy(isFavorite = false), outcome = "updated")

            val result = repository.enrichFood("f1", "4000000000000")

            assertEquals(true, result.food.isFavorite)
            assertEquals("b", result.food.nutriScore)
            assertEquals(4.5, result.food.sugar)
            assertEquals(result.food, cachedFood("f1"))
            assertEquals(FoodEnrichOutcome.UPDATED, result.outcome)
        }

    @Test
    fun serverEnrichAppliesQueuedImageAndLabelChangesInOrder() =
        runTest {
            seedFoodInCache(barcodeFood())
            coEvery { syncQueue.all() } returns
                listOf(
                    queued(SyncOperation.SetFoodImage("f1", "/uploads/mine.webp")),
                    queued(SyncOperation.SetFoodLabels("f1", listOf("Yogurts", "skyr"))),
                )
            coEvery { api.enrichFood("f1") } returns
                FoodEnrichResponse(
                    food = barcodeFood(nutriScore = "a").copy(imageUrl = "https://images.openfoodfacts.org/skyr.jpg"),
                    outcome = "updated",
                )

            val result = repository.enrichFood("f1", "4000000000000")

            assertEquals("/uploads/mine.webp", result.food.imageUrl)
            assertEquals(listOf("skyr", "yogurt"), result.food.labels)
            assertEquals("a", result.food.nutriScore)
        }

    @Test
    fun serverEnrichLeavesAFoodWithAQueuedDeleteAlone() =
        runTest {
            coEvery { syncQueue.all() } returns listOf(queued(SyncOperation.DeleteFood("f1")))
            coEvery { api.enrichFood("f1") } returns FoodEnrichResponse(food = barcodeFood(nutriScore = "a"), outcome = "updated")

            repository.enrichFood("f1", "4000000000000")

            assertNull(cachedFood("f1"))
        }

    @Test
    fun serverEnrichKeepsANewerCopyTheDeltaSyncStoredMeanwhile() =
        runTest {
            val newer = barcodeFood(nutriScore = "b").copy(name = "Renamed elsewhere", serverModifiedAt = "2026-11-12T10:05:00Z")
            seedFoodInCache(newer)
            val older = barcodeFood(nutriScore = "b").copy(serverModifiedAt = "2026-11-12T10:00:00Z")
            coEvery { api.enrichFood("f1") } returns FoodEnrichResponse(food = older, outcome = "updated")

            val result = repository.enrichFood("f1", "4000000000000")

            assertEquals("Renamed elsewhere", result.food.name)
            assertEquals(newer, cachedFood("f1"))
        }

    @Test
    fun serverEnrichReplacesAnOlderCachedCopy() =
        runTest {
            seedFoodInCache(barcodeFood().copy(serverModifiedAt = "2026-11-12T09:00:00Z"))
            val enriched = barcodeFood(nutriScore = "c").copy(serverModifiedAt = "2026-11-12T10:00:00Z")
            coEvery { api.enrichFood("f1") } returns FoodEnrichResponse(food = enriched, outcome = "updated")

            repository.enrichFood("f1", "4000000000000")

            assertEquals(enriched, cachedFood("f1"))
        }

    @Test
    fun anUpdateThatChangesNothingShownIsReportedAsUnchanged() =
        runTest {
            seedFoodInCache(barcodeFood(nutriScore = "b"))
            coEvery { api.enrichFood("f1") } returns
                FoodEnrichResponse(food = barcodeFood(nutriScore = "b").copy(offCheckedAt = "2026-11-12T10:00:00Z"), outcome = "updated")

            assertEquals(FoodEnrichOutcome.UNCHANGED, repository.enrichFood("f1", "4000000000000").outcome)
        }

    @Test
    fun aFoodWhoseBulkUploadFailedIsNotSentToTheServer() =
        runTest {
            seedFoodInCache(barcodeFood())
            queueBulkUpload("f1", state = "failed")

            val thrown = assertFailsWith<FoodEnrichmentException> { repository.enrichFood("f1", "4000000000000") }

            assertEquals(FoodEnrichmentException.Reason.NOT_UPLOADED, thrown.reason)
            coVerify(exactly = 0) { api.enrichFood(any()) }
        }

    @Test
    fun barcodeFoodsAreCountedFromTheLocalMirror() =
        runTest {
            seedFoodInCache(TestFixtures.food(id = "plain"))
            seedFoodInCache(barcodeFood(id = "blank").copy(barcode = "  "))
            assertFalse(repository.hasBarcodeFoods())

            seedFoodInCache(barcodeFood(id = "scanned"))
            assertTrue(repository.hasBarcodeFoods())
        }

    @Test
    fun serverEnrichErrorCodesBecomeReasonsTheUserCanActOn() =
        runTest {
            val cases =
                listOf(
                    enrichError(400, """{"error":"No barcode","code":"no_barcode"}""") to FoodEnrichmentException.Reason.NO_BARCODE,
                    enrichError(404, """{"error":"Not found","code":"food_not_found"}""") to FoodEnrichmentException.Reason.FOOD_GONE,
                    enrichError(409, """{"error":"changed","code":"food_changed"}""") to FoodEnrichmentException.Reason.FOOD_CHANGED,
                    enrichError(503, """{"error":"down","code":"off_unavailable"}""", retryAfter = "30") to
                        FoodEnrichmentException.Reason.OFF_UNAVAILABLE,
                    enrichError(429, """{"error":"Too many requests"}""", retryAfter = "12") to FoodEnrichmentException.Reason.RATE_LIMITED,
                )
            for ((error, reason) in cases) {
                coEvery { api.enrichFood("f1") } throws error
                val thrown = assertFailsWith<FoodEnrichmentException> { repository.enrichFood("f1", "4000000000000") }
                assertEquals(reason, thrown.reason)
            }
            coEvery { api.enrichFood("f1") } throws enrichError(429, "slow down", retryAfter = "12")
            assertEquals(12L, assertFailsWith<FoodEnrichmentException> { repository.enrichFood("f1", "4000000000000") }.retryAfterSeconds)
            coVerify(exactly = 0) { syncQueue.enqueue(any()) }
        }

    @Test
    fun serverEnrichLetsUnexplainedFailuresThrough() =
        runTest {
            val errors =
                listOf(
                    enrichError(404, "Not Found"),
                    enrichError(503, "<html>Bad gateway</html>"),
                    enrichError(502, """{"error":"bad","code":"off_invalid_response"}"""),
                    enrichError(500, """{"error":"boom"}"""),
                )
            for (error in errors) {
                coEvery { api.enrichFood("f1") } throws error
                assertEquals(error, assertFailsWith<ApiException> { repository.enrichFood("f1", "4000000000000") })
            }
        }

    @Test
    fun serverEnrichOfflineFailsWithoutARequest() =
        runTest {
            val offline = repositoryWith(online = false)

            val thrown = assertFailsWith<FoodEnrichmentException> { offline.enrichFood("f1", "4000000000000") }

            assertEquals(FoodEnrichmentException.Reason.OFFLINE, thrown.reason)
            coVerify(exactly = 0) { api.enrichFood(any()) }
        }

    @Test
    fun serverEnrichMapsANetworkFailureToOffline() =
        runTest {
            coEvery { api.enrichFood("f1") } throws java.io.IOException("connection reset")

            val thrown = assertFailsWith<FoodEnrichmentException> { repository.enrichFood("f1", "4000000000000") }

            assertEquals(FoodEnrichmentException.Reason.OFFLINE, thrown.reason)
        }

    @Test
    fun aFoodTheServerDoesNotHaveYetIsEnrichedOnTheDevice() =
        runTest {
            val tempId = "temp_abc"
            seedFoodInCache(barcodeFood(id = tempId, servingSize = 150.0))
            coEvery { api.lookupOpenFoodFacts("4000000000000") } returns product(sugar = 10.0)

            val result = repository.enrichFood(tempId, "4000000000000")

            assertEquals(FoodEnrichOutcome.UPDATED, result.outcome)
            assertEquals(15.0, cachedFood(tempId)?.sugar)
            assertEquals("b", cachedFood(tempId)?.nutriScore)
            coVerify(exactly = 0) { api.enrichFood(any()) }
            coVerify(exactly = 1) { syncQueue.rewriteByAffected("foods", tempId, any()) }
        }

    @Test
    fun localModeEnrichFillsGapsScaledToTheServing() =
        runTest {
            val local = repositoryWith(mode = AppMode.LOCAL)
            seedFoodInCache(barcodeFood(servingSize = 30.0, nutriScore = "d"))
            coEvery { offClient.lookupProduct("4000000000000") } returns OpenFoodFactsLookup.Found(product(sugar = 20.0))

            val result = local.enrichFood("f1", "4000000000000")

            assertEquals(FoodEnrichOutcome.UPDATED, result.outcome)
            assertEquals(6.0, cachedFood("f1")?.sugar)
            assertEquals("b", cachedFood("f1")?.nutriScore)
            coVerify(exactly = 0) { api.enrichFood(any()) }
        }

    @Test
    fun localModeEnrichLeavesTheFoodAloneWhenNothingIsNewOrTheProductIsUnknown() =
        runTest {
            val local = repositoryWith(mode = AppMode.LOCAL)
            val stored = barcodeFood(sugar = 4.0, nutriScore = "b")
            seedFoodInCache(stored)
            coEvery { offClient.lookupProduct("4000000000000") } returnsMany
                listOf(OpenFoodFactsLookup.Found(product(sugar = 10.0)), OpenFoodFactsLookup.NotFound)

            assertEquals(FoodEnrichOutcome.UNCHANGED, local.enrichFood("f1", "4000000000000").outcome)
            assertEquals(FoodEnrichOutcome.NOT_FOUND, local.enrichFood("f1", "4000000000000").outcome)
            assertEquals(stored, cachedFood("f1"))
        }

    @Test
    fun localModeEnrichSeedsLabelsFromCategoriesOnlyForAnUnlabelledFood() =
        runTest {
            val local = repositoryWith(mode = AppMode.LOCAL)
            seedFoodInCache(barcodeFood(sugar = 4.0, nutriScore = "b"))
            val categorised = product(sugar = 10.0).copy(categoriesTags = listOf("en:dairies", "en:skyrs", "en:plain-skyrs"))
            coEvery { offClient.lookupProduct("4000000000000") } returns OpenFoodFactsLookup.Found(categorised)

            val first = local.enrichFood("f1", "4000000000000")
            val second = local.enrichFood("f1", "4000000000000")

            assertEquals(FoodEnrichOutcome.UPDATED, first.outcome)
            assertEquals(listOf("dairy", "plain skyr", "skyr"), first.food.labels)
            assertEquals(listOf("dairy", "plain skyr", "skyr"), cachedFood("f1")?.labels)
            assertEquals(FoodEnrichOutcome.UNCHANGED, second.outcome)
        }

    @Test
    fun localModeEnrichTellsAnOpenFoodFactsOutageApartFromAnUnknownBarcode() =
        runTest {
            val local = repositoryWith(mode = AppMode.LOCAL)
            seedFoodInCache(barcodeFood())
            val cases =
                listOf(
                    OpenFoodFactsLookup.Unavailable(503, 30) to 30L,
                    OpenFoodFactsLookup.Unavailable(429, null) to null,
                    OpenFoodFactsLookup.Unavailable(200, null, RuntimeException("unreadable")) to null,
                )
            for ((lookup, retryAfter) in cases) {
                coEvery { offClient.lookupProduct("4000000000000") } returns lookup
                val thrown = assertFailsWith<FoodEnrichmentException> { local.enrichFood("f1", "4000000000000") }
                assertEquals(FoodEnrichmentException.Reason.OFF_UNAVAILABLE, thrown.reason)
                assertEquals(retryAfter, thrown.retryAfterSeconds)
            }

            coEvery { offClient.lookupProduct("4000000000000") } throws java.io.IOException("timeout")
            assertEquals(
                FoodEnrichmentException.Reason.OFF_UNAVAILABLE,
                assertFailsWith<FoodEnrichmentException> { local.enrichFood("f1", "4000000000000") }.reason,
            )
            assertEquals(barcodeFood(), cachedFood("f1"))
        }

    @Test
    fun localModeEnrichNeedsAConnection() =
        runTest {
            val local = repositoryWith(mode = AppMode.LOCAL, online = false)
            seedFoodInCache(barcodeFood())

            val thrown = assertFailsWith<FoodEnrichmentException> { local.enrichFood("f1", "4000000000000") }

            assertEquals(FoodEnrichmentException.Reason.OFFLINE, thrown.reason)
            coVerify(exactly = 0) { offClient.lookupProduct(any()) }
        }

    @Test
    fun enhanceFoodsRunCallsGoStraightToTheServer() =
        runTest {
            val running =
                FoodEnrichmentStatusResponse(
                    candidates = 3,
                    job = FoodEnrichmentJob("running", 3, 1, 1, 0, 0, "2026-11-12T10:00:00Z", null),
                )
            coEvery { api.getFoodEnrichmentStatus() } returns running
            coEvery { api.startFoodEnrichment() } returns running
            coEvery { api.cancelFoodEnrichment() } returns running.copy(job = running.job?.copy(state = "cancelled"))

            assertEquals(running, repository.foodEnrichmentStatus())
            assertEquals(running, repository.startFoodEnrichment())
            assertEquals("cancelled", repository.cancelFoodEnrichment().job?.state)
            coVerify(exactly = 0) { syncQueue.enqueue(any()) }
        }

    @Test
    fun enhanceFoodsRunCallsReportOfflineAndRateLimits() =
        runTest {
            val offline = repositoryWith(online = false)
            assertEquals(
                FoodEnrichmentException.Reason.OFFLINE,
                assertFailsWith<FoodEnrichmentException> { offline.startFoodEnrichment() }.reason,
            )
            coVerify(exactly = 0) { api.startFoodEnrichment() }

            coEvery { api.cancelFoodEnrichment() } throws enrichError(429, """{"error":"Too many requests"}""", retryAfter = "40")
            val limited = assertFailsWith<FoodEnrichmentException> { repository.cancelFoodEnrichment() }
            assertEquals(FoodEnrichmentException.Reason.RATE_LIMITED, limited.reason)
            assertEquals(40L, limited.retryAfterSeconds)
        }

    @Test
    fun enhanceFoodsRunIsRefusedInLocalMode() =
        runTest {
            assertFailsWith<IllegalStateException> { repositoryWith(mode = AppMode.LOCAL).foodEnrichmentStatus() }
            coVerify(exactly = 0) { api.getFoodEnrichmentStatus() }
        }

    /**
     * The server lists recent foods by their latest entry's creation time. The local list
     * ordered by entry date only, so foods logged the same day came out in any order and
     * a food logged for a later day jumped above ones logged after it.
     */
    @Test
    fun localRecentFoodsListTheLatestLoggedFirstLikeTheServer() =
        runTest {
            listOf("a", "b", "c", "d", "e", "f").forEach { seedFoodInCache(TestFixtures.food(id = it, name = it)) }
            log("e1", "a", "2024-01-14", "2024-01-14T08:00:00.000Z")
            log("e2", "a", "2024-01-15", "2024-01-15T07:00:00.000Z")
            log("e3", "b", "2024-01-15", "2024-01-15T12:00:00.000Z")
            log("e4", "c", "2024-01-16", "2024-01-15T09:00:00.000Z")
            log("e5", "e", "2024-01-13", null, eatenAt = "2024-01-13T10:00:00Z")
            log("e6", "d", "2024-01-13", "2024-01-13T10:00:00Z")
            // A row without any log time falls back to its date.
            legacyRow(Entry(id = "e7", foodId = "f", date = "2024-01-14", mealType = "Lunch", servings = 1.0))

            assertEquals(listOf("b", "c", "a", "f", "d", "e"), repository.localRecentFoods(10).map { it.id })
            assertEquals(listOf("b", "c"), repository.localRecentFoods(2).map { it.id })
        }

    @Test
    fun entriesCachedBeforeTheLogTimeColumnTakeItFromTheirJson() =
        runTest {
            listOf("a", "b").forEach { seedFoodInCache(TestFixtures.food(id = it, name = it)) }
            log("e1", "a", "2024-01-15", "2024-01-15T12:00:00.000Z")
            legacyRow(
                Entry(
                    id = "e2",
                    foodId = "b",
                    date = "2024-01-15",
                    mealType = "Dinner",
                    servings = 1.0,
                    createdAt = "2024-01-15T18:00:00.000Z",
                ),
            )

            assertEquals(listOf("b", "a"), repository.localRecentFoods(10).map { it.id })
            assertEquals(emptyList(), db.userDataDatabaseQueries.selectEntriesWithoutLoggedAt().executeAsList())
        }

    /**
     * The server computes an entry's name and macros from its food as it is now, so a
     * Local-mode diary must not keep the numbers from before a food edit: they changed
     * the moment the entries were uploaded after sign-in.
     */
    @Test
    fun aFoodEditChangesTheEntriesThatLogItAsTheServerWould() =
        runTest {
            val local = repositoryWith(mode = AppMode.LOCAL)
            val entries = EntryRepository(api, db, cacheDb, syncQueue, json, NoopErrorReporter(), appModeManager(AppMode.LOCAL))
            val skyr = TestFixtures.food(id = "f1", name = "Skyr")
            seedFoodInCache(skyr)
            val logged =
                entries.createEntry(
                    EntryCreate(mealType = "Lunch", servings = 2.0, date = "2024-01-15", foodId = "f1"),
                    food = skyr,
                )
            val fromServer =
                Entry(
                    id = "e-server",
                    foodId = "f1",
                    date = "2024-01-15",
                    mealType = "Dinner",
                    servings = 1.0,
                    foodName = "Skyr",
                    calories = 200.0,
                    protein = 20.0,
                    carbs = 25.0,
                    fat = 8.0,
                    fiber = 3.0,
                    servingSize = 100.0,
                    servingUnit = "g",
                )
            db.userDataDatabaseQueries.cacheEntryRow(fromServer, json)
            db.userDataDatabaseQueries.cacheEntryRow(
                fromServer.copy(id = "e-quick", mealType = "Snacks", quickCalories = 150.0, calories = 150.0),
                json,
            )
            val half =
                entries.createEntry(
                    EntryCreate(
                        mealType = "Breakfast",
                        servings = 1.0,
                        date = "2024-01-15",
                        foodId = "f1",
                        quickName = "Half a Skyr",
                        quickCalories = 100.0,
                    ),
                    food = skyr,
                )
            val halfLogged = entries.entriesByDateOnce("2024-01-15").single { it.id == half.id }
            assertEquals("Half a Skyr", halfLogged.resolvedName())
            assertEquals(100.0, halfLogged.resolvedCalories())
            assertEquals(
                100.0,
                db.userDataDatabaseQueries
                    .selectEntryById(half.id)
                    .executeAsOne()
                    .calories,
            )
            val rewritten = mutableListOf<Set<String>>()
            local.onEntriesRewritten = { rewritten += it }

            local.updateFood(
                "f1",
                FoodCreate(
                    name = "Skyr nature",
                    servingSize = 150.0,
                    servingUnit = ServingUnit.g,
                    calories = 120.0,
                    protein = 15.0,
                    carbs = 6.0,
                    fat = 0.3,
                    fiber = 0.0,
                ),
                before = skyr,
            )

            val logs = entries.entriesByDateOnce("2024-01-15")
            val day = logs.associateBy { it.id }
            assertEquals(listOf("Skyr nature", "Skyr nature"), listOf(logged.id, "e-server").map { day.getValue(it).resolvedName() })
            assertEquals(240.0, day.getValue(logged.id).resolvedCalories())
            assertEquals(30.0, day.getValue(logged.id).resolvedProtein())
            assertEquals(120.0, day.getValue("e-server").resolvedCalories())
            assertEquals(150.0, day.getValue("e-server").servingSize)
            assertEquals(150.0, day.getValue("e-quick").resolvedCalories())
            assertEquals(15.0, day.getValue("e-quick").resolvedProtein())
            assertEquals("Half a Skyr", day.getValue(half.id).resolvedName())
            assertEquals(100.0, day.getValue(half.id).resolvedCalories())
            assertEquals(15.0, day.getValue(half.id).resolvedProtein())
            assertEquals(610.0, logs.totalMacros().calories)
            val row = db.userDataDatabaseQueries.selectEntryById(logged.id).executeAsOne()
            assertEquals("Skyr nature", row.foodName)
            assertEquals(120.0, row.calories)
            assertEquals(
                "Half a Skyr",
                db.userDataDatabaseQueries
                    .selectEntryById(half.id)
                    .executeAsOne()
                    .foodName,
            )
            assertEquals(listOf(setOf("2024-01-15")), rewritten)
        }

    @Test
    fun aFoodEditOfFieldsNoEntryShowsLeavesItsEntriesAlone() =
        runTest {
            val local = repositoryWith(mode = AppMode.LOCAL)
            val skyr = TestFixtures.food(id = "f1", name = "Skyr")
            seedFoodInCache(skyr)
            log("e1", "f1", "2024-01-15", createdAt = "2024-01-15T08:00:00Z")
            val before = db.userDataDatabaseQueries.selectEntryById("e1").executeAsOne()
            val rewritten = mutableListOf<Set<String>>()
            local.onEntriesRewritten = { rewritten += it }

            local.updateFood("f1", skyrCreate("Skyr").copy(barcode = "7610000000000", iron = 2.0), before = skyr)

            assertEquals(emptyList(), rewritten)
            assertEquals(before, db.userDataDatabaseQueries.selectEntryById("e1").executeAsOne())
            assertEquals("7610000000000", local.getFoodCached("f1")?.barcode)
        }

    @Test
    fun aFoodEditIsQueuedAndReportedWhenItsEntriesCannotBeRewritten() =
        runTest {
            val driver = JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY)
            UserDataDatabase.Schema.create(driver)
            db = UserDataDatabase(driver)
            val reported = mutableListOf<Throwable>()
            val reporter =
                object : com.bissbilanz.ErrorReporter {
                    override fun captureException(e: Throwable) {
                        reported.add(e)
                    }
                }
            val synced =
                FoodRepository(
                    api,
                    db,
                    cacheDb,
                    syncQueue,
                    json,
                    reporter,
                    appModeManager(),
                    offClient,
                    mockk<ConnectivityProvider>(relaxed = true) { every { isOnline } returns MutableStateFlow(true) },
                    kotlinx.coroutines.Dispatchers.Unconfined,
                )
            val skyr = TestFixtures.food(id = "f1", name = "Skyr")
            seedFoodInCache(skyr)
            driver.execute(null, "DROP TABLE CachedEntry", 0)

            synced.updateFood("f1", skyrCreate("Skyr nature"), before = skyr)

            coVerify { syncQueue.enqueue(match { it is SyncOperation.UpdateFood && it.id == "f1" }) }
            assertEquals("Skyr nature", synced.getFoodCached("f1")?.name)
            assertEquals(1, reported.size)
        }

    /** [TestFixtures.food] as the edit form sends it back. */
    private fun skyrCreate(name: String) =
        FoodCreate(
            name = name,
            servingSize = 100.0,
            servingUnit = ServingUnit.g,
            calories = 200.0,
            protein = 20.0,
            carbs = 25.0,
            fat = 8.0,
            fiber = 3.0,
        )

    /** A row as it was cached before `CachedEntry.loggedAt` existed. */
    private fun legacyRow(entry: Entry) =
        db.userDataDatabaseQueries.insertEntry(
            entry.id,
            entry.date,
            entry.mealType,
            entry.servings,
            entry.foodId,
            null,
            null,
            0.0,
            0.0,
            0.0,
            0.0,
            0.0,
            json.encodeToString(entry),
            null,
            null,
        )

    private fun log(
        id: String,
        foodId: String,
        date: String,
        createdAt: String?,
        eatenAt: String? = null,
    ) = db.userDataDatabaseQueries.cacheEntryRow(
        Entry(id = id, foodId = foodId, date = date, mealType = "Lunch", servings = 1.0, createdAt = createdAt, eatenAt = eatenAt),
        json,
    )

    private fun seedFoodInCache(food: Food) {
        db.userDataDatabaseQueries.insertFood(
            id = food.id,
            name = food.name,
            brand = food.brand,
            calories = food.calories,
            protein = food.protein,
            carbs = food.carbs,
            fat = food.fat,
            fiber = food.fiber,
            isFavorite = if (food.isFavorite) 1L else 0L,
            barcode = food.barcode,
            jsonData = json.encodeToString(food),
            rating = food.rating?.toLong(),
        )
    }
}
