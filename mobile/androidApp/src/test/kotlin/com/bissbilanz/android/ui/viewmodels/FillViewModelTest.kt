package com.bissbilanz.android.ui.viewmodels

import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.mealplan.FillRulesStore
import com.bissbilanz.android.mealplan.StoredFillRules
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.generated.model.Food
import com.bissbilanz.mealplan.PlanMealDraft
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.model.Entry
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.GoalsRepository
import com.bissbilanz.repository.MealPlanRepository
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
        coEvery { mealPlanRepo.mealsOnce(any(), any()) } returns emptyList()
        every { mealPlanRepo.meals(any(), any()) } returns flowOf(emptyList())
        every { recipeRepo.allRecipes() } returns flowOf(emptyList())
        every { goalsRepo.goals() } returns flowOf(null)
        every { appMode.isLocal } returns true
        coEvery { shoppingRepo.sources(any(), any()) } returns ShoppingSources(emptyList(), emptyList(), emptyList())
        val names = listOf("Rice", "Pasta", "Soup")
        coEvery { foodRepo.allCachedFoods() } returns names.map(::food)
        coEvery { entryRepo.entriesBetween(any(), any()) } returns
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

    private fun viewModel() =
        FillViewModel(
            mealPlanRepo,
            shoppingRepo,
            foodRepo,
            recipeRepo,
            entryRepo,
            goalsRepo,
            rules,
            api,
            appMode,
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

        coEvery { entryRepo.entriesBetween(any(), any()) } throws IllegalStateException("disk")
        assertTrue(viewModel().state.value.failed)
    }

    @Test
    fun theBalanceKnowsWhetherThereIsSomethingToFill() =
        runTest {
            val viewModel = BalanceViewModel(mealPlanRepo, shoppingRepo, goalsRepo, rules, errorReporter, UnconfinedTestDispatcher())
            viewModel.show(week)

            val state = viewModel.state.first { it != null }!!

            assertTrue(state.hasGaps)
            assertTrue(state.balance.groups.isEmpty())
        }
}
