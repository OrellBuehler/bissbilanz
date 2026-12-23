package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.MenuBook
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.FileOpen
import androidx.compose.material.icons.filled.JoinFull
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Restaurant
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.StarBorder
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.android.BuildConfig
import com.bissbilanz.android.R
import com.bissbilanz.android.StoreScreenshots
import com.bissbilanz.android.navigation.PendingNavigation
import com.bissbilanz.android.sync.RefreshManager
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.BulkUploadCard
import com.bissbilanz.android.ui.components.EmptyState
import com.bissbilanz.android.ui.components.FoodEditSheet
import com.bissbilanz.android.ui.components.FoodPackageExportSheet
import com.bissbilanz.android.ui.components.HeaderIconAction
import com.bissbilanz.android.ui.components.LedgerDropdownMenu
import com.bissbilanz.android.ui.components.LedgerLoadingRow
import com.bissbilanz.android.ui.components.LedgerPickRow
import com.bissbilanz.android.ui.components.LedgerProgressBar
import com.bissbilanz.android.ui.components.LedgerSearchField
import com.bissbilanz.android.ui.components.MealPickerMacros
import com.bissbilanz.android.ui.components.MealPickerSheet
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.RecipeEditSheet
import com.bissbilanz.android.ui.components.SwissFoodListItem
import com.bissbilanz.android.ui.components.UnderlineTabs
import com.bissbilanz.android.ui.components.ledgerMenuItemColors
import com.bissbilanz.android.ui.components.macroLine
import com.bissbilanz.android.ui.components.openFoodFactsSection
import com.bissbilanz.android.ui.components.rememberJsonStateSaver
import com.bissbilanz.android.ui.components.swissFoodsSection
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.rememberHaptic
import com.bissbilanz.android.ui.viewmodels.FoodPackageViewModel
import com.bissbilanz.android.ui.viewmodels.FoodSearchViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.api.generated.model.SwissFoodProduct
import com.bissbilanz.model.Food
import com.bissbilanz.util.formatAsInt
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.map
import org.koin.androidx.compose.koinViewModel
import org.koin.compose.koinInject

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FoodSearchScreen(
    navController: NavController,
    showBack: Boolean = false,
) {
    val viewModel: FoodSearchViewModel = koinViewModel()
    val refreshManager: RefreshManager = koinInject()
    val packageViewModel: FoodPackageViewModel = koinViewModel()
    var showMoreMenu by remember { mutableStateOf(false) }
    var showExportSheet by remember { mutableStateOf(false) }
    val recentFoods by viewModel.recentFoods.collectAsStateWithLifecycle()
    val favoriteFoods by viewModel.favoriteFoods.collectAsStateWithLifecycle()
    val allFoods by viewModel.allFoods.collectAsStateWithLifecycle()
    val isLoadingMore by viewModel.isLoadingMore.collectAsStateWithLifecycle()
    val query by viewModel.query.collectAsStateWithLifecycle()
    val searchResults by viewModel.searchResults.collectAsStateWithLifecycle()
    val isSearching by viewModel.isSearching.collectAsStateWithLifecycle()
    val offResults by viewModel.offResults.collectAsStateWithLifecycle()
    val isSearchingOff by viewModel.isSearchingOff.collectAsStateWithLifecycle()
    val offUnavailable by viewModel.offUnavailable.collectAsStateWithLifecycle()
    val isResolvingOff by viewModel.isResolvingOff.collectAsStateWithLifecycle()
    val swissResults by viewModel.swissResults.collectAsStateWithLifecycle()
    val isSearchingSwiss by viewModel.isSearchingSwiss.collectAsStateWithLifecycle()
    val selectedTab by viewModel.selectedTab.collectAsStateWithLifecycle()
    val snackbarMessage by viewModel.snackbarMessage.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }
    val haptic = rememberHaptic()
    var foodToLog by rememberSaveable(stateSaver = rememberJsonStateSaver<Food>()) { mutableStateOf<Food?>(null) }
    var showCreateFoodSheet by rememberSaveable { mutableStateOf(false) }
    var swissToAdd by rememberSaveable(stateSaver = rememberJsonStateSaver<SwissFoodProduct>()) { mutableStateOf<SwissFoodProduct?>(null) }
    var showCreateRecipeSheet by rememberSaveable { mutableStateOf(false) }
    var showCreateMenu by remember { mutableStateOf(false) }
    var foodToEditId by rememberSaveable { mutableStateOf<String?>(null) }
    val searchListState = rememberLazyListState()
    val allFoodsListState = rememberLazyListState()

    // A fresh result set starts at its top; in-place edits (favorite toggles) do not.
    LaunchedEffect(isSearching) {
        if (!isSearching) searchListState.scrollToItem(0)
    }

    LaunchedEffect(Unit) {
        PendingNavigation.foodQuery.filterNotNull().collect {
            PendingNavigation.consumeFoodQuery()?.let { viewModel.updateQuery(it) }
        }
    }

    // Debug-only: the design review screenshots open the food form on a demo food, or the
    // share-foods sheet.
    if (BuildConfig.DEBUG) {
        val screenshotEditFood by StoreScreenshots.editFoodId.collectAsStateWithLifecycle()
        LaunchedEffect(screenshotEditFood) {
            screenshotEditFood?.let {
                foodToEditId = it
                StoreScreenshots.consumeEditFoodId()
            }
        }
        val screenshotExport by StoreScreenshots.exportFoods.collectAsStateWithLifecycle()
        LaunchedEffect(screenshotExport) {
            if (screenshotExport) {
                packageViewModel.startExport()
                showExportSheet = true
                StoreScreenshots.consumeExportFoods()
            }
        }
    }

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

    if (showCreateFoodSheet) {
        FoodEditSheet(
            foodId = null,
            onDismiss = { showCreateFoodSheet = false },
            onSaved = {
                showCreateFoodSheet = false
                viewModel.refresh()
            },
        )
    }

    // Saved only when the form is: the source stays its brand, which is how an adopted food keeps it.
    swissToAdd?.let { product ->
        FoodEditSheet(
            foodId = null,
            swissPrefill = product,
            onDismiss = { swissToAdd = null },
            onSaved = {
                swissToAdd = null
                viewModel.refresh()
                viewModel.updateQuery(viewModel.query.value)
            },
        )
    }

    foodToEditId?.let { id ->
        FoodEditSheet(
            foodId = id,
            onDismiss = { foodToEditId = null },
            onSaved = {
                foodToEditId = null
                viewModel.refresh()
            },
        )
    }

    if (showCreateRecipeSheet) {
        RecipeEditSheet(
            recipeId = null,
            onDismiss = { showCreateRecipeSheet = false },
            onSaved = {
                showCreateRecipeSheet = false
                viewModel.refresh()
            },
        )
    }

    if (showExportSheet) {
        FoodPackageExportSheet(viewModel = packageViewModel, onDismiss = { showExportSheet = false })
    }

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            AppTopBar(
                stringResource(R.string.food_search_title),
                scrollBehavior,
                onBack = if (showBack) ({ navController.popBackStack() }) else null,
            ) {
                HeaderIconAction(
                    Icons.Default.JoinFull,
                    stringResource(R.string.food_duplicates_title),
                    { navController.navigate("food-duplicates") },
                )
                Box {
                    HeaderIconAction(Icons.Default.MoreVert, stringResource(R.string.food_package_more), { showMoreMenu = true })
                    LedgerDropdownMenu(expanded = showMoreMenu, onDismissRequest = { showMoreMenu = false }) {
                        DropdownMenuItem(
                            text = { Text(stringResource(R.string.food_package_share)) },
                            leadingIcon = { Icon(Icons.Default.Share, null) },
                            onClick = {
                                showMoreMenu = false
                                packageViewModel.startExport()
                                showExportSheet = true
                            },
                            colors = ledgerMenuItemColors(),
                        )
                        DropdownMenuItem(
                            text = { Text(stringResource(R.string.food_package_import)) },
                            leadingIcon = { Icon(Icons.Default.FileOpen, null) },
                            onClick = {
                                showMoreMenu = false
                                navController.navigate("food-package-import")
                            },
                            colors = ledgerMenuItemColors(),
                        )
                    }
                }
                // A menu rather than a single action: the Foods tab is the entry point for
                // creating recipes too, matching the iOS toolbar menu. A header action, not a
                // floating button: the tab bar's round "+" already means "log food".
                Box {
                    HeaderIconAction(
                        Icons.Default.Add,
                        stringResource(R.string.food_search_create),
                        {
                            haptic(HapticFeedbackType.LongPress)
                            showCreateMenu = true
                        },
                        tint = Ledger.colors.accent,
                    )
                    LedgerDropdownMenu(expanded = showCreateMenu, onDismissRequest = { showCreateMenu = false }) {
                        DropdownMenuItem(
                            text = { Text(stringResource(R.string.food_search_create_food)) },
                            leadingIcon = { Icon(Icons.Default.Restaurant, null) },
                            onClick = {
                                showCreateMenu = false
                                showCreateFoodSheet = true
                            },
                            colors = ledgerMenuItemColors(),
                        )
                        DropdownMenuItem(
                            text = { Text(stringResource(R.string.food_search_create_recipe)) },
                            leadingIcon = { Icon(Icons.AutoMirrored.Filled.MenuBook, null) },
                            onClick = {
                                showCreateMenu = false
                                showCreateRecipeSheet = true
                            },
                            colors = ledgerMenuItemColors(),
                        )
                    }
                }
            }
        },
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
    ) { padding ->
        PullToRefreshWrapper(
            onRefresh = {
                refreshManager.refreshAll()
                viewModel.refresh()
            },
            modifier = Modifier.fillMaxSize().padding(padding),
        ) {
            Column(modifier = Modifier.fillMaxSize().padding(horizontal = Dimens.ScreenPadding)) {
                Spacer(modifier = Modifier.height(4.dp))

                LedgerSearchField(
                    value = query,
                    onValueChange = { viewModel.updateQuery(it) },
                    placeholder = stringResource(R.string.food_search_placeholder),
                    leadingIcon = Icons.Default.Search,
                    trailing =
                        if (query.isNotEmpty()) {
                            {
                                IconButton(onClick = { viewModel.updateQuery("") }) {
                                    Icon(Icons.Default.Close, stringResource(R.string.daylog_search_clear), tint = Ledger.colors.secondary)
                                }
                            }
                        } else {
                            null
                        },
                    modifier = Modifier.fillMaxWidth(),
                )

                BulkUploadCard(modifier = Modifier.padding(top = Dimens.HeaderGap))

                val foodRows: LazyListScope.(List<Food>) -> Unit = { foods ->
                    items(foods, key = { it.id }) { food ->
                        FoodListItem(
                            food = food,
                            onClick = { navController.navigate("food/${food.id}") },
                            onQuickLog = {
                                haptic(HapticFeedbackType.LongPress)
                                foodToLog = food
                            },
                            onEdit = { foodToEditId = food.id },
                            onToggleFavorite = { viewModel.toggleFavorite(food) },
                            modifier = Modifier.animateItem(),
                        )
                    }
                }
                val listPadding = PaddingValues(bottom = Dimens.ScreenPadding)

                if (query.length >= 2) {
                    Spacer(modifier = Modifier.height(Dimens.HeaderGap - 2.dp))
                    val external = swissResults.isNotEmpty() || offResults.isNotEmpty()
                    if (isSearching && searchResults.isEmpty() && !external) {
                        LedgerLoadingRow()
                    } else if (
                        !isSearching && searchResults.isEmpty() && !external && !offUnavailable && !isSearchingOff && !isSearchingSwiss
                    ) {
                        PullableEmptyState(stringResource(R.string.food_search_no_results, query))
                    } else {
                        Box(modifier = Modifier.fillMaxWidth().height(2.dp)) {
                            if (isSearching) LedgerProgressBar(progress = null)
                        }
                        LazyColumn(state = searchListState, contentPadding = listPadding) {
                            foodRows(searchResults)
                            swissFoodsSection(swissResults, isSearchingSwiss) { product ->
                                SwissFoodListItem(product = product, onClick = { swissToAdd = product })
                            }
                            // An Open Food Facts hit is copied into the user's database on
                            // tap and then opened like any own food, mirroring the scanner.
                            openFoodFactsSection(
                                products = offResults,
                                isLoading = isSearchingOff,
                                unavailable = offUnavailable,
                                enabled = !isResolvingOff,
                                onSelect = { product ->
                                    viewModel.selectOffProduct(product) { food ->
                                        navController.navigate("food/${food.id}")
                                    }
                                },
                            )
                        }
                    }
                } else {
                    Spacer(modifier = Modifier.height(Dimens.HeaderGap))
                    UnderlineTabs(
                        tabs =
                            listOf(
                                stringResource(R.string.food_search_tab_all),
                                stringResource(R.string.food_search_tab_recent),
                                stringResource(R.string.food_search_tab_favorites),
                            ),
                        selectedIndex = selectedTab,
                        onSelect = { viewModel.selectTab(it) },
                    )

                    LaunchedEffect(allFoodsListState) {
                        snapshotFlow { allFoodsListState.layoutInfo }
                            .map { it.visibleItemsInfo.lastOrNull()?.index to it.totalItemsCount }
                            .distinctUntilChanged()
                            .collect { (lastVisible, total) ->
                                if (lastVisible != null && lastVisible >= total - 5) {
                                    viewModel.loadMoreFoods()
                                }
                            }
                    }

                    when (selectedTab) {
                        FoodSearchViewModel.TAB_RECENT -> {
                            if (recentFoods.isEmpty()) {
                                PullableEmptyState(stringResource(R.string.food_search_no_recent))
                            } else {
                                LazyColumn(contentPadding = listPadding) { foodRows(recentFoods) }
                            }
                        }

                        FoodSearchViewModel.TAB_FAVORITES -> {
                            if (favoriteFoods.isEmpty()) {
                                PullableEmptyState(stringResource(R.string.favorites_no_foods))
                            } else {
                                LazyColumn(contentPadding = listPadding) { foodRows(favoriteFoods) }
                            }
                        }

                        else -> {
                            if (allFoods.isEmpty() && !isLoadingMore) {
                                PullableEmptyState(stringResource(R.string.food_search_no_foods))
                            } else if (allFoods.isEmpty()) {
                                LedgerLoadingRow()
                            } else {
                                LazyColumn(state = allFoodsListState, contentPadding = listPadding) {
                                    foodRows(allFoods)
                                    if (isLoadingMore) {
                                        item(key = "more") { LedgerLoadingRow() }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

/** An empty state inside a scrollable, so pull-to-refresh still reaches it. */
@Composable
private fun PullableEmptyState(message: String) {
    LazyColumn(modifier = Modifier.fillMaxSize()) {
        item { Box(modifier = Modifier.fillParentMaxSize()) { EmptyState(message) } }
    }
}

/**
 * A food as a Log food picker row: name over brand and macros, the mono calories per
 * serving and, with [onQuickLog], the accent "+" that opens the log sheet. Long-press opens
 * a named menu rather than jumping straight into editing, so tap (open) and long-press
 * (manage) are both discoverable.
 */
@Composable
fun FoodListItem(
    food: Food,
    onClick: () -> Unit,
    onQuickLog: (() -> Unit)? = null,
    onEdit: (() -> Unit)? = null,
    onToggleFavorite: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    var showMenu by remember { mutableStateOf(false) }

    Box(modifier = modifier) {
        LedgerPickRow(
            name = food.name,
            meta = macroLine(food.protein, food.carbs, food.fat),
            brand = food.brand,
            calories = food.calories.formatAsInt(),
            onClick = onClick,
            onLongClick = if (onEdit != null || onToggleFavorite != null) ({ showMenu = true }) else null,
            onLongClickLabel = stringResource(R.string.food_detail_more_actions),
            onAdd = onQuickLog,
            addDescription = stringResource(R.string.food_search_quick_log),
        )

        LedgerDropdownMenu(expanded = showMenu, onDismissRequest = { showMenu = false }) {
            if (onQuickLog != null) {
                DropdownMenuItem(
                    text = { Text(stringResource(R.string.food_detail_log)) },
                    leadingIcon = { Icon(Icons.Default.Add, null) },
                    onClick = {
                        showMenu = false
                        onQuickLog()
                    },
                    colors = ledgerMenuItemColors(),
                )
            }
            if (onEdit != null) {
                DropdownMenuItem(
                    text = { Text(stringResource(R.string.food_search_edit_food)) },
                    leadingIcon = { Icon(Icons.Default.Edit, null) },
                    onClick = {
                        showMenu = false
                        onEdit()
                    },
                    colors = ledgerMenuItemColors(),
                )
            }
            if (onToggleFavorite != null) {
                DropdownMenuItem(
                    text = {
                        Text(
                            stringResource(
                                if (food.isFavorite) {
                                    R.string.food_search_remove_from_favorites
                                } else {
                                    R.string.food_search_add_to_favorites
                                },
                            ),
                        )
                    },
                    leadingIcon = {
                        Icon(if (food.isFavorite) Icons.Default.StarBorder else Icons.Default.Star, null)
                    },
                    onClick = {
                        showMenu = false
                        onToggleFavorite()
                    },
                    colors = ledgerMenuItemColors(),
                )
            }
        }
    }
}
