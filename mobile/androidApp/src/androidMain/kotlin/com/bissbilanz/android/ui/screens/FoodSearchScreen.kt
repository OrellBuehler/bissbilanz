package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.MenuBook
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.FileOpen
import androidx.compose.material.icons.filled.JoinFull
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Restaurant
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.StarBorder
import androidx.compose.material3.*
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.android.R
import com.bissbilanz.android.navigation.PendingNavigation
import com.bissbilanz.android.sync.RefreshManager
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.BulkUploadCard
import com.bissbilanz.android.ui.components.EmptyState
import com.bissbilanz.android.ui.components.FoodEditSheet
import com.bissbilanz.android.ui.components.FoodImage
import com.bissbilanz.android.ui.components.FoodPackageExportSheet
import com.bissbilanz.android.ui.components.FoodSearchSkeleton
import com.bissbilanz.android.ui.components.LedgerDropdownMenu
import com.bissbilanz.android.ui.components.LedgerFab
import com.bissbilanz.android.ui.components.LedgerSegmentedButton
import com.bissbilanz.android.ui.components.MealPickerMacros
import com.bissbilanz.android.ui.components.MealPickerSheet
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.RecipeEditSheet
import com.bissbilanz.android.ui.components.openFoodFactsSection
import com.bissbilanz.android.ui.components.rememberJsonStateSaver
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.rememberHaptic
import com.bissbilanz.android.ui.viewmodels.FoodPackageViewModel
import com.bissbilanz.android.ui.viewmodels.FoodSearchViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.model.Food
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.map
import org.koin.androidx.compose.koinViewModel
import org.koin.compose.koinInject
import kotlin.math.roundToInt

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
    val isResolvingOff by viewModel.isResolvingOff.collectAsStateWithLifecycle()
    val selectedTab by viewModel.selectedTab.collectAsStateWithLifecycle()
    val snackbarMessage by viewModel.snackbarMessage.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }
    val haptic = rememberHaptic()
    var foodToLog by rememberSaveable(stateSaver = rememberJsonStateSaver<Food>()) { mutableStateOf<Food?>(null) }
    var showCreateFoodSheet by rememberSaveable { mutableStateOf(false) }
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
                IconButton(onClick = { navController.navigate("food-duplicates") }) {
                    Icon(Icons.Default.JoinFull, stringResource(R.string.food_duplicates_title))
                }
                Box {
                    IconButton(onClick = { showMoreMenu = true }) {
                        Icon(Icons.Default.MoreVert, stringResource(R.string.food_package_more))
                    }
                    LedgerDropdownMenu(expanded = showMoreMenu, onDismissRequest = { showMoreMenu = false }) {
                        DropdownMenuItem(
                            text = { Text(stringResource(R.string.food_package_share)) },
                            leadingIcon = { Icon(Icons.Default.Share, null) },
                            onClick = {
                                showMoreMenu = false
                                packageViewModel.startExport()
                                showExportSheet = true
                            },
                        )
                        DropdownMenuItem(
                            text = { Text(stringResource(R.string.food_package_import)) },
                            leadingIcon = { Icon(Icons.Default.FileOpen, null) },
                            onClick = {
                                showMoreMenu = false
                                navController.navigate("food-package-import")
                            },
                        )
                    }
                }
            }
        },
        floatingActionButton = {
            // A menu rather than a single action: the Foods tab is the entry
            // point for creating recipes too, matching the iOS toolbar menu.
            Box {
                LedgerFab(onClick = {
                    haptic(HapticFeedbackType.LongPress)
                    showCreateMenu = true
                }) {
                    Icon(Icons.Default.Add, stringResource(R.string.food_search_create))
                }
                LedgerDropdownMenu(expanded = showCreateMenu, onDismissRequest = { showCreateMenu = false }) {
                    DropdownMenuItem(
                        text = { Text(stringResource(R.string.food_search_create_food)) },
                        leadingIcon = { Icon(Icons.Default.Restaurant, null) },
                        onClick = {
                            showCreateMenu = false
                            showCreateFoodSheet = true
                        },
                    )
                    DropdownMenuItem(
                        text = { Text(stringResource(R.string.food_search_create_recipe)) },
                        leadingIcon = { Icon(Icons.AutoMirrored.Filled.MenuBook, null) },
                        onClick = {
                            showCreateMenu = false
                            showCreateRecipeSheet = true
                        },
                    )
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
            Column(modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp)) {
                Spacer(modifier = Modifier.height(8.dp))

                SearchBar(
                    inputField = {
                        SearchBarDefaults.InputField(
                            query = query,
                            onQueryChange = { viewModel.updateQuery(it) },
                            onSearch = {},
                            expanded = false,
                            onExpandedChange = {},
                            placeholder = { Text(stringResource(R.string.food_search_placeholder)) },
                            leadingIcon = { Icon(Icons.Default.Search, stringResource(R.string.food_search_icon_desc)) },
                        )
                    },
                    expanded = false,
                    onExpandedChange = {},
                    modifier = Modifier.fillMaxWidth(),
                ) {}

                BulkUploadCard(modifier = Modifier.padding(top = 8.dp))

                if (query.length >= 2) {
                    Spacer(modifier = Modifier.height(8.dp))
                    if (isSearching && searchResults.isEmpty() && offResults.isEmpty()) {
                        FoodSearchSkeleton()
                    } else if (!isSearching && searchResults.isEmpty() && offResults.isEmpty() && !isSearchingOff) {
                        PullableEmptyState(stringResource(R.string.food_search_no_results, query))
                    } else {
                        Box(modifier = Modifier.fillMaxWidth().height(4.dp)) {
                            if (isSearching) LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                        }
                        LazyColumn(state = searchListState, contentPadding = PaddingValues(top = 4.dp, bottom = Dimens.FabClearance)) {
                            items(searchResults, key = { it.id }) { food ->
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
                            // An Open Food Facts hit is copied into the user's database on
                            // tap and then opened like any own food, mirroring the scanner.
                            openFoodFactsSection(
                                products = offResults,
                                isLoading = isSearchingOff,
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
                    Spacer(modifier = Modifier.height(8.dp))
                    val tabLabels =
                        listOf(
                            stringResource(R.string.food_search_tab_all),
                            stringResource(R.string.food_search_tab_recent),
                            stringResource(R.string.food_search_tab_favorites),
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

                    Spacer(modifier = Modifier.height(8.dp))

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

                    val foodItems: LazyListScope.(List<Food>) -> Unit = { foods ->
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

                    when (selectedTab) {
                        FoodSearchViewModel.TAB_RECENT -> {
                            if (recentFoods.isEmpty()) {
                                PullableEmptyState(stringResource(R.string.food_search_no_recent))
                            } else {
                                LazyColumn(contentPadding = PaddingValues(top = 8.dp, bottom = Dimens.FabClearance)) {
                                    foodItems(recentFoods)
                                }
                            }
                        }
                        FoodSearchViewModel.TAB_FAVORITES -> {
                            if (favoriteFoods.isEmpty()) {
                                PullableEmptyState(stringResource(R.string.favorites_no_foods))
                            } else {
                                LazyColumn(contentPadding = PaddingValues(top = 8.dp, bottom = Dimens.FabClearance)) {
                                    foodItems(favoriteFoods)
                                }
                            }
                        }
                        else -> {
                            if (allFoods.isEmpty() && !isLoadingMore) {
                                PullableEmptyState(stringResource(R.string.food_search_no_foods))
                            } else {
                                LazyColumn(
                                    state = allFoodsListState,
                                    contentPadding = PaddingValues(top = 8.dp, bottom = Dimens.FabClearance),
                                ) {
                                    foodItems(allFoods)
                                    if (isLoadingMore) {
                                        item {
                                            Box(
                                                modifier = Modifier.fillMaxWidth().padding(16.dp),
                                                contentAlignment = Alignment.Center,
                                            ) {
                                                CircularProgressIndicator(modifier = Modifier.size(24.dp))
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
    }
}

/** An empty state inside a scrollable, so pull-to-refresh still reaches it. */
@Composable
private fun PullableEmptyState(message: String) {
    LazyColumn(modifier = Modifier.fillMaxSize()) {
        item { Box(modifier = Modifier.fillParentMaxSize()) { EmptyState(message) } }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun FoodListItem(
    food: Food,
    onClick: () -> Unit,
    onQuickLog: (() -> Unit)? = null,
    onEdit: (() -> Unit)? = null,
    onToggleFavorite: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    // Long-press opens a named menu rather than jumping straight into editing,
    // so tap (log) and long-press (manage) are both discoverable.
    var showMenu by remember { mutableStateOf(false) }

    Box(modifier = modifier) {
        ListItem(
            headlineContent = { Text(food.name, maxLines = 1, overflow = TextOverflow.Ellipsis) },
            leadingContent =
                food.imageUrl?.let { url ->
                    {
                        FoodImage(
                            imageUrl = url,
                            contentDescription = food.name,
                            modifier =
                                Modifier
                                    .size(Dimens.ThumbList)
                                    .clip(MaterialTheme.shapes.small),
                        )
                    }
                },
            supportingContent = {
                Column {
                    Text(
                        stringResource(
                            R.string.food_search_item_summary,
                            food.calories.roundToInt(),
                            stringResource(R.string.macro_chip_protein),
                            food.protein.roundToInt(),
                            stringResource(R.string.macro_chip_carbs),
                            food.carbs.roundToInt(),
                            stringResource(R.string.macro_chip_fat),
                            food.fat.roundToInt(),
                        ),
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    food.brand?.let {
                        Text(
                            it,
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            },
            trailingContent = {
                if (onQuickLog != null) {
                    IconButton(onClick = onQuickLog) {
                        Icon(Icons.Default.Add, stringResource(R.string.food_search_quick_log), tint = MaterialTheme.colorScheme.primary)
                    }
                }
            },
            modifier =
                Modifier.fillMaxWidth().combinedClickable(
                    onClick = onClick,
                    onLongClick =
                        if (onEdit != null || onToggleFavorite != null) {
                            { showMenu = true }
                        } else {
                            null
                        },
                ),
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
                )
            }
        }
    }
}
