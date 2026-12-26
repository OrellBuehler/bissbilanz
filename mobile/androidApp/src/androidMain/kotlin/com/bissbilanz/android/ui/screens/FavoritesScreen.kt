package com.bissbilanz.android.ui.screens

import androidx.compose.animation.Crossfade
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.android.R
import com.bissbilanz.android.sync.RefreshManager
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.EmptyState
import com.bissbilanz.android.ui.components.LedgerLoadingRow
import com.bissbilanz.android.ui.components.LedgerPickRow
import com.bissbilanz.android.ui.components.MealLogDetails
import com.bissbilanz.android.ui.components.MealPickerMacros
import com.bissbilanz.android.ui.components.MealPickerSheet
import com.bissbilanz.android.ui.components.PickRowAddMark
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.UnderlineTabs
import com.bissbilanz.android.ui.components.macroLine
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.rememberHaptic
import com.bissbilanz.android.ui.viewmodels.FavoritesViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.model.Food
import com.bissbilanz.model.Recipe
import com.bissbilanz.util.cookedWeightServingSize
import com.bissbilanz.util.formatAsInt
import kotlinx.datetime.TimeZone
import kotlinx.datetime.todayIn
import org.koin.androidx.compose.koinViewModel
import org.koin.compose.koinInject
import kotlin.time.Clock

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FavoritesScreen(
    navController: NavController,
    showBack: Boolean = false,
) {
    val viewModel: FavoritesViewModel = koinViewModel()
    val refreshManager: RefreshManager = koinInject()
    val favorites by viewModel.favorites.collectAsStateWithLifecycle()
    val recipes by viewModel.recipes.collectAsStateWithLifecycle()
    val isLoading by viewModel.isLoading.collectAsStateWithLifecycle()
    val selectedTab by viewModel.selectedTab.collectAsStateWithLifecycle()
    val snackbarMessage by viewModel.snackbarMessage.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }
    val haptic = rememberHaptic()

    var foodToLog by remember { mutableStateOf<Food?>(null) }
    var recipeToLog by remember { mutableStateOf<Recipe?>(null) }
    var pendingServingsFood by remember { mutableStateOf<Food?>(null) }
    var pendingServingsRecipe by remember { mutableStateOf<Recipe?>(null) }

    // Read at log time: the screen can stay open past midnight.
    fun today() = Clock.System.todayIn(TimeZone.currentSystemDefault()).toString()

    val favoriteRecipes = recipes.filter { it.isFavorite }

    UiMessageSnackbar(snackbarMessage, snackbarHostState, viewModel::clearSnackbar)

    foodToLog?.let { food ->
        MealPickerSheet(
            onDismiss = { foodToLog = null },
            onConfirm = { details ->
                viewModel.logFood(food, details)
                foodToLog = null
            },
            macros = MealPickerMacros(food.calories, food.protein, food.carbs, food.fat, food.fiber),
            imageUrl = food.imageUrl,
            subject = food.name,
        )
    }

    recipeToLog?.let { recipe ->
        MealPickerSheet(
            onDismiss = { recipeToLog = null },
            onConfirm = { details ->
                viewModel.logRecipe(recipe, details)
                recipeToLog = null
            },
            macros = MealPickerMacros(recipe.calories, recipe.protein, recipe.carbs, recipe.fat, recipe.fiber),
            imageUrl = recipe.imageUrl,
            gramsPerServing = cookedWeightServingSize(recipe.cookedWeight, recipe.totalServings),
            subject = recipe.name,
        )
    }

    pendingServingsFood?.let { food ->
        MealPickerSheet(
            onDismiss = { pendingServingsFood = null },
            onConfirm = { details ->
                val meal = viewModel.resolveDefaultMeal()
                if (meal != null) {
                    viewModel.logFood(food, details.copy(mealType = meal))
                    pendingServingsFood = null
                } else {
                    foodToLog = pendingServingsFood
                    pendingServingsFood = null
                }
            },
            title = stringResource(R.string.favorites_select_servings),
            showMealPicker = false,
            showDateTimeNotes = false,
            macros = MealPickerMacros(food.calories, food.protein, food.carbs, food.fat, food.fiber),
            imageUrl = food.imageUrl,
            subject = food.name,
        )
    }

    pendingServingsRecipe?.let { recipe ->
        MealPickerSheet(
            onDismiss = { pendingServingsRecipe = null },
            onConfirm = { details ->
                val meal = viewModel.resolveDefaultMeal()
                if (meal != null) {
                    viewModel.logRecipe(recipe, details.copy(mealType = meal))
                    pendingServingsRecipe = null
                } else {
                    recipeToLog = pendingServingsRecipe
                    pendingServingsRecipe = null
                }
            },
            title = stringResource(R.string.favorites_select_servings),
            showMealPicker = false,
            showDateTimeNotes = false,
            macros = MealPickerMacros(recipe.calories, recipe.protein, recipe.carbs, recipe.fat, recipe.fiber),
            imageUrl = recipe.imageUrl,
            gramsPerServing = cookedWeightServingSize(recipe.cookedWeight, recipe.totalServings),
            subject = recipe.name,
        )
    }

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            AppTopBar(
                stringResource(R.string.favorites_title),
                scrollBehavior,
                onBack = if (showBack) ({ navController.popBackStack() }) else null,
            )
        },
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
    ) { padding ->
        PullToRefreshWrapper(
            onRefresh = { refreshManager.refreshAll() },
            modifier = Modifier.fillMaxSize().padding(padding),
        ) {
            Column(modifier = Modifier.fillMaxSize().padding(horizontal = Dimens.ScreenPadding)) {
                UnderlineTabs(
                    tabs =
                        listOf(
                            stringResource(R.string.favorites_tab_foods, favorites.size),
                            stringResource(R.string.favorites_tab_recipes, favoriteRecipes.size),
                        ),
                    selectedIndex = selectedTab,
                    onSelect = { viewModel.selectTab(it) },
                )

                val logLabel = stringResource(R.string.food_detail_log)
                Crossfade(targetState = isLoading && favorites.isEmpty() && recipes.isEmpty(), label = "favorites") { loading ->
                    if (loading) {
                        LedgerLoadingRow()
                    } else if (selectedTab == 0) {
                        if (favorites.isEmpty()) {
                            PullableFavoritesEmpty(stringResource(R.string.favorites_no_foods))
                        } else {
                            LazyColumn(modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = Dimens.ScreenPadding)) {
                                items(favorites, key = { it.id }) { food ->
                                    FavoriteRow(
                                        name = food.name,
                                        meta = macroLine(food.protein, food.carbs, food.fat),
                                        brand = food.brand,
                                        rating = food.rating,
                                        calories = food.calories.formatAsInt(),
                                        logLabel = logLabel,
                                        onQuickLog = {
                                            haptic(HapticFeedbackType.LongPress)
                                            handleQuickLog(
                                                viewModel = viewModel,
                                                onInstantWithMeal = { meal ->
                                                    val details =
                                                        MealLogDetails(
                                                            mealType = meal,
                                                            servings = 1.0,
                                                            date = today(),
                                                            eatenAt = null,
                                                            notes = null,
                                                        )
                                                    viewModel.logFood(food, details)
                                                },
                                                onShowServingsPicker = { pendingServingsFood = food },
                                                onShowMealPicker = { foodToLog = food },
                                            )
                                        },
                                        modifier = Modifier.animateItem(),
                                    )
                                }
                            }
                        }
                    } else {
                        if (favoriteRecipes.isEmpty()) {
                            PullableFavoritesEmpty(stringResource(R.string.favorites_no_recipes))
                        } else {
                            LazyColumn(modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = Dimens.ScreenPadding)) {
                                items(favoriteRecipes, key = { it.id }) { recipe ->
                                    FavoriteRow(
                                        name = recipe.name,
                                        meta = macroLine(recipe.protein, recipe.carbs, recipe.fat),
                                        rating = recipe.rating,
                                        calories = recipe.calories.formatAsInt(),
                                        logLabel = logLabel,
                                        onQuickLog = {
                                            haptic(HapticFeedbackType.LongPress)
                                            handleQuickLog(
                                                viewModel = viewModel,
                                                onInstantWithMeal = { meal ->
                                                    val details =
                                                        MealLogDetails(
                                                            mealType = meal,
                                                            servings = 1.0,
                                                            date = today(),
                                                            eatenAt = null,
                                                            notes = null,
                                                        )
                                                    viewModel.logRecipe(recipe, details)
                                                },
                                                onShowServingsPicker = { pendingServingsRecipe = recipe },
                                                onShowMealPicker = { recipeToLog = recipe },
                                            )
                                        },
                                        modifier = Modifier.animateItem(),
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

private fun handleQuickLog(
    viewModel: FavoritesViewModel,
    onInstantWithMeal: (String) -> Unit,
    onShowServingsPicker: () -> Unit,
    onShowMealPicker: () -> Unit,
) {
    val meal = viewModel.resolveDefaultMeal()

    if (viewModel.tapAction == "picker") {
        if (meal != null) {
            onShowServingsPicker()
        } else {
            onShowMealPicker()
        }
        return
    }

    if (meal != null) {
        onInstantWithMeal(meal)
    } else {
        onShowMealPicker()
    }
}

/** An empty state inside a scrollable, so pull-to-refresh still reaches it. */
@Composable
private fun PullableFavoritesEmpty(message: String) {
    LazyColumn(modifier = Modifier.fillMaxSize()) {
        item { Box(modifier = Modifier.fillParentMaxSize()) { EmptyState(message) } }
    }
}

/**
 * A favorite as a picker row. The whole row is the quick log, as the favorite tiles were:
 * tapping logs one serving (or opens the servings sheet, per the user's setting), and the
 * accent "+" marks it as the add action.
 */
@Composable
fun FavoriteRow(
    name: String,
    meta: String,
    calories: String,
    logLabel: String,
    onQuickLog: () -> Unit,
    modifier: Modifier = Modifier,
    brand: String? = null,
    rating: Int? = null,
) {
    LedgerPickRow(
        name = name,
        meta = meta,
        calories = calories,
        onClick = onQuickLog,
        onClickLabel = logLabel,
        modifier = modifier,
        brand = brand,
        rating = rating,
        trailing = { PickRowAddMark() },
    )
}
