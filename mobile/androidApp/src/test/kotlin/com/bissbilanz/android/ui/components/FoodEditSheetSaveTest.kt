package com.bissbilanz.android.ui.components

import android.app.Application
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextClearance
import androidx.test.core.app.ApplicationProvider
import app.cash.sqldelight.db.SqlDriver
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.images.FoodImageUploader
import com.bissbilanz.android.ui.swissProduct
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.OpenFoodFactsClient
import com.bissbilanz.api.generated.model.Food
import com.bissbilanz.api.generated.model.FoodCreate
import com.bissbilanz.cache.BissbilanzDatabase
import com.bissbilanz.cache.DatabaseDriverFactory
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.model.ServingUnit
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.sync.ConnectivityProvider
import com.bissbilanz.sync.SyncOperation
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.userdata.UserDataDatabase
import io.mockk.coEvery
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.koin.core.context.startKoin
import org.koin.core.context.stopKoin
import org.koin.dsl.module
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * The edit sheet's save diffs the form against the food it was filled from, never against
 * the cache at save time: a refresh while the sheet is open can add a value the user never
 * saw, and diffing against it would clear that value on the server. Runs the real sheet on
 * the real [FoodRepository] and [SyncQueue], so the queued PATCH is what the sheet sends.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = FoodEditSheetSaveTest.TestApp::class)
class FoodEditSheetSaveTest {
    class TestApp : Application()

    @get:Rule
    val composeTestRule = createComposeRule()

    private val json =
        Json {
            ignoreUnknownKeys = true
            encodeDefaults = false
            isLenient = true
        }
    private val api: BissbilanzApi = mockk()
    private val reported = mutableListOf<Throwable>()
    private val drivers = mutableListOf<SqlDriver>()
    private lateinit var syncQueue: SyncQueue
    private lateinit var repository: FoodRepository

    private val loaded =
        Food(
            id = "srv-1",
            userId = "user-1",
            name = "Skyr",
            brand = "Emmi",
            servingSize = 150.0,
            servingUnit = Food.ServingUnit.g,
            calories = 98.0,
            protein = 16.0,
            carbs = 6.0,
            fat = 0.2,
            fiber = 0.0,
            barcode = null,
            isFavorite = false,
            nutriScore = null,
            novaGroup = null,
            additives = null,
            ingredientsText = null,
            imageUrl = null,
            sodium = 0.05,
        )

    @Before
    fun setup() {
        val app = ApplicationProvider.getApplicationContext<Application>()
        val factory = DatabaseDriverFactory(app)
        val cacheDb = BissbilanzDatabase(factory.createDriver().also(drivers::add))
        val userDb = UserDataDatabase(factory.createUserDataDriver().also(drivers::add))
        val appModeManager = AppModeManager(mockk(relaxed = true))
        val errorReporter =
            object : ErrorReporter {
                override fun captureException(e: Throwable) {
                    reported += e
                }
            }
        syncQueue = SyncQueue(cacheDb, json, appModeManager)
        repository =
            FoodRepository(
                api,
                userDb,
                cacheDb,
                syncQueue,
                json,
                errorReporter,
                appModeManager,
                mockk<OpenFoodFactsClient>(relaxed = true),
                mockk<ConnectivityProvider> { every { isOnline } returns MutableStateFlow(true) },
                Dispatchers.Unconfined,
            )
        startKoin {
            modules(
                module {
                    single { repository }
                    single<ErrorReporter> { errorReporter }
                    single { json }
                    single<FoodImageUploader> { mockk(relaxed = true) }
                },
            )
        }
    }

    @After
    fun tearDown() {
        stopKoin()
        drivers.forEach(SqlDriver::close)
    }

    @Test
    fun aNutrientARefreshAddsWhileTheSheetIsOpenIsNotClearedBySavingIt() {
        coEvery { api.getFood("srv-1") } returnsMany listOf(loaded, loaded.copy(magnesium = 12.0))
        var saved = false
        composeTestRule.setContent { BissbilanzTheme { FoodEditSheet("srv-1", onDismiss = {}, onSaved = { saved = true }) } }
        composeTestRule.waitUntil(TIMEOUT_MS) { formShows("Emmi") }

        refreshUnderneath()
        save { saved }

        assertEquals(listOf(emptyList()), queuedEdits().map { it.clearedKeys })
        assertEquals(12.0, repository.getFoodCached("srv-1")?.magnesium)
        assertEquals(emptyList(), reported)
    }

    @Test
    fun theFoodTheFormWasFilledFromOutlivesARecreatedScreen() {
        coEvery { api.getFood("srv-1") } returnsMany listOf(loaded, loaded.copy(magnesium = 12.0))
        var saved = false
        val restoration = StateRestorationTester(composeTestRule)
        restoration.setContent { BissbilanzTheme { FoodEditSheet("srv-1", onDismiss = {}, onSaved = { saved = true }) } }
        composeTestRule.waitUntil(TIMEOUT_MS) { formShows("Emmi") }

        restoration.emulateSavedInstanceStateRestore()
        refreshUnderneath()
        composeTestRule.onNodeWithText("Emmi").performTextClearance()
        save { saved }

        assertEquals(listOf(listOf("brand")), queuedEdits().map { it.clearedKeys })
        assertEquals(12.0, repository.getFoodCached("srv-1")?.magnesium)
        assertEquals(emptyList(), reported)
    }

    @Test
    fun savingAFoodTheWebStoredWithABlankBrandClearsNothing() {
        coEvery { api.getFood("srv-1") } returns loaded.copy(brand = "")
        var saved = false
        composeTestRule.setContent { BissbilanzTheme { FoodEditSheet("srv-1", onDismiss = {}, onSaved = { saved = true }) } }
        composeTestRule.waitUntil(TIMEOUT_MS) { formShows("Skyr") }

        save { saved }

        assertEquals(listOf(emptyList()), queuedEdits().map { it.clearedKeys })
        assertEquals(emptyList(), reported)
    }

    /** The scanner opens a new product under its temp id, which uploads while its page or this sheet is open. */
    @Test
    fun aScannedFoodThatUploadsWhileTheSheetIsOpenIsStillSaved() {
        coEvery { api.getFood("srv-1") } returns loaded
        val tempId =
            runBlocking {
                repository
                    .createFood(
                        FoodCreate(
                            name = "Skyr",
                            brand = "Emmi",
                            servingSize = 100.0,
                            servingUnit = ServingUnit.g,
                            calories = 98.0,
                            protein = 16.0,
                            carbs = 6.0,
                            fat = 0.2,
                            fiber = 0.0,
                        ),
                    ).id
            }
        var saved = false
        composeTestRule.setContent { BissbilanzTheme { FoodEditSheet(tempId, onDismiss = {}, onSaved = { saved = true }) } }
        composeTestRule.waitUntil(TIMEOUT_MS) { formShows("Emmi") }

        runBlocking {
            repository.deleteFood(tempId)
            syncQueue.recordTempIdRemap(tempId, "srv-1")
            repository.getFood("srv-1")
        }
        save { saved }

        assertEquals(listOf("srv-1"), queuedEdits().map { it.id })
        assertEquals(emptyList(), reported)
    }

    @Test
    fun aSwissHitPrefillsTheFormWithItsSourceAndOnlySavingCreatesTheFood() {
        var saved = false
        composeTestRule.setContent {
            BissbilanzTheme { FoodEditSheet(null, onDismiss = {}, onSaved = { saved = true }, swissPrefill = swissProduct()) }
        }
        composeTestRule.waitUntil(TIMEOUT_MS) { formShows("Apple, raw") }

        assertTrue(formShows("Swiss Food Composition Database, FSVO"))
        assertTrue(composeTestRule.onAllNodes(hasText("naehrwertdaten.ch", substring = true)).fetchSemanticsNodes().isNotEmpty())
        assertEquals(emptyList(), runBlocking { syncQueue.all() })

        save { saved }

        val created =
            runBlocking { syncQueue.all() }
                .map { it.operation }
                .filterIsInstance<SyncOperation.CreateFood>()
                .single()
                .let { json.decodeFromString<FoodCreate>(it.body) }
        assertEquals("Apple, raw", created.name)
        assertEquals("Swiss Food Composition Database, FSVO", created.brand)
        assertEquals(100.0, created.servingSize)
        assertEquals(52.0, created.calories)
        assertEquals(7.0, created.vitaminC)
        assertEquals(119.0, created.potassium)
        assertEquals(85.6, created.water)
        assertEquals(emptyList(), reported)
    }

    private fun formShows(text: String) =
        composeTestRule
            .onAllNodes(hasText(text))
            .fetchSemanticsNodes()
            .isNotEmpty()

    private fun refreshUnderneath() {
        runBlocking { repository.getFood("srv-1") }
        assertEquals(12.0, repository.getFoodCached("srv-1")?.magnesium)
    }

    private fun save(done: () -> Boolean) {
        composeTestRule.onNodeWithText("Save").performSemanticsAction(SemanticsActions.OnClick)
        composeTestRule.waitUntil(TIMEOUT_MS, done)
    }

    private fun queuedEdits(): List<SyncOperation.UpdateFood> =
        runBlocking { syncQueue.all() }.map { it.operation }.filterIsInstance<SyncOperation.UpdateFood>()

    private companion object {
        const val TIMEOUT_MS = 5_000L
    }
}
