package com.bissbilanz.android.ui.viewmodels

import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.mealplan.FillMealTypes
import com.bissbilanz.android.mealplan.FillRulesStore
import com.bissbilanz.android.mealplan.MealTypes
import com.bissbilanz.android.mealplan.StoredFillRules
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.generated.model.Food
import com.bissbilanz.api.generated.model.PlannedMeal
import com.bissbilanz.mealplan.PlanMealDraft
import com.bissbilanz.mealplan.weekStart
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.model.Entry
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.GoalsRepository
import com.bissbilanz.repository.MealPlanRepository
import com.bissbilanz.repository.PreferencesRepository
import com.bissbilanz.repository.RecipeRepository
import com.bissbilanz.repository.ShoppingRepository
import com.bissbilanz.repository.ShoppingSources
import io.mockk.coEvery
import io.mockk.every
import io.mockk.mockk
import io.mockk.slot
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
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
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

@OptIn(ExperimentalCoroutinesApi::class)
class FillViewModelTest {
    private val mealPlanRepo = mockk<MealPlanRepository>(relaxed = true)
    private val shoppingRepo = mockk<ShoppingRepository>(relaxed = true)
    private val foodRepo = mockk<FoodRepository>(relaxed = true)
    private val recipeRepo = mockk<RecipeRepository>(relaxed = true)
    private val entryRepo = mockk<EntryRepository>(relaxed = true)
    private val goalsRepo = mockk<GoalsRepository>(relaxed = true)
    private val api = mockk<BissbilanzApi>(relaxed = true)
    private val appMode = mockk<AppModeManager>(relaxed = true)
    private val preferencesRepo = mockk<PreferencesRepository>(relaxed = true)
    private val meals = MutableStateFlow<List<PlannedMeal>>(emptyList())
    private val errorReporter = mockk<ErrorReporter>(relaxed = true)
    private val stored = MutableStateFlow(StoredFillRules())
    private val rules =
        mockk<FillRulesStore>(relaxed = true) {
            every { rules } returns stored
            every { save(any()) } answers { stored.value = firstArg() }
        }

    // A week ahead, so every day of it still has its slots open.
    private val week = shiftDay(todayString(), 14)

    @Before
    fun setUp() {
        Dispatchers.setMain(UnconfinedTestDispatcher())
        every { mealPlanRepo.meals(any(), any()) } returns meals
        every { preferencesRepo.preferences() } returns flowOf(null)
        every { recipeRepo.allRecipes() } returns flowOf(emptyList())
        every { goalsRepo.goals() } returns flowOf(null)
        every { appMode.isLocal } returns true
        coEvery { shoppingRepo.sources(any(), any()) } returns ShoppingSources(emptyList(), emptyList(), emptyList())
        val names = listOf("Rice", "Pasta", "Soup")
        coEvery { foodRepo.allCachedFoods() } returns names.map(::food)
        coEvery { entryRepo.historyBetween(any(), any()) } returns
            names.flatMap { name ->
                listOf("Lunch", "Dinner").map { type ->
                    Entry(
                        id = "$name-$type",
                        foodId = name,
                        date = shiftDay(todayString(), -names.indexOf(name) - 1),
                        mealType = type,
                        servings = 1.0,
                        calories = 600.0,
                    )
                }
            }
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun food(name: String) =
        mockk<Food>(relaxed = true) {
            every { id } returns name
            every { this@mockk.name } returns name
            every { calories } returns 600.0
            every { protein } returns 20.0
            every { rating } returns null
        }

    private fun mealTypes() = FillMealTypes(api, appMode, preferencesRepo, errorReporter)

    private fun planned(
        date: String,
        mealType: String = "Dinner",
        cooked: Double? = null,
    ) = mockk<PlannedMeal>(relaxed = true) {
        every { id } returns "$date-$mealType"
        every { this@mockk.date } returns date
        every { this@mockk.mealType } returns mealType
        every { foodId } returns "Rice"
        every { recipeId } returns null
        every { servings } returns 1.0
        every { people } returns 1
        every { cookedServings } returns cooked
        every { leftoverOfId } returns null
        every { calories } returns 600.0
        every { name } returns "Rice"
        every { logged } returns false
    }

    private fun viewModel() =
        FillViewModel(
            mealPlanRepo,
            shoppingRepo,
            foodRepo,
            recipeRepo,
            entryRepo,
            goalsRepo,
            rules,
            mealTypes(),
            errorReporter,
            UnconfinedTestDispatcher(),
        ).also { it.show(week) }

    @Test
    fun swapShuffleAndRulesChangeThePicks() {
        val viewModel = viewModel()
        val row =
            viewModel.state.value.rows
                .first { it.pick != null }

        viewModel.swap(row)
        assertNotEquals(
            row.pick?.foodId,
            viewModel.state.value.rows
                .first()
                .pick
                ?.foodId,
        )
        viewModel.shuffle()
        assertTrue(viewModel.state.value.canAccept)

        viewModel.setRules(StoredFillRules(mealTypes = setOf("Lunch"), maxPerWeek = 1))
        assertEquals(7, viewModel.state.value.rows.size)
        assertEquals(3, viewModel.state.value.picks.size)
        assertEquals(setOf("Lunch"), stored.value.mealTypes)
    }

    @Test
    fun acceptingSavesThePicksOnce() {
        val drafts = slot<List<PlanMealDraft>>()
        coEvery { mealPlanRepo.addDrafts(capture(drafts)) } returns Unit
        val viewModel = viewModel()
        var done = 0

        viewModel.accept { done++ }
        viewModel.accept { done++ }

        assertEquals(1, done)
        assertEquals(
            viewModel.state.value.picks
                .map { it.id },
            drafts.captured.map { it.id },
        )
    }

    @Test
    fun aFailedSaveSaysSo() {
        coEvery { mealPlanRepo.addDrafts(any()) } throws IllegalStateException("disk")
        val viewModel = viewModel()

        viewModel.accept {}

        assertEquals(R.string.meal_plan_save_failed, viewModel.message.value?.res)
        viewModel.clearMessage()
        assertNull(viewModel.message.value)
    }

    @Test
    fun aDiaryThatCannotBeReadSaysSoAndOfflineStillSuggests() {
        coEvery { mealPlanRepo.refresh(any(), any()) } throws IllegalStateException("offline")
        every { appMode.isLocal } returns false
        coEvery { api.getMealTypes() } throws IllegalStateException("offline")
        assertTrue(viewModel().state.value.canAccept)

        coEvery { entryRepo.historyBetween(any(), any()) } throws IllegalStateException("disk")
        assertTrue(viewModel().state.value.failed)
    }

    @Test
    fun theBalanceKnowsWhetherThereIsSomethingToFill() =
        runTest {
            val viewModel =
                BalanceViewModel(
                    mealPlanRepo,
                    shoppingRepo,
                    goalsRepo,
                    rules,
                    mealTypes(),
                    errorReporter,
                    UnconfinedTestDispatcher(),
                )
            viewModel.show(week)

            val state = viewModel.state.first { it != null }!!

            assertTrue(state.hasGaps)
            assertTrue(state.balance.groups.isEmpty())
        }

    @Test
    fun aSlotTakenSinceIsNoLongerFilled() {
        val viewModel = viewModel()
        val first =
            viewModel.state.value.rows
                .first()
                .slot

        meals.value = listOf(planned(first.date, first.mealType))

        assertTrue(
            viewModel.state.value.rows
                .none { it.slot == first },
        )
        viewModel.show(week)
        assertEquals(13, viewModel.state.value.rows.size)
    }

    @Test
    fun leftoversAloneAreStillASuggestion() {
        coEvery { entryRepo.historyBetween(any(), any()) } returns emptyList()
        meals.value = listOf(planned(week.let(::weekStart), cooked = 4.0))

        val state = viewModel().state.value

        assertTrue(state.picks.isNotEmpty())
        assertFalse(state.nothingToSuggest)
    }

    @Test
    fun shuffleBringsBackWhatWasAllSwappedAway() {
        val viewModel = viewModel()
        viewModel.setRules(StoredFillRules(mealTypes = setOf("Lunch")))
        while (viewModel.state.value.picks
                .isNotEmpty()
        ) {
            viewModel.swap(
                viewModel.state.value.rows
                    .first { it.pick != null },
            )
        }

        assertTrue(viewModel.state.value.canShuffle)
        viewModel.shuffle()

        assertTrue(viewModel.state.value.canAccept)
    }

    @Test
    fun mealTypesThatAreGoneAreNotFilled() {
        every { appMode.isLocal } returns false
        coEvery { api.getMealTypes() } returns mockk(relaxed = true)
        stored.value = StoredFillRules(mealTypes = setOf("Brunch"))

        assertEquals(listOf("Lunch", "Dinner"), viewModel().state.value.chosen)

        coEvery { api.getMealTypes() } throws IllegalStateException("offline")
        assertEquals(listOf("Brunch"), viewModel().state.value.chosen)
    }

    @Test
    fun theUsersOrderCounts() {
        val types = MealTypes(listOf("Brunch"), listOf("Dinner", "Brunch"))

        assertEquals(listOf("Dinner", "Brunch", "Lunch"), types.chosen(setOf("Lunch", "Brunch", "Dinner")))
        assertEquals(listOf("Dinner", "Lunch"), types.chosen(emptySet()))
    }
}
