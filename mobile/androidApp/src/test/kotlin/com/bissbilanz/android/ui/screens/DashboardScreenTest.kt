package com.bissbilanz.android.ui.screens

import android.app.Application
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.navigation.testing.TestNavHostController
import androidx.test.core.app.ApplicationProvider
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.chat.ChatDataRefresher
import com.bissbilanz.android.chat.ViewedDiaryDay
import com.bissbilanz.android.fasting.FastingManager
import com.bissbilanz.android.ratings.RatingPromptStore
import com.bissbilanz.android.sync.RefreshManager
import com.bissbilanz.android.tips.TipStore
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.android.ui.viewmodels.DashboardViewModel
import com.bissbilanz.android.ui.viewmodels.PlanningViewModel
import com.bissbilanz.android.ui.viewmodels.RatingPromptViewModel
import com.bissbilanz.api.generated.model.Food
import com.bissbilanz.api.generated.model.Preferences
import com.bissbilanz.mode.AppMode
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.model.Entry
import com.bissbilanz.model.Goals
import com.bissbilanz.recap.RecapRepository
import com.bissbilanz.recap.RecapYear
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.GoalsRepository
import com.bissbilanz.repository.MealPlanRepository
import com.bissbilanz.repository.PreferencesRepository
import com.bissbilanz.repository.RecipeRepository
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.koin.core.context.startKoin
import org.koin.core.context.stopKoin
import org.koin.core.module.dsl.viewModelOf
import org.koin.dsl.module
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = DashboardScreenTest.TestApp::class)
class DashboardScreenTest {
    class TestApp : Application()

    @get:Rule
    val composeTestRule = createComposeRule()

    private val testDispatcher = UnconfinedTestDispatcher()
    private val aiUnlocked = MutableStateFlow(false)
    private lateinit var entriesFlow: MutableStateFlow<List<Entry>>
    private lateinit var goalsFlow: MutableStateFlow<Goals?>
    private lateinit var prefsFlow: MutableStateFlow<Preferences?>
    private lateinit var entryRepo: EntryRepository
    private lateinit var goalsRepo: GoalsRepository
    private lateinit var prefsRepo: PreferencesRepository
    private lateinit var refreshManager: RefreshManager
    private lateinit var fastingManager: FastingManager
    private lateinit var appModeManager: AppModeManager
    private lateinit var recapRepo: RecapRepository
    private lateinit var errorReporter: ErrorReporter

    @Before
    fun setup() {
        Dispatchers.setMain(testDispatcher)
        entriesFlow = MutableStateFlow(emptyList())
        goalsFlow = MutableStateFlow(null)
        prefsFlow = MutableStateFlow(null)
        entryRepo =
            mockk(relaxed = true) {
                every { entriesByDate(any()) } returns entriesFlow
            }
        goalsRepo =
            mockk(relaxed = true) {
                every { goals() } returns goalsFlow
            }
        prefsRepo =
            mockk(relaxed = true) {
                every { preferences() } returns prefsFlow
                every { aiUnlocked } returns this@DashboardScreenTest.aiUnlocked
                every { settleAiUnlock() } answers { this@DashboardScreenTest.aiUnlocked.value = false }
            }
        refreshManager = mockk(relaxed = true)
        fastingManager =
            mockk(relaxed = true) {
                every { session } returns MutableStateFlow(null)
            }
        appModeManager =
            mockk(relaxed = true) {
                every { mode } returns MutableStateFlow(AppMode.SYNCED)
            }
        errorReporter = mockk(relaxed = true)

        recapRepo = mockk(relaxed = true) { every { announcedYear } returns null }

        startKoin {
            modules(
                module {
                    single<EntryRepository> { entryRepo }
                    // The meal card resolves each row's thumbnail from the cached
                    // food/recipe; nothing in these tests carries an image.
                    single<FoodRepository> {
                        mockk(relaxed = true) {
                            every { getFoodCached(any()) } returns null
                            every { ratedFoods() } returns flowOf(emptyList())
                        }
                    }
                    single<RecipeRepository> {
                        mockk(relaxed = true) {
                            every { getRecipeCached(any()) } returns null
                            every { allRecipes() } returns flowOf(emptyList())
                        }
                    }
                    single<GoalsRepository> { goalsRepo }
                    single<PreferencesRepository> { prefsRepo }
                    single<RefreshManager> { refreshManager }
                    single<FastingManager> { fastingManager }
                    single<AppModeManager> { appModeManager }
                    single<ErrorReporter> { errorReporter }
                    single { TipStore(ApplicationProvider.getApplicationContext()) }
                    single<RecapRepository> { recapRepo }
                    single { ViewedDiaryDay() }
                    single<ChatDataRefresher> { mockk(relaxed = true) { every { refreshed } returns MutableSharedFlow() } }
                    viewModelOf(::DashboardViewModel)
                    single<MealPlanRepository> { mockk(relaxed = true) { every { meals(any(), any()) } returns flowOf(emptyList()) } }
                    viewModelOf(::PlanningViewModel)
                    single { RatingPromptStore(ApplicationProvider.getApplicationContext()) }
                    viewModelOf(::RatingPromptViewModel)
                },
            )
        }
    }

    private fun preferences(todayHeroFigure: String?) =
        Preferences(
            showChartWidget = false,
            showFavoritesWidget = false,
            showSupplementsWidget = false,
            showWeightWidget = false,
            showMealBreakdownWidget = false,
            showTopFoodsWidget = false,
            showSleepWidget = false,
            showFastingWidget = false,
            showDayPropertiesWidget = false,
            showWaterWidget = false,
            showActivityWidget = false,
            showNotesWidget = false,
            showRecipeSuggestionsWidget = false,
            widgetOrder = emptyList(),
            mealOrder = emptyList(),
            startPage = "dashboard",
            favoriteTapAction = "instant",
            favoriteMealAssignmentMode = "time_based",
            visibleNutrients = emptyList(),
            waterGoalMl = 2000,
            locale = null,
            timeZone = "UTC",
            favoriteMealTimeframes = emptyList(),
            activityGoalAdjustment = false,
            activityCreditPercent = 100,
            aiTaskProcessor = Preferences.AiTaskProcessor.assistant,
            aiTaskAutoLog = false,
            todayHeroFigure = todayHeroFigure,
        )

    @After
    fun tearDown() {
        stopKoin()
        Dispatchers.resetMain()
    }

    private fun showTodayWithReviews(vararg years: RecapYear) {
        every { recapRepo.announcedYear } returns 2026
        coEvery { recapRepo.years() } returns years.toList()
        composeTestRule.setContent {
            BissbilanzTheme { DashboardScreen(TestNavHostController(ApplicationProvider.getApplicationContext())) }
        }
        composeTestRule.waitForIdle()
    }

    @Test
    fun theNewReviewIsAnnouncedUntilItIsPutAway() {
        showTodayWithReviews(RecapYear(2026, preview = false))

        composeTestRule.onNodeWithText("Your 2026 is closed").assertIsDisplayed()
        composeTestRule.onNodeWithText("Not now").performClick()
        composeTestRule.onNodeWithText("Your 2026 is closed").assertDoesNotExist()
    }

    @Test
    fun aPreviewIsNotAnnounced() {
        showTodayWithReviews(RecapYear(2026, preview = true))

        composeTestRule.onNodeWithText("Your 2026 is closed").assertDoesNotExist()
    }

    @Test
    fun theUnlockedAssistantIsAnnouncedUntilItIsPutAway() {
        composeTestRule.setContent {
            BissbilanzTheme { DashboardScreen(TestNavHostController(ApplicationProvider.getApplicationContext())) }
        }
        composeTestRule.onNodeWithText("The AI assistant is now enabled for you").assertDoesNotExist()
        composeTestRule.onNodeWithText("Make this screen yours").assertExists()

        aiUnlocked.value = true
        composeTestRule.onNodeWithText("The AI assistant is now enabled for you").assertIsDisplayed()
        composeTestRule.onNodeWithText("Make this screen yours").assertDoesNotExist()
        composeTestRule.onNodeWithText("Start a chat").assertIsDisplayed()

        composeTestRule.onNodeWithContentDescription("Dismiss").performClick()
        composeTestRule.onNodeWithText("The AI assistant is now enabled for you").assertDoesNotExist()
    }

    @Test
    fun openingTodayAsksForThePreferences() {
        composeTestRule.setContent {
            BissbilanzTheme { DashboardScreen(TestNavHostController(ApplicationProvider.getApplicationContext())) }
        }
        composeTestRule.waitForIdle()

        coVerify(exactly = 1) { prefsRepo.refresh() }
    }

    @Test
    fun displaysDateLabelAsToday() {
        composeTestRule.setContent {
            BissbilanzTheme {
                val navController = TestNavHostController(ApplicationProvider.getApplicationContext())
                DashboardScreen(navController)
            }
        }
        composeTestRule.onNodeWithText("Today").assertIsDisplayed()
    }

    @Test
    fun displaysMacroLabels() {
        composeTestRule.setContent {
            BissbilanzTheme {
                val navController = TestNavHostController(ApplicationProvider.getApplicationContext())
                DashboardScreen(navController)
            }
        }
        composeTestRule.onNodeWithText("kcal left").assertIsDisplayed()
        composeTestRule.onNodeWithText("Protein").assertIsDisplayed()
        composeTestRule.onNodeWithText("Carbs").assertIsDisplayed()
        composeTestRule.onNodeWithText("Fat").assertIsDisplayed()
        composeTestRule.onNodeWithText("Fiber").assertIsDisplayed()
    }

    @Test
    fun theBigNumberFollowsTheTodayFigurePreference() {
        prefsFlow.value = preferences(todayHeroFigure = "budget")

        composeTestRule.setContent {
            BissbilanzTheme {
                val navController = TestNavHostController(ApplicationProvider.getApplicationContext())
                DashboardScreen(navController)
            }
        }

        composeTestRule.onNodeWithText("kcal budget", useUnmergedTree = true).assertIsDisplayed()
        composeTestRule.onNodeWithText("0 eaten").assertIsDisplayed()
        composeTestRule.onNodeWithText("2000 left").assertIsDisplayed()
        composeTestRule.onNodeWithText("kcal left", useUnmergedTree = true).assertDoesNotExist()
    }

    @Test
    fun theBigNumberWaitsForTheCachedPreferences() {
        val cache = MutableSharedFlow<Preferences?>(replay = 1)
        every { prefsRepo.preferences() } returns cache

        composeTestRule.setContent {
            BissbilanzTheme {
                val navController = TestNavHostController(ApplicationProvider.getApplicationContext())
                DashboardScreen(navController)
            }
        }

        composeTestRule.onNodeWithText("kcal left").assertDoesNotExist()
        composeTestRule.onNodeWithText("2000 goal").assertDoesNotExist()

        cache.tryEmit(preferences(todayHeroFigure = "budget"))

        composeTestRule.onNodeWithText("kcal budget", useUnmergedTree = true).assertIsDisplayed()
        composeTestRule.onNodeWithText("kcal left", useUnmergedTree = true).assertDoesNotExist()
    }

    @Test
    fun displaysEmptyStateCopyButton() {
        composeTestRule.setContent {
            BissbilanzTheme {
                val navController = TestNavHostController(ApplicationProvider.getApplicationContext())
                DashboardScreen(navController)
            }
        }
        composeTestRule.waitForIdle()
        composeTestRule.onNodeWithText("Copy from yesterday").assertExists()
    }

    @Test
    fun doesNotShowCopyButtonWhenEntriesPresent() {
        val entry =
            Entry(
                id = "1",
                userId = "u1",
                foodId = "f1",
                date = "2024-01-15",
                mealType = "lunch",
                servings = 1.0,
                food =
                    Food(
                        id = "f1",
                        userId = "u1",
                        name = "Test Chicken",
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
                    ),
            )
        entriesFlow.value = listOf(entry)

        composeTestRule.setContent {
            BissbilanzTheme {
                val navController = TestNavHostController(ApplicationProvider.getApplicationContext())
                DashboardScreen(navController)
            }
        }
        composeTestRule.waitForIdle()
        composeTestRule.onNodeWithText("Copy from yesterday").assertDoesNotExist()
    }
}
