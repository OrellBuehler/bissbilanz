package com.bissbilanz.repository

import app.cash.sqldelight.driver.jdbc.sqlite.JdbcSqliteDriver
import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.ApiException
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.OpenFoodFactsClient
import com.bissbilanz.api.generated.model.Food
import com.bissbilanz.api.generated.model.SwissFoodSearchResponse
import com.bissbilanz.mode.AppMode
import com.bissbilanz.sync.ConnectivityProvider
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.test.TestFixtures
import com.bissbilanz.test.appModeManager
import com.bissbilanz.test.inMemoryCacheDatabase
import com.bissbilanz.test.inMemoryUserDataDatabase
import com.bissbilanz.userdata.UserDataDatabase
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.runTest
import kotlinx.io.IOException
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull
import kotlin.test.assertSame

class SwissFoodRepositoryTest {
    private lateinit var api: BissbilanzApi
    private lateinit var db: UserDataDatabase
    private val json = Json { ignoreUnknownKeys = true }
    private val online = MutableStateFlow(true)
    private val reported = mutableListOf<Throwable>()
    private val reporter =
        object : ErrorReporter {
            override fun captureException(e: Throwable) {
                reported += e
            }
        }

    @BeforeTest
    fun setup() {
        api = mockk()
        db = inMemoryUserDataDatabase()
    }

    private fun repository(mode: AppMode? = null) =
        FoodRepository(
            api,
            db,
            inMemoryCacheDatabase(),
            mockk<SyncQueue>(relaxed = true) { coEvery { resolveId(any()) } answers { firstArg() } },
            json,
            reporter,
            appModeManager(mode),
            mockk<OpenFoodFactsClient>(relaxed = true),
            mockk<ConnectivityProvider> { every { isOnline } returns online },
            Dispatchers.Unconfined,
        )

    private fun hits(vararg names: String) =
        SwissFoodSearchResponse(names.mapIndexed { i, name -> TestFixtures.swissProduct(id = "$i", name = name) }, unavailable = false)

    private fun seedFood(food: Food) {
        db.userDataDatabaseQueries.insertFood(
            id = food.id,
            name = food.name,
            brand = food.brand,
            calories = food.calories,
            protein = food.protein,
            carbs = food.carbs,
            fat = food.fat,
            fiber = food.fiber,
            isFavorite = 0L,
            barcode = food.barcode,
            jsonData = json.encodeToString(food),
            rating = food.rating?.toLong(),
        )
    }

    @Test
    fun searchAsksTheServerInTheGivenLanguage() =
        runTest {
            coEvery { api.searchSwissFoods("apf", "de") } returns hits("Apfel, roh", "Apfelmus")

            val found = repository().searchSwissFoods("apf", "de")

            assertEquals(listOf("Apfel, roh", "Apfelmus"), found.map { it.name })
        }

    @Test
    fun hitsTheUserAlreadyHasAFoodNamedLikeAreLeftOut() =
        runTest {
            seedFood(TestFixtures.food(id = "mine", name = "apple, RAW"))
            coEvery { api.searchSwissFoods(any(), any()) } returns hits("Apple, raw", "Apple juice")

            val found = repository().searchSwissFoods("apple", "en")

            assertEquals(listOf("Apple juice"), found.map { it.name })
        }

    @Test
    fun aHitTheServerListsTwiceIsShownOnce() =
        runTest {
            val apple = TestFixtures.swissProduct()
            coEvery { api.searchSwissFoods(any(), any()) } returns SwissFoodSearchResponse(listOf(apple, apple), unavailable = false)

            assertEquals(listOf("290"), repository().searchSwissFoods("apple", "en").map { it.id })
        }

    @Test
    fun aFailingLookupOfTheUsersFoodsIsReportedAndAnswersWithNothing() =
        runTest {
            val driver = JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY)
            UserDataDatabase.Schema.create(driver)
            db = UserDataDatabase(driver)
            val repository = repository()
            driver.execute(null, "DROP TABLE CachedFood", 0)
            coEvery { api.searchSwissFoods(any(), any()) } returns hits("Apple, raw")

            assertEquals(emptyList(), repository.searchSwissFoods("apple", "en"))
            assertEquals(1, reported.size)
        }

    @Test
    fun anUnavailableDatabaseIsAnEmptyGroup() =
        runTest {
            coEvery { api.searchSwissFoods(any(), any()) } returns SwissFoodSearchResponse(emptyList(), unavailable = true)

            assertEquals(emptyList(), repository().searchSwissFoods("apple", "en"))
            assertEquals(emptyList(), reported)
        }

    @Test
    fun localModeAndOfflineNeverAskTheServer() =
        runTest {
            assertEquals(emptyList(), repository(AppMode.LOCAL).searchSwissFoods("apple", "en"))

            online.value = false
            assertEquals(emptyList(), repository().searchSwissFoods("apple", "en"))

            coVerify(exactly = 0) { api.searchSwissFoods(any(), any()) }
        }

    @Test
    fun anOlderServerARateLimitAndAnOutageAreQuietlyEmpty() =
        runTest {
            val repository = repository()
            for (failure in listOf(
                ApiException("gone", 404),
                ApiException("slow down", 429),
                ApiException("down", 503),
                IOException("reset"),
            )) {
                coEvery { api.searchSwissFoods(any(), any()) } throws failure

                assertEquals(emptyList(), repository.searchSwissFoods("apple", "en"))
            }
            assertEquals(emptyList(), reported)
        }

    @Test
    fun anUnexpectedFailureIsReportedAndEmpty() =
        runTest {
            val failure = ApiException("boom", 500)
            coEvery { api.searchSwissFoods(any(), any()) } throws failure

            assertEquals(emptyList(), repository().searchSwissFoods("apple", "en"))
            assertEquals(listOf<Throwable>(failure), reported)
        }

    @Test
    fun adoptingCachesTheSavedFoodAndAnnouncesIt() =
        runTest {
            val saved = TestFixtures.food(id = "food-swiss", name = "Apple, raw")
            coEvery { api.saveSwissFood("290", "en") } returns saved
            var changes = 0
            val repository = repository().apply { onFoodChanged = { changes++ } }

            val food = repository.adoptSwissFood("290", "en")

            assertEquals("food-swiss", food?.id)
            assertEquals("Apple, raw", repository.getFoodCached("food-swiss")?.name)
            assertEquals(1, changes)
        }

    @Test
    fun adoptingWhenTheDatabaseCannotHandItOverIsNull() =
        runTest {
            val repository = repository()
            for (failure in listOf(ApiException("gone", 404), ApiException("slow down", 429), ApiException("down", 503))) {
                coEvery { api.saveSwissFood(any(), any()) } throws failure

                assertNull(repository.adoptSwissFood("290", "en"))
            }
            assertEquals(emptyList(), reported)
        }

    @Test
    fun anUnexpectedAdoptionFailureIsThrown() =
        runTest {
            val failure = ApiException("boom", 500)
            coEvery { api.saveSwissFood(any(), any()) } throws failure

            assertSame(failure, assertFailsWith<ApiException> { repository().adoptSwissFood("290", "en") })
        }

    @Test
    fun localModeCannotAdopt() =
        runTest {
            assertFailsWith<IllegalStateException> { repository(AppMode.LOCAL).adoptSwissFood("290", "en") }
            coVerify(exactly = 0) { api.saveSwissFood(any(), any()) }
        }
}
