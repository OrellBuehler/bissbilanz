package com.bissbilanz.android.ui.viewmodels

import com.bissbilanz.ErrorReporter
import com.bissbilanz.analytics.BudgetMacro
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.swissProduct
import com.bissbilanz.api.generated.model.Food
import com.bissbilanz.api.generated.model.OpenFoodFactsProduct
import com.bissbilanz.api.generated.model.OpenFoodFactsSearchResponse
import com.bissbilanz.model.Entry
import com.bissbilanz.model.Goals
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.GoalsRepository
import com.bissbilanz.repository.LoggedAmount
import com.bissbilanz.repository.PreferencesRepository
import com.bissbilanz.repository.RecipeRepository
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlinx.datetime.DateTimeUnit
import kotlinx.datetime.TimeZone
import kotlinx.datetime.minus
import kotlinx.datetime.todayIn
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.time.Clock

@OptIn(ExperimentalCoroutinesApi::class)
class AddFoodViewModelTest {
    private val testDispatcher = UnconfinedTestDispatcher()
    private lateinit var foodRepo: FoodRepository
    private lateinit var recipeRepo: RecipeRepository
    private lateinit var entryRepo: EntryRepository
    private lateinit var prefsRepo: PreferencesRepository
    private lateinit var errorReporter: ErrorReporter
    private lateinit var goalsRepo: GoalsRepository

    @BeforeTest
    fun setup() {
        Dispatchers.setMain(testDispatcher)
        foodRepo =
            mockk(relaxed = true) {
                every { recentFoods } returns MutableStateFlow(emptyList())
                every { favorites() } returns flowOf(emptyList())
            }
        recipeRepo =
            mockk(relaxed = true) {
                every { allRecipes() } returns flowOf(emptyList())
            }
        entryRepo = mockk(relaxed = true)
        prefsRepo =
            mockk(relaxed = true) {
                every { preferences() } returns flowOf(null)
            }
        errorReporter = mockk(relaxed = true)
        goalsRepo =
            mockk(relaxed = true) {
                every { goals() } returns flowOf(null)
            }
    }

    @AfterTest
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun viewModel() =
        AddFoodViewModel(foodRepo, recipeRepo, entryRepo, prefsRepo, errorReporter, goalsRepo, { "en" }, testDispatcher)

    private fun testFood(id: String = "food-1") =
        Food(
            id = id,
            userId = "user-1",
            name = "Test Food",
            brand = null,
            servingSize = 100.0,
            servingUnit = Food.ServingUnit.g,
            calories = 200.0,
            protein = 20.0,
            carbs = 25.0,
            fat = 8.0,
            fiber = 3.0,
            barcode = null,
            nutriScore = null,
            novaGroup = null,
            additives = null,
            ingredientsText = null,
            imageUrl = null,
        )

    @Test
    fun searchWithShortQueryReturnsEmpty() =
        runTest {
            val vm = viewModel()

            vm.updateQuery("a")
            advanceUntilIdle()

            assertEquals("a", vm.query.value)
            assertEquals(emptyList(), vm.searchResults.value)
        }

    @Test
    fun searchWithValidQueryCallsRepo() =
        runTest {
            val food = testFood()
            val results = listOf(food)
            coEvery { foodRepo.searchFoods("ap") } returns results

            val vm = viewModel()
            vm.updateQuery("ap")
            advanceUntilIdle()

            coVerify { foodRepo.searchFoods("ap") }
            assertEquals(results, vm.searchResults.value)
        }

    private fun offProduct(barcode: String = "4000000000001") =
        OpenFoodFactsProduct(
            id = barcode,
            name = "OFF Apple Juice",
            brand = "OFF brand",
            barcode = barcode,
            imageUrl = null,
            nutriScore = null,
            novaGroup = null,
            servingSize = 100.0,
            servingUnit = "g",
            calories = 45.0,
            protein = 0.1,
            carbs = 10.0,
            fat = 0.0,
            fiber = 0.2,
            additives = null,
            ingredientsText = null,
        )

    @Test
    fun sparseLocalResultsFallBackToOpenFoodFacts() =
        runTest {
            val hits = listOf(offProduct())
            coEvery { foodRepo.searchFoods("app") } returns listOf(testFood())
            coEvery { foodRepo.searchOpenFoodFacts("app") } returns OpenFoodFactsSearchResponse(hits)

            val vm = viewModel()
            vm.updateQuery("app")
            advanceUntilIdle()

            assertEquals(hits, vm.offResults.value)
            assertEquals(false, vm.isSearchingOff.value)
            assertEquals(false, vm.offUnavailable.value)
        }

    @Test
    fun anUnavailableOpenFoodFactsIsShownAsSuch() =
        runTest {
            coEvery { foodRepo.searchOpenFoodFacts("app") } returns OpenFoodFactsSearchResponse(emptyList(), unavailable = true)

            val vm = viewModel()
            vm.updateQuery("app")
            advanceUntilIdle()
            assertEquals(true, vm.offUnavailable.value)

            vm.reset()

            assertEquals(false, vm.offUnavailable.value)
        }

    @Test
    fun enoughLocalResultsSkipOpenFoodFacts() =
        runTest {
            coEvery { foodRepo.searchFoods("app") } returns (1..5).map { testFood("food-$it") }

            val vm = viewModel()
            vm.updateQuery("app")
            advanceUntilIdle()

            coVerify(exactly = 0) { foodRepo.searchOpenFoodFacts(any()) }
            assertEquals(emptyList(), vm.offResults.value)
        }

    @Test
    fun selectOffProductResolvesViaBarcode() =
        runTest {
            val created = testFood("food-off")
            coEvery { foodRepo.findOrCreateByBarcode("4000000000001") } returns created

            val vm = viewModel()
            var resolved: Food? = null
            vm.selectOffProduct(offProduct()) { resolved = it }
            advanceUntilIdle()

            assertEquals(created, resolved)
            assertEquals(false, vm.isResolvingOff.value)
        }

    @Test
    fun selectOffProductReportsUnknownBarcode() =
        runTest {
            coEvery { foodRepo.findOrCreateByBarcode(any()) } returns null

            val vm = viewModel()
            var resolved: Food? = null
            vm.selectOffProduct(offProduct()) { resolved = it }
            advanceUntilIdle()

            assertNull(resolved)
            assertEquals(UiMessage(R.string.food_search_off_add_failed), vm.snackbarMessage.value)
        }

    @Test
    fun logFoodAlwaysAsksTheSwissDatabaseAndAdoptsAPickedHit() =
        runTest {
            coEvery { foodRepo.searchFoods("ap") } returns (1..5).map { testFood("food-$it") }
            coEvery { foodRepo.searchSwissFoods("ap", any()) } returns listOf(swissProduct())
            coEvery { foodRepo.adoptSwissFood("290", "en") } returns testFood("swiss")

            val vm = viewModel()
            vm.updateQuery("ap")
            advanceUntilIdle()
            assertEquals(listOf("290"), vm.swissResults.value.map { it.id })

            var resolved: Food? = null
            vm.selectSwissProduct(vm.swissResults.value.single()) { resolved = it }
            advanceUntilIdle()

            assertEquals("swiss", resolved?.id)
            assertEquals(emptyList(), vm.swissResults.value)
            assertNull(vm.resolvingSwissId.value)
        }

    @Test
    fun aQueryTypedOnTheRecipesTabAsksTheExternalSourcesOnlyOnceAllFoodsShows() =
        runTest {
            coEvery { foodRepo.searchSwissFoods("rice", "en") } returns listOf(swissProduct())

            val vm = viewModel()
            vm.updateQuery("rice", external = false)
            advanceUntilIdle()
            coVerify(exactly = 0) { foodRepo.searchSwissFoods(any(), any()) }
            coVerify(exactly = 0) { foodRepo.searchOpenFoodFacts(any()) }

            vm.showExternalGroups()
            advanceUntilIdle()
            vm.showExternalGroups()
            advanceUntilIdle()

            assertEquals(listOf("290"), vm.swissResults.value.map { it.id })
            coVerify(exactly = 1) { foodRepo.searchSwissFoods("rice", "en") }
            coVerify(exactly = 1) { foodRepo.searchOpenFoodFacts("rice") }
        }

    @Test
    fun searchErrorHandledGracefully() =
        runTest {
            coEvery { foodRepo.searchFoods(any()) } throws RuntimeException("Network error")

            val vm = viewModel()
            vm.updateQuery("ap")
            advanceUntilIdle()

            assertEquals(emptyList(), vm.searchResults.value)
            assertEquals(UiMessage(R.string.food_search_failed), vm.snackbarMessage.value)
        }

    @Test
    fun resetClearsSearchState() =
        runTest {
            val results = listOf(testFood())
            coEvery { foodRepo.searchFoods(any()) } returns results
            coEvery { foodRepo.searchOpenFoodFacts(any()) } returns OpenFoodFactsSearchResponse(listOf(offProduct()))

            val vm = viewModel()
            vm.updateQuery("apple")
            advanceUntilIdle()
            assertEquals("apple", vm.query.value)
            assertEquals(listOf(offProduct()), vm.offResults.value)

            vm.reset()

            assertEquals("", vm.query.value)
            assertEquals(emptyList(), vm.searchResults.value)
            assertEquals(emptyList(), vm.offResults.value)
        }

    @Test
    fun logFoodCreatesEntry() =
        runTest {
            val food = testFood()
            val vm = viewModel()

            vm.logFood(food, "breakfast", 1.0, "2024-01-15") {}
            advanceUntilIdle()

            coVerify {
                entryRepo.createEntry(
                    match { it.foodId == food.id && it.mealType == "breakfast" && it.servings == 1.0 && it.date == "2024-01-15" },
                    food = food,
                    recipe = null,
                )
            }
        }

    @Test
    fun logFoodCallsOnComplete() =
        runTest {
            val food = testFood()
            var called = false

            val vm = viewModel()
            vm.logFood(food, "breakfast", 1.0, "2024-01-15") { called = true }
            advanceUntilIdle()

            assertEquals(true, called)
        }

    @Test
    fun logFoodSetsIsSaving() =
        runTest {
            val food = testFood()
            val vm = viewModel()

            vm.logFood(food, "breakfast", 1.0, "2024-01-15") {}
            advanceUntilIdle()

            assertEquals(false, vm.isSaving.value)
        }

    @Test
    fun logFoodErrorHandledGracefully() =
        runTest {
            val food = testFood()
            coEvery { entryRepo.createEntry(any(), food = any(), recipe = isNull()) } throws RuntimeException("Network error")

            val vm = viewModel()
            vm.logFood(food, "breakfast", 1.0, "2024-01-15") {}
            advanceUntilIdle()

            assertEquals(UiMessage(R.string.food_detail_log_failed), vm.snackbarMessage.value)
            assertEquals(false, vm.isSaving.value)
        }

    @Test
    fun logRecipeCreatesEntry() =
        runTest {
            val recipe = mockk<com.bissbilanz.model.Recipe>(relaxed = true)
            val recipeId = recipe.id
            val vm = viewModel()

            vm.logRecipe(recipe, "lunch", 1.0, "2024-01-15") {}
            advanceUntilIdle()

            coVerify {
                entryRepo.createEntry(
                    match { it.recipeId == recipeId && it.mealType == "lunch" },
                    food = isNull(),
                    recipe = recipe,
                )
            }
        }

    @Test
    fun searchAlsoReturnsMatchingRecipes() =
        runTest {
            val recipe = mockk<com.bissbilanz.model.Recipe>(relaxed = true)
            coEvery { foodRepo.searchFoods("ap") } returns listOf(testFood())
            coEvery { recipeRepo.searchRecipes("ap") } returns listOf(recipe)

            val vm = viewModel()
            vm.updateQuery("ap")
            advanceUntilIdle()

            assertEquals(listOf(recipe), vm.recipeResults.value)
        }

    @Test
    fun recipeSearchFailureKeepsFoodResults() =
        runTest {
            val food = testFood()
            coEvery { foodRepo.searchFoods("ap") } returns listOf(food)
            coEvery { recipeRepo.searchRecipes("ap") } throws RuntimeException("db")

            val vm = viewModel()
            vm.updateQuery("ap")
            advanceUntilIdle()

            assertEquals(listOf(food), vm.searchResults.value)
            assertEquals(emptyList(), vm.recipeResults.value)
        }

    @Test
    fun resetClearsRecipeResults() =
        runTest {
            val recipe = mockk<com.bissbilanz.model.Recipe>(relaxed = true)
            coEvery { recipeRepo.searchRecipes("ap") } returns listOf(recipe)

            val vm = viewModel()
            vm.updateQuery("ap")
            advanceUntilIdle()
            vm.reset()

            assertEquals(emptyList(), vm.recipeResults.value)
        }

    @Test
    fun logRecipePassesEatenAt() =
        runTest {
            val recipe = mockk<com.bissbilanz.model.Recipe>(relaxed = true)
            val vm = viewModel()

            vm.logRecipe(recipe, "lunch", 1.0, "2024-01-15", "2024-01-15T11:30:00Z") {}
            advanceUntilIdle()

            coVerify {
                entryRepo.createEntry(
                    match { it.eatenAt == "2024-01-15T11:30:00Z" },
                    food = isNull(),
                    recipe = recipe,
                )
            }
        }

    @Test
    fun logFoodPassesEatenAt() =
        runTest {
            val food = testFood()
            val vm = viewModel()

            vm.logFood(food, "lunch", 1.0, "2024-01-15", "2024-01-15T11:30:00Z") {}
            advanceUntilIdle()

            coVerify {
                entryRepo.createEntry(
                    match { it.eatenAt == "2024-01-15T11:30:00Z" },
                    food = food,
                    recipe = isNull(),
                )
            }
        }

    @Test
    fun logQuickEntryCreatesEntry() =
        runTest {
            val vm = viewModel()

            vm.logQuickEntry(
                mealType = "dinner",
                date = "2024-01-15",
                name = "Restaurant meal",
                calories = 600.0,
                protein = 30.0,
                carbs = 50.0,
                fat = 20.0,
                fiber = null,
                quickNutrients = mapOf("sugar" to 15.0),
                notes = null,
                onComplete = {},
            )
            advanceUntilIdle()

            coVerify {
                entryRepo.createEntry(
                    match {
                        it.mealType == "dinner" &&
                            it.date == "2024-01-15" &&
                            it.quickName == "Restaurant meal" &&
                            it.quickCalories == 600.0 &&
                            it.quickNutrients == mapOf("sugar" to 15.0)
                    },
                    food = isNull(),
                    recipe = isNull(),
                )
            }
        }

    @Test
    fun logFoodUsesExactMealTypeFromParameter() =
        runTest {
            val food = testFood()
            val vm = viewModel()

            vm.logFood(food, "breakfast", 1.0, "2024-01-15") {}
            advanceUntilIdle()

            coVerify {
                entryRepo.createEntry(
                    match { it.mealType == "breakfast" },
                    food = any(),
                    recipe = isNull(),
                )
            }
        }

    @Test
    fun fitsSuggestWhatTheDiaryHoldsForTodayOnly() =
        runTest {
            val today = Clock.System.todayIn(TimeZone.currentSystemDefault())
            val skyr = testFood("skyr").copy(name = "Skyr", calories = 98.0, protein = 16.0, carbs = 6.0, fat = 0.2, fiber = 0.0)
            val eaten =
                Entry(
                    id = "breakfast",
                    date = today.toString(),
                    mealType = "Breakfast",
                    servings = 1.0,
                    quickCalories = 1500.0,
                    quickProtein = 60.0,
                    quickCarbs = 200.0,
                    quickFat = 50.0,
                    quickFiber = 15.0,
                )
            val yesterday = today.minus(1, DateTimeUnit.DAY).toString()
            val history =
                listOf(LoggedAmount(id = "h1", foodId = "skyr", recipeId = null, servings = 1.5, date = yesterday, loggedAt = null))
            every { goalsRepo.goals() } returns
                flowOf(Goals(calorieGoal = 2000.0, proteinGoal = 150.0, carbGoal = 250.0, fatGoal = 70.0, fiberGoal = 30.0))
            every { entryRepo.entriesByDate(today.toString()) } returns flowOf(listOf(eaten))
            every { entryRepo.entriesByDate(yesterday) } returns flowOf(emptyList())
            every { entryRepo.loggedAmountsBetween(any(), any()) } returns flowOf(history)
            coEvery { entryRepo.localDayProperties(any()) } returns null
            coEvery { foodRepo.cachedFoods(listOf("skyr")) } returns listOf(skyr)
            val vm = viewModel()
            backgroundScope.launch { vm.fits.collect {} }

            vm.showMeal("Lunch")
            vm.showDay(today.toString())
            advanceUntilIdle()

            val fit = vm.fits.value.single()
            assertEquals(skyr, fit.food)
            assertEquals(1.5, fit.suggestion.servings)
            assertEquals(BudgetMacro.PROTEIN, fit.suggestion.helps)
            verify { entryRepo.loggedAmountsBetween(today.minus(89, DateTimeUnit.DAY).toString(), today.toString()) }

            vm.showDay(yesterday)
            advanceUntilIdle()

            assertEquals(emptyList(), vm.fits.value)
        }

    @Test
    fun aFailedHistoryReadIsReportedAndLeavesNoSuggestions() =
        runTest {
            val today = Clock.System.todayIn(TimeZone.currentSystemDefault()).toString()
            val failure = IllegalStateException("database closed")
            every { goalsRepo.goals() } returns
                flowOf(Goals(calorieGoal = 2000.0, proteinGoal = 150.0, carbGoal = 250.0, fatGoal = 70.0, fiberGoal = 30.0))
            every { entryRepo.entriesByDate(today) } returns flowOf(emptyList())
            every { entryRepo.loggedAmountsBetween(any(), any()) } returns flow { throw failure }
            coEvery { entryRepo.localDayProperties(any()) } returns null
            val vm = viewModel()
            backgroundScope.launch { vm.fits.collect {} }

            vm.showMeal("Lunch")
            vm.showDay(today)
            advanceUntilIdle()

            // Coroutines may hand the exception on as a copy with the stack recovered, so match it by message.
            verify { errorReporter.captureException(match { it.message == failure.message }) }
            assertEquals(emptyList(), vm.fits.value)
        }

    @Test
    fun clearSnackbarResetsMessage() =
        runTest {
            coEvery { foodRepo.searchFoods(any()) } throws RuntimeException("error")

            val vm = viewModel()
            vm.updateQuery("ap")
            advanceUntilIdle()
            assertEquals(UiMessage(R.string.food_search_failed), vm.snackbarMessage.value)

            vm.clearSnackbar()

            assertNull(vm.snackbarMessage.value)
        }
}
