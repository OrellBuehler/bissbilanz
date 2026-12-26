package com.bissbilanz.android.ui.viewmodels

import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.ratings.RatingPromptAsked
import com.bissbilanz.android.ratings.RatingPromptStore
import com.bissbilanz.api.generated.model.Food
import com.bissbilanz.model.Entry
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.RecipeRepository
import com.bissbilanz.util.RatingEdit
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlinx.datetime.LocalDate
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

@OptIn(ExperimentalCoroutinesApi::class)
class RatingPromptViewModelTest {
    private val today = LocalDate(2026, 12, 26)
    private val rated = MutableStateFlow(listOf(food("rated", "Oat bar")))
    private val asked = MutableStateFlow(RatingPromptAsked())
    private lateinit var entryRepo: EntryRepository
    private lateinit var foodRepo: FoodRepository
    private lateinit var store: RatingPromptStore

    @BeforeTest
    fun setup() {
        Dispatchers.setMain(UnconfinedTestDispatcher())
        entryRepo = mockk(relaxed = true) { every { entriesByDate("2026-12-25") } returns flowOf(yesterday()) }
        foodRepo =
            mockk(relaxed = true) {
                every { ratedFoods() } returns rated
                every { getFoodCached("curry") } returns food("curry", "Every Curry", brand = "Every")
            }
        store =
            mockk {
                every { this@mockk.asked } returns this@RatingPromptViewModelTest.asked
                every { settle(any(), any()) } answers
                    { this@RatingPromptViewModelTest.asked.value = RatingPromptAsked(secondArg(), setOf(firstArg())) }
            }
    }

    @AfterTest
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun yesterday() =
        listOf(
            Entry(id = "e1", foodId = "curry", mealType = "Lunch", servings = 1.0, foodName = "Every Curry", calories = 520.0),
            Entry(id = "e2", foodId = "pills", supplementId = "s1", mealType = "Lunch", servings = 1.0, calories = 900.0),
            Entry(id = "e3", mealType = "Dinner", servings = 1.0, quickName = "Pizza", quickCalories = 1100.0),
        )

    private fun viewModel() =
        RatingPromptViewModel(
            entryRepo,
            foodRepo,
            mockk<RecipeRepository>(relaxed = true) { every { allRecipes() } returns flowOf(emptyList()) },
            store,
            mockk<ErrorReporter>(relaxed = true),
        )

    @Test
    fun asksAboutYesterdaysBiggestFoodAndNeverAboutASupplementOrAQuickEntry() =
        runTest(UnconfinedTestDispatcher()) {
            val vm = viewModel()
            backgroundScope.launch { vm.question.collect {} }
            vm.show(today)

            assertEquals(RatingQuestion("curry", isRecipe = false, "Every Curry", "Every", "Lunch"), vm.question.value)
            assertEquals("food/curry", vm.question.value?.route)
            coVerify(exactly = 1) { entryRepo.refreshWithoutViewing("2026-12-25") }
        }

    @Test
    fun aStarSavesTheRatingAndEndsTheQuestionsForToday() =
        runTest(UnconfinedTestDispatcher()) {
            val vm = viewModel()
            backgroundScope.launch { vm.question.collect {} }
            vm.show(today)
            val question = checkNotNull(vm.question.value)

            vm.rate(question, 4)

            coVerify { foodRepo.rateFood("curry", RatingEdit.Stars(4)) }
            verify { store.settle("curry", "2026-12-26") }
            assertNull(vm.question.value)
            assertEquals(RatingAnswer(question, 4), vm.answer.value)
        }

    @Test
    fun aRatingThatCannotBeSavedSaysSo() =
        runTest(UnconfinedTestDispatcher()) {
            coEvery { foodRepo.rateFood(any(), any()) } throws IllegalStateException("disk full")
            val vm = viewModel()
            backgroundScope.launch { vm.question.collect {} }
            vm.show(today)
            val question = checkNotNull(vm.question.value)

            vm.rate(question, 4)

            assertEquals(RatingAnswer(question, null), vm.answer.value)
        }

    @Test
    fun someoneWhoNeverRatedAnythingIsNotAsked() =
        runTest(UnconfinedTestDispatcher()) {
            rated.value = emptyList()
            val vm = viewModel()
            backgroundScope.launch { vm.question.collect {} }
            vm.show(today)

            assertNull(vm.question.value)
        }

    private fun food(
        id: String,
        name: String,
        brand: String? = null,
    ) = Food(
        id = id,
        userId = "user-1",
        name = name,
        brand = brand,
        servingSize = 1.0,
        servingUnit = Food.ServingUnit.g,
        calories = 520.0,
        protein = 24.0,
        carbs = 60.0,
        fat = 18.0,
        fiber = 9.0,
        barcode = null,
        nutriScore = null,
        novaGroup = null,
        additives = null,
        ingredientsText = null,
        imageUrl = null,
        rating = if (id == "rated") 4 else null,
    )
}
