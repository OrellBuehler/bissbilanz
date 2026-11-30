package com.bissbilanz.android.ui.screens

import androidx.compose.animation.Crossfade
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.android.R
import com.bissbilanz.android.sync.RefreshManager
import com.bissbilanz.android.ui.components.AppCard
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.EmptyState
import com.bissbilanz.android.ui.components.FavoritesSkeleton
import com.bissbilanz.android.ui.components.FoodImage
import com.bissbilanz.android.ui.components.LedgerSegmentedButton
import com.bissbilanz.android.ui.components.MealLogDetails
import com.bissbilanz.android.ui.components.MealPickerMacros
import com.bissbilanz.android.ui.components.MealPickerSheet
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.theme.*
import com.bissbilanz.android.ui.viewmodels.FavoritesViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.model.Food
import com.bissbilanz.model.Recipe
import com.bissbilanz.util.cookedWeightServingSize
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
            Column(modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp)) {
                Spacer(modifier = Modifier.height(8.dp))
                val tabLabels =
                    listOf(
                        stringResource(R.string.favorites_tab_foods, favorites.size),
                        stringResource(R.string.favorites_tab_recipes, favoriteRecipes.size),
                    )
                SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                    tabLabels.forEachIndexed { index, label ->
                        LedgerSegmentedButton(
                            selected = selectedTab == index,
                            onClick = { viewModel.selectTab(index) },
                            index = index,
                            count = tabLabels.size,
                        ) {
                            Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }

                Spacer(modifier = Modifier.height(12.dp))

                Crossfade(targetState = isLoading && favorites.isEmpty() && recipes.isEmpty(), label = "favorites") { loading ->
                    if (loading) {
                        FavoritesSkeleton()
                    } else if (selectedTab == 0) {
                        if (favorites.isEmpty()) {
                            EmptyState(stringResource(R.string.favorites_no_foods))
                        } else {
                            LazyVerticalGrid(
                                columns = GridCells.Fixed(3),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                items(favorites, key = { it.id }) { food ->
                                    FavoriteCard(
                                        name = food.name,
                                        imageUrl = food.imageUrl,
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
                            EmptyState(stringResource(R.string.favorites_no_recipes))
                        } else {
                            LazyVerticalGrid(
                                columns = GridCells.Fixed(3),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                items(favoriteRecipes, key = { it.id }) { recipe ->
                                    FavoriteCard(
                                        name = recipe.name,
                                        imageUrl = recipe.imageUrl,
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

@Composable
fun FavoriteCard(
    name: String,
    imageUrl: String? = null,
    onQuickLog: () -> Unit,
    modifier: Modifier = Modifier,
) {
    AppCard(onClick = onQuickLog, modifier = modifier) {
        Column {
            imageUrl?.let { url ->
                FoodImage(
                    imageUrl = url,
                    contentDescription = name,
                    modifier =
                        Modifier
                            .fillMaxWidth()
                            .height(56.dp),
                )
            }
            Text(
                name,
                style = MaterialTheme.typography.labelMedium,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                fontWeight = FontWeight.Medium,
                modifier = Modifier.padding(8.dp),
            )
        }
    }
}
