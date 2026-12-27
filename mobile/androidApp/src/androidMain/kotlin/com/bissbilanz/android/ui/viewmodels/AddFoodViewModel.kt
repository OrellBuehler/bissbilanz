package com.bissbilanz.android.ui.viewmodels

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.bissbilanz.ErrorReporter
import com.bissbilanz.analytics.FitSuggestion
import com.bissbilanz.analytics.adjustGoalsForActivity
import com.bissbilanz.analytics.budgetHistoryStart
import com.bissbilanz.analytics.fitSuggestions
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.ContentLanguage
import com.bissbilanz.api.generated.model.OpenFoodFactsProduct
import com.bissbilanz.api.generated.model.SwissFoodProduct
import com.bissbilanz.model.Entry
import com.bissbilanz.model.EntryCreate
import com.bissbilanz.model.Food
import com.bissbilanz.model.Goals
import com.bissbilanz.model.Preferences
import com.bissbilanz.model.Recipe
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.GoalsRepository
import com.bissbilanz.repository.LoggedAmount
import com.bissbilanz.repository.PreferencesRepository
import com.bissbilanz.repository.RecipeRepository
import com.bissbilanz.util.resolvedCalories
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.datetime.TimeZone
import kotlinx.datetime.todayIn
import kotlin.time.Clock

@OptIn(ExperimentalCoroutinesApi::class)
class AddFoodViewModel(
    private val foodRepo: FoodRepository,
    private val recipeRepo: RecipeRepository,
    private val entryRepo: EntryRepository,
    private val prefsRepo: PreferencesRepository,
    private val errorReporter: ErrorReporter,
    private val goalsRepo: GoalsRepository,
    contentLanguage: ContentLanguage,
    private val computeDispatcher: CoroutineDispatcher = Dispatchers.Default,
) : ViewModel() {
    val recentFoods: StateFlow<List<Food>> = foodRepo.recentFoods

    val visibleNutrients: StateFlow<Set<String>?> =
        prefsRepo
            .preferences()
            .map { it?.visibleNutrients?.toSet() }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    val favoriteFoods: StateFlow<List<Food>> =
        foodRepo.favorites().stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val allRecipes: StateFlow<List<Recipe>> =
        recipeRepo.allRecipes().stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    val favoriteRecipes: StateFlow<List<Recipe>> =
        allRecipes
            .map { list -> list.filter { it.isFavorite } }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    suspend fun searchRecipes(query: String): List<Recipe> = recipeRepo.searchRecipes(query)

    fun cachedRecipe(id: String): Recipe? = recipeRepo.getRecipeCached(id)

    private val _isSaving = MutableStateFlow(false)
    val isSaving: StateFlow<Boolean> = _isSaving.asStateFlow()

    private val _snackbarMessage = MutableStateFlow<UiMessage?>(null)
    val snackbarMessage: StateFlow<UiMessage?> = _snackbarMessage.asStateFlow()

    private val search = FoodSearch(viewModelScope, foodRepo, errorReporter, contentLanguage::current) { _snackbarMessage.value = it }
    val query: StateFlow<String> = search.query
    val searchResults: StateFlow<List<Food>> = search.results
    val isSearching: StateFlow<Boolean> = search.isSearching
    val offResults: StateFlow<List<OpenFoodFactsProduct>> = search.offResults
    val isSearchingOff: StateFlow<Boolean> = search.isSearchingOff
    val offUnavailable: StateFlow<Boolean> = search.offUnavailable
    val isResolvingOff: StateFlow<Boolean> = search.isResolvingOff
    val swissResults: StateFlow<List<SwissFoodProduct>> = search.swissResults
    val isSearchingSwiss: StateFlow<Boolean> = search.isSearchingSwiss
    val resolvingSwissId: StateFlow<String?> = search.resolvingSwissId

    private val _recipeResults = MutableStateFlow<List<Recipe>>(emptyList())
    val recipeResults: StateFlow<List<Recipe>> = _recipeResults.asStateFlow()

    private val day = MutableStateFlow<String?>(null)

    /**
     * What is left of the day's calorie goal before anything picked here is added, by the same
     * rule as Today's headline (the goal raised by the day's activity when that is switched on),
     * so "leaves 120 kcal today" agrees with the number the user just looked at.
     */
    val caloriesLeft: StateFlow<Double?> =
        day
            .flatMapLatest { date ->
                if (date == null) {
                    flowOf(null)
                } else {
                    val activity = flow { emit(dayActivityCalories(date)) }
                    combine(
                        entryRepo.entriesByDate(date),
                        goalsRepo.goals(),
                        prefsRepo.preferences(),
                        activity,
                    ) { entries, goals, prefs, calories ->
                        val adjusted =
                            adjustGoalsForActivity(
                                goals,
                                calories,
                                enabled = prefs?.activityGoalAdjustment ?: false,
                                creditPercent = prefs?.activityCreditPercent ?: 100,
                            )?.goals ?: return@combine null
                        adjusted.calorieGoal - entries.sumOf { it.resolvedCalories() }
                    }
                }
            }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    fun showDay(date: String) {
        day.value = date
    }

    private val meal = MutableStateFlow<String?>(null)

    fun showMeal(mealType: String) {
        meal.value = mealType
    }

    private class FitDay(
        val entries: List<Entry>,
        val goals: Goals?,
        val preferences: Preferences?,
        val activityCalories: Int?,
    )

    private class FitCandidates(
        val foods: List<Food>,
        val recipes: List<Recipe>,
        val history: List<LoggedAmount>,
    )

    /**
     * "Fits what's left": foods and recipes from the user's own history that fit what is left of
     * today's calories, read from this device's mirror alone, so it holds offline and in Local
     * mode. Empty for any other day. Worked out off the main thread; a failed read is reported and
     * leaves the group empty until the day or meal changes.
     */
    val fits: StateFlow<List<FitSuggestion>> =
        combine(day, meal) { date, mealType -> date to mealType }
            .flatMapLatest { (date, mealType) ->
                val today = Clock.System.todayIn(TimeZone.currentSystemDefault())
                if (date == null || mealType == null || date != today.toString()) {
                    flowOf(emptyList())
                } else {
                    val fitDay =
                        combine(
                            entryRepo.entriesByDate(date),
                            goalsRepo.goals(),
                            prefsRepo.preferences(),
                            flow { emit(dayActivityCalories(date)) },
                        ) { entries, goals, prefs, calories -> FitDay(entries, goals, prefs, calories) }
                    val history = entryRepo.loggedAmountsBetween(budgetHistoryStart(date), date)
                    val candidates =
                        combine(history, recentFoods, favoriteFoods, allRecipes) { entries, recents, favorites, recipes ->
                            val historyFoods = foodRepo.cachedFoods(entries.mapNotNull { it.foodId })
                            val loggedRecipes = entries.mapNotNullTo(mutableSetOf()) { it.recipeId }
                            FitCandidates(
                                foods = recents + favorites + historyFoods,
                                recipes = recipes.filter { it.isFavorite } + recipes.filter { it.id in loggedRecipes },
                                history = entries,
                            )
                        }
                    combine(fitDay, candidates) { fit, pool ->
                        fitSuggestions(
                            date = date,
                            today = today.toString(),
                            goals = fit.goals,
                            activityCalories = fit.activityCalories,
                            preferences = fit.preferences,
                            dayEntries = fit.entries,
                            mealType = mealType,
                            foods = pool.foods,
                            recipes = pool.recipes,
                            history = pool.history,
                        )
                    }.catch { e ->
                        errorReporter.captureException(e)
                        emit(emptyList())
                    }
                }
            }.flowOn(computeDispatcher)
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    private suspend fun dayActivityCalories(date: String): Int? =
        try {
            entryRepo.localDayProperties(date)?.activityCalories
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
            null
        }

    private val _allFoods = MutableStateFlow<List<Food>?>(null)

    /** The user's foods page by page, for the "All foods" list; null until first loaded. */
    val allFoods: StateFlow<List<Food>?> = _allFoods.asStateFlow()

    private val _canLoadMoreFoods = MutableStateFlow(false)
    val canLoadMoreFoods: StateFlow<Boolean> = _canLoadMoreFoods.asStateFlow()
    private var allFoodsFromCache = false
    private var loadingFoods = false

    fun loadMoreFoods() {
        if (loadingFoods) return
        if (_allFoods.value != null && !_canLoadMoreFoods.value) return
        loadingFoods = true
        viewModelScope.launch {
            try {
                val loaded = _allFoods.value.orEmpty()
                val page = foodRepo.fetchFoodsPage(ALL_FOODS_PAGE, loaded.size, cacheOnly = allFoodsFromCache)
                allFoodsFromCache = allFoodsFromCache || page.fromCache
                val merged = (loaded + page.foods).distinctBy { it.id }
                _allFoods.value = merged
                _canLoadMoreFoods.value = page.foods.isNotEmpty() && merged.size < page.total
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                if (_allFoods.value == null) _allFoods.value = emptyList()
                _canLoadMoreFoods.value = false
            } finally {
                loadingFoods = false
            }
        }
    }

    init {
        viewModelScope.launch {
            refreshQuietly { foodRepo.refreshRecentFoods() }
            refreshQuietly { foodRepo.refreshFavorites() }
            refreshQuietly { recipeRepo.refresh() }
        }
    }

    private suspend fun refreshQuietly(refresh: suspend () -> Unit) {
        try {
            refresh()
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
        }
    }

    fun reset() {
        search.reset()
        _recipeResults.value = emptyList()
    }

    /** [external] is false while the Recipes tab is on, which shows neither the Swiss group nor Open Food Facts. */
    fun updateQuery(
        newQuery: String,
        external: Boolean = true,
    ) = search.update(
        newQuery,
        openFoodFacts = external,
        swiss = if (external) SwissSearch.ALWAYS else SwissSearch.NONE,
        alsoSearch = { query ->
            _recipeResults.value =
                try {
                    recipeRepo.searchRecipes(query)
                } catch (e: Exception) {
                    if (e is kotlinx.coroutines.CancellationException) throw e
                    errorReporter.captureException(e)
                    emptyList()
                }
        },
        clear = { _recipeResults.value = emptyList() },
    )

    /** All foods shows the external groups: asks for them when the query was typed where they are not shown. */
    fun showExternalGroups() {
        val query = search.query.value
        if (query.trim().length >= 2 && !search.swissConsidered(query)) updateQuery(query)
    }

    fun logFood(
        food: Food,
        mealType: String,
        servings: Double,
        date: String,
        eatenAt: String? = null,
        onComplete: () -> Unit,
    ) {
        _isSaving.value = true
        viewModelScope.launch {
            try {
                entryRepo.createEntry(
                    EntryCreate(foodId = food.id, mealType = mealType, servings = servings, date = date, eatenAt = eatenAt),
                    food = food,
                )
                _snackbarMessage.value = UiMessage(R.string.food_detail_logged, listOf(food.name))
                onComplete()
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                _snackbarMessage.value = UiMessage(R.string.food_detail_log_failed)
            } finally {
                _isSaving.value = false
            }
        }
    }

    fun logRecipe(
        recipe: Recipe,
        mealType: String,
        servings: Double,
        date: String,
        eatenAt: String? = null,
        onComplete: () -> Unit,
    ) {
        _isSaving.value = true
        viewModelScope.launch {
            try {
                entryRepo.createEntry(
                    EntryCreate(recipeId = recipe.id, mealType = mealType, servings = servings, date = date, eatenAt = eatenAt),
                    recipe = recipe,
                )
                _snackbarMessage.value = UiMessage(R.string.food_detail_logged, listOf(recipe.name))
                onComplete()
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                _snackbarMessage.value = UiMessage(R.string.recipe_list_log_failed)
            } finally {
                _isSaving.value = false
            }
        }
    }

    fun logQuickEntry(
        mealType: String,
        date: String,
        name: String,
        calories: Double?,
        protein: Double?,
        carbs: Double?,
        fat: Double?,
        fiber: Double?,
        quickNutrients: Map<String, Double>?,
        notes: String?,
        plannedMealId: String? = null,
        onComplete: () -> Unit,
    ) {
        _isSaving.value = true
        viewModelScope.launch {
            try {
                entryRepo.createEntry(
                    EntryCreate(
                        mealType = mealType,
                        servings = 1.0,
                        date = date,
                        quickName = name.trim().ifBlank { null },
                        quickCalories = calories,
                        quickProtein = protein,
                        quickCarbs = carbs,
                        quickFat = fat,
                        quickFiber = fiber,
                        quickNutrients = quickNutrients,
                        notes = notes?.ifBlank { null },
                        plannedMealId = plannedMealId,
                    ),
                )
                _snackbarMessage.value = UiMessage(R.string.food_detail_logged, listOf(name))
                onComplete()
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                _snackbarMessage.value = UiMessage(R.string.add_food_quick_log_failed)
            } finally {
                _isSaving.value = false
            }
        }
    }

    fun selectOffProduct(
        product: OpenFoodFactsProduct,
        onResolved: (Food) -> Unit,
    ) = search.selectOffProduct(product, onResolved)

    fun selectSwissProduct(
        product: SwissFoodProduct,
        onResolved: (Food) -> Unit,
    ) = search.selectSwissProduct(product, onResolved)

    fun clearSnackbar() {
        _snackbarMessage.value = null
    }

    private companion object {
        const val ALL_FOODS_PAGE = 50
    }
}
