package com.bissbilanz.android.ui.viewmodels

import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.api.generated.model.PlannedMeal
import com.bissbilanz.api.generated.model.PlannedMealUpdate
import com.bissbilanz.api.generated.model.PlannedMealUpsert
import com.bissbilanz.mealplan.PlanItem
import com.bissbilanz.mealplan.ShoppingUse
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.GoalsRepository
import com.bissbilanz.repository.MealPlanRepository
import com.bissbilanz.repository.PlannedMealField
import com.bissbilanz.repository.RecipeRepository
import com.bissbilanz.repository.ShoppingRepository
import com.bissbilanz.repository.ShoppingSources
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import io.mockk.slot
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

@OptIn(ExperimentalCoroutinesApi::class)
class MealPlanViewModelsTest {
    private val mealPlanRepo = mockk<MealPlanRepository>(relaxed = true)
    private val shoppingRepo = mockk<ShoppingRepository>(relaxed = true)
    private val entryRepo = mockk<EntryRepository>(relaxed = true)
    private val foodRepo = mockk<FoodRepository>(relaxed = true)
    private val recipeRepo = mockk<RecipeRepository>(relaxed = true)
    private val goalsRepo = mockk<GoalsRepository>(relaxed = true)
    private val errorReporter = mockk<ErrorReporter>(relaxed = true)

    @Before
    fun setUp() {
        Dispatchers.setMain(UnconfinedTestDispatcher())
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun planning() = PlanningViewModel(mealPlanRepo, entryRepo, foodRepo, recipeRepo, errorReporter)

    private fun meal(
        id: String,
        date: String,
        mealType: String = "Dinner",
        quickCalories: Double? = 500.0,
        leftoverOfId: String? = null,
        servings: Double = 1.0,
        cooked: Double? = null,
    ) = PlannedMeal(
        id = id,
        date = date,
        mealType = mealType,
        foodId = null,
        recipeId = null,
        servings = servings,
        people = 1,
        cookedServings = cooked,
        leftoverOfId = leftoverOfId,
        quickName = "Soup",
        quickCalories = quickCalories,
        quickProtein = null,
        quickCarbs = null,
        quickFat = null,
        quickFiber = null,
        name = "Soup",
        brand = null,
        calories = quickCalories,
        protein = null,
        carbs = null,
        fat = null,
        fiber = null,
        servingSize = null,
        servingUnit = null,
        recipeServings = null,
        imageUrl = null,
        rating = null,
        logged = false,
        createdAt = "2026-11-30T00:00:00Z",
        updatedAt = "2026-11-30T00:00:00Z",
    )

    @Test
    fun theWeekOffersEmptySlotsFromTodayOnAndNamesWhereLeftoversComeFrom() {
        val meals =
            listOf(
                meal("cook", "2026-12-01", servings = 2.0, cooked = 6.0),
                meal("rest", "2026-12-02", "Lunch", leftoverOfId = "cook"),
                meal("old", "2026-11-25"),
            )

        val state = weekState(meals, "2026-11-30", "2026-12-01", 0.0)

        assertNull(state.goal)
        assertTrue(state.lastWeekHasMeals)
        assertTrue(state.hasOpenMeals)
        assertFalse(state.isEmpty)
        assertTrue(state.days[0].rows.isEmpty())
        assertEquals(listOf("Breakfast", "Lunch", "Dinner"), state.days[1].rows.map { it.mealType })
        assertEquals(3.0, (state.days[1].rows.last() as WeekRow.Meal).leftOver)
        assertEquals("2026-12-01", (state.days[2].rows[1] as WeekRow.Meal).leftoverFrom)
    }

    @Test
    fun theListPeriodCoversOnlyWhatIsStillOpen() {
        val items =
            listOf(
                PlanItem("1", "b", "b", category = "other", fromPlan = true, uses = listOf(ShoppingUse("2026-12-03", "Dinner"))),
                PlanItem(
                    "2",
                    "a",
                    "a",
                    category = "other",
                    fromPlan = true,
                    checked = true,
                    uses = listOf(ShoppingUse("2026-12-09", "Dinner")),
                ),
            )

        val state = shoppingState(items)

        assertEquals("2026-12-03" to "2026-12-03", state.period)
        assertEquals(1, state.open)
        assertEquals(1, state.done)
        assertNull(shoppingState(emptyList()).period)
    }

    @Test
    fun theDefaultPeriodRunsToSundayAndSkipsAheadOnAWeekend() {
        assertEquals("2026-12-02" to "2026-12-06", defaultPeriod("2026-12-02", null))
        assertEquals("2026-12-05" to "2026-12-13", defaultPeriod("2026-12-05", null))
        assertEquals("2026-12-07" to "2026-12-13", defaultPeriod("2026-12-02", "2026-12-07"))
        assertEquals("2026-12-02" to "2026-12-06", defaultPeriod("2026-12-02", "2026-11-30"))
    }

    @Test
    fun aNoteWithoutCaloriesAsksForThemInsteadOfLogging() {
        var asked: PlannedMeal? = null

        planning().log(meal("note", todayString(), quickCalories = null), { asked = it }) {}

        assertEquals("note", asked?.id)
        coVerify(exactly = 0) { entryRepo.createEntry(any(), any(), any()) }
    }

    @Test
    fun aFailedChangeIsReportedAndSaid() =
        runTest {
            coEvery { mealPlanRepo.delete(any()) } throws IllegalStateException("disk")
            var done = false
            val viewModel = planning()

            viewModel.remove(meal("x", "2026-12-01")) { done = true }

            assertFalse(done)
            assertEquals(R.string.meal_plan_save_failed, viewModel.message.value?.res)
            viewModel.clearMessage()
            assertNull(viewModel.message.value)
        }

    @Test
    fun pastDaysHaveNoOpenMeals() =
        runTest {
            assertEquals(emptyList(), planning().openMeals("2020-01-01").first())
        }

    @Test
    fun theListIsOfferedFromThisDeviceWhenTheServerIsAway() {
        coEvery { mealPlanRepo.refresh(any(), any()) } throws IllegalStateException("offline")
        coEvery { mealPlanRepo.mealsOnce(any(), any()) } returns emptyList()
        coEvery { shoppingRepo.sources(any(), any()) } returns ShoppingSources(emptyList(), emptyList(), emptyList())
        coEvery { shoppingRepo.itemsOnce() } returns emptyList()
        coEvery { shoppingRepo.prefsOnce() } returns emptyList()
        val viewModel = CreateListViewModel(mealPlanRepo, shoppingRepo, errorReporter)

        viewModel.open("a", null)

        assertFalse(viewModel.state.value.loading)
        assertFalse(viewModel.state.value.failed)
        assertTrue(viewModel.state.value.nothingPlanned)
        assertFalse(viewModel.state.value.canCreate)
    }

    @Test
    fun aListThatCannotBeReadSaysSo() {
        coEvery { mealPlanRepo.mealsOnce(any(), any()) } throws IllegalStateException("disk")
        val viewModel = CreateListViewModel(mealPlanRepo, shoppingRepo, errorReporter)

        viewModel.open("a", null)

        assertTrue(viewModel.state.value.failed)
    }

    @Test
    fun swappingAQuickMealForAnotherForgetsItsOldNumbers() {
        val cleared = slot<Set<PlannedMealField>>()
        coEvery { mealPlanRepo.update("x", any(), capture(cleared)) } returns null

        planning().swap("x", PlannedMealUpsert(date = "2026-12-01", mealType = "Lunch", quickName = "Salad"))

        assertTrue(PlannedMealField.QUICK_CALORIES in cleared.captured)
        assertTrue(PlannedMealField.QUICK_FIBER in cleared.captured)
    }

    @Test
    fun doneSendsOnlyWhatWasChanged() {
        val update = slot<PlannedMealUpdate>()
        coEvery { mealPlanRepo.update("x", capture(update), any()) } returns null
        val before = PlannedMealEdit("2026-12-01", "Dinner", 1.0, 1, null)

        planning().save("x", before, before)
        coVerify(exactly = 0) { mealPlanRepo.update(any(), any(), any()) }
        planning().save("x", before, before.copy(people = 3))

        assertEquals(PlannedMealUpdate(people = 3), update.captured)
    }

    @Test
    fun aRestoredMealGetsItsLeftoversBack() {
        coEvery { mealPlanRepo.add(any()) } returns meal("new", "2026-12-01")

        planning().restore(meal("old", "2026-12-01"), listOf("rest"))

        coVerify { mealPlanRepo.update("rest", PlannedMealUpdate(leftoverOfId = "new"), any()) }
    }

    @Test
    fun aFailedCopySaysSo() {
        coEvery { mealPlanRepo.copyWeek(any(), any()) } throws IllegalStateException("disk")
        every { goalsRepo.goals() } returns flowOf(null)
        val viewModel =
            MealPlanViewModel(mealPlanRepo, goalsRepo, shoppingRepo, mockk(relaxed = true), mockk(relaxed = true), errorReporter)

        viewModel.copyToNextWeek()

        assertEquals(R.string.meal_plan_save_failed, viewModel.message.value?.res)
    }
}
