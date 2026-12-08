package com.bissbilanz.android.ui.components

import android.app.Application
import android.os.Looper
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.ui.swissProduct
import com.bissbilanz.android.ui.viewmodels.FoodSearchViewModel
import com.bissbilanz.api.generated.model.Food
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.FoodsPage
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.flowOf
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.koin.core.context.startKoin
import org.koin.core.context.stopKoin
import org.koin.core.module.dsl.viewModel
import org.koin.dsl.module
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.time.Duration
import kotlin.test.assertEquals
import kotlin.test.assertNull

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = FoodPickerSheetTest.TestApp::class)
class FoodPickerSheetTest {
    class TestApp : Application()

    @get:Rule
    val composeTestRule = createComposeRule()

    private lateinit var foodRepo: FoodRepository

    private fun food(
        id: String,
        name: String,
    ) = Food(
        id = id,
        userId = "user-1",
        name = name,
        brand = null,
        servingSize = 100.0,
        servingUnit = Food.ServingUnit.g,
        calories = 100.0,
        protein = 1.0,
        carbs = 1.0,
        fat = 1.0,
        fiber = 1.0,
        barcode = null,
        nutriScore = null,
        novaGroup = null,
        additives = null,
        ingredientsText = null,
        imageUrl = null,
    )

    @Before
    fun setup() {
        foodRepo =
            mockk(relaxed = true) {
                every { recentFoods } returns MutableStateFlow(emptyList())
                every { favorites() } returns flowOf(emptyList())
            }
        coEvery { foodRepo.fetchFoodsPage(any(), any(), any()) } returns
            FoodsPage(foods = listOf(food("a", "Erbsen gefroren"), food("b", "Erdbeeren gefroren")), total = 2)
        val entryRepo: EntryRepository = mockk(relaxed = true)
        val errorReporter: ErrorReporter = mockk(relaxed = true)
        startKoin {
            modules(
                module {
                    viewModel { FoodSearchViewModel(foodRepo, entryRepo, errorReporter) { "en" } }
                },
            )
        }
    }

    @After
    fun tearDown() {
        stopKoin()
    }

    @Test
    fun excludedFoodIsNotOffered() {
        composeTestRule.setContent {
            FoodPickerSheet(title = "Pick food", excludeIds = setOf("a"), onDismiss = {}, onFoodSelected = {})
        }
        composeTestRule.waitForIdle()

        composeTestRule.onNodeWithText("Pick food").assertIsDisplayed()
        composeTestRule.onNodeWithText("Erdbeeren gefroren").assertIsDisplayed()
        composeTestRule.onNodeWithText("Erbsen gefroren").assertDoesNotExist()
    }

    @Test
    fun tappingAFoodReturnsIt() {
        var picked: Food? = null
        composeTestRule.setContent {
            FoodPickerSheet(title = "Pick food", onDismiss = {}, onFoodSelected = { picked = it })
        }
        composeTestRule.waitForIdle()

        composeTestRule.onNodeWithText("Erbsen gefroren").performClick()

        assertEquals("a", picked?.id)
    }

    @Test
    fun nothingIsReturnedUntilAFoodIsTapped() {
        var picked: Food? = null
        composeTestRule.setContent {
            FoodPickerSheet(title = "Pick food", onDismiss = {}, onFoodSelected = { picked = it })
        }
        composeTestRule.waitForIdle()

        assertNull(picked)
    }

    /** The search waits out its debounce on the main looper, whose clock Robolectric only moves when asked. */
    private fun searchSettles() {
        composeTestRule.waitForIdle()
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(500))
        composeTestRule.waitForIdle()
    }

    @Test
    fun aSwissHitIsShownWithItsSourceAndAdoptedWhenPicked() {
        coEvery { foodRepo.searchSwissFoods("apple", any()) } returns listOf(swissProduct())
        coEvery { foodRepo.adoptSwissFood("290", "en") } returns food("swiss", "Apple, raw")
        var picked: Food? = null
        composeTestRule.setContent {
            FoodPickerSheet(title = "Pick food", initialQuery = "apple", onDismiss = {}, onFoodSelected = { picked = it })
        }
        searchSettles()

        composeTestRule.onNodeWithText("naehrwertdaten.ch", substring = true).assertExists()
        composeTestRule.onNodeWithText("Apple, raw").performClick()
        searchSettles()

        assertEquals("swiss", picked?.id)
    }

    @Test
    fun whileAHitIsAdoptedItShowsSoAndNoHitCanBePicked() {
        coEvery { foodRepo.searchSwissFoods("apple", any()) } returns
            listOf(swissProduct(), swissProduct(id = "291", name = "Apple, dried"))
        val gate = CompletableDeferred<Food?>()
        coEvery { foodRepo.adoptSwissFood("290", "en") } coAnswers { gate.await() }
        var picked: Food? = null
        composeTestRule.setContent {
            FoodPickerSheet(title = "Pick food", initialQuery = "apple", onDismiss = {}, onFoodSelected = { picked = it })
        }
        searchSettles()

        composeTestRule.onNodeWithText("Apple, raw").performClick()
        searchSettles()

        composeTestRule.onNodeWithContentDescription("Adding Apple, raw…").assertExists()
        composeTestRule.onNodeWithText("Apple, raw").assertIsNotEnabled()
        composeTestRule.onNodeWithText("Apple, dried").assertIsNotEnabled()

        gate.complete(food("swiss", "Apple, raw"))
        searchSettles()

        assertEquals("swiss", picked?.id)
        composeTestRule.onNodeWithContentDescription("Adding Apple, raw…").assertDoesNotExist()
        composeTestRule.onNodeWithText("Apple, dried").assertIsEnabled()
    }

    @Test
    fun aPickerThatOnlyTakesOwnFoodsNeverAsksTheSwissDatabase() {
        coEvery { foodRepo.searchSwissFoods(any(), any()) } returns listOf(swissProduct())
        composeTestRule.setContent {
            FoodPickerSheet(title = "Pick food", initialQuery = "apple", allowOpenFoodFacts = false, onDismiss = {}, onFoodSelected = {})
        }
        searchSettles()

        composeTestRule.onNodeWithText("Apple, raw").assertDoesNotExist()
        coVerify { foodRepo.searchFoods("apple") }
        coVerify(exactly = 0) { foodRepo.searchSwissFoods(any(), any()) }
    }

    @Test
    fun allRecentAndFavoritesTabsAreOffered() {
        composeTestRule.setContent {
            FoodPickerSheet(title = "Pick food", onDismiss = {}, onFoodSelected = {})
        }
        composeTestRule.waitForIdle()

        composeTestRule.onNodeWithText("All").assertIsDisplayed()
        composeTestRule.onNodeWithText("Recent").assertIsDisplayed()
        composeTestRule.onNodeWithText("Favorites").assertIsDisplayed()
    }
}
