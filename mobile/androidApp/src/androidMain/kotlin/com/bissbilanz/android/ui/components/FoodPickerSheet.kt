package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.FoodSearchViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.model.Food
import com.bissbilanz.util.formatAsInt
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import org.koin.androidx.compose.koinViewModel

private const val PICKER_VIEW_MODEL_KEY = "food-picker"

/**
 * The one place a food is picked: a full-height sheet with All / Recent / Favorites
 * tabs over the same search data the Foods tab uses. [excludeIds] and [foodFilter]
 * narrow what can be chosen (a merge cannot keep the food being merged away; a food
 * package mapping needs a compatible unit). [allowOpenFoodFacts] adds Swiss Food
 * Composition Database and Open Food Facts hits to the search; picking one first copies
 * it into the user's own foods.
 * The caller closes the sheet from [onFoodSelected].
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FoodPickerSheet(
    title: String,
    onDismiss: () -> Unit,
    onFoodSelected: (Food) -> Unit,
    excludeIds: Set<String> = emptySet(),
    foodFilter: (Food) -> Boolean = { true },
    allowOpenFoodFacts: Boolean = true,
    initialQuery: String = "",
    hint: String? = null,
) {
    val viewModel: FoodSearchViewModel = koinViewModel(key = PICKER_VIEW_MODEL_KEY)
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val snackbarHostState = remember { SnackbarHostState() }

    val query by viewModel.query.collectAsStateWithLifecycle()
    val selectedTab by viewModel.selectedTab.collectAsStateWithLifecycle()
    val allFoods by viewModel.allFoods.collectAsStateWithLifecycle()
    val recentFoods by viewModel.recentFoods.collectAsStateWithLifecycle()
    val favoriteFoods by viewModel.favoriteFoods.collectAsStateWithLifecycle()
    val searchResults by viewModel.searchResults.collectAsStateWithLifecycle()
    val isSearching by viewModel.isSearching.collectAsStateWithLifecycle()
    val isLoadingMore by viewModel.isLoadingMore.collectAsStateWithLifecycle()
    val offResults by viewModel.offResults.collectAsStateWithLifecycle()
    val isSearchingOff by viewModel.isSearchingOff.collectAsStateWithLifecycle()
    val offUnavailable by viewModel.offUnavailable.collectAsStateWithLifecycle()
    val isResolvingOff by viewModel.isResolvingOff.collectAsStateWithLifecycle()
    val swissResults by viewModel.swissResults.collectAsStateWithLifecycle()
    val isSearchingSwiss by viewModel.isSearchingSwiss.collectAsStateWithLifecycle()
    val resolvingSwissId by viewModel.resolvingSwissId.collectAsStateWithLifecycle()
    val snackbarMessage by viewModel.snackbarMessage.collectAsStateWithLifecycle()

    LaunchedEffect(Unit) {
        viewModel.openFoodFactsFallback = allowOpenFoodFacts
        viewModel.hitsOnAllTabOnly = true
        viewModel.resetSearch()
        if (initialQuery.isNotBlank()) viewModel.updateQuery(initialQuery)
    }

    UiMessageSnackbar(snackbarMessage, snackbarHostState, viewModel::clearSnackbar)

    val screenHeight = LocalConfiguration.current.screenHeightDp.dp
    val searching = isSearchQuery(query)
    val onAllTab = selectedTab == FoodSearchViewModel.TAB_ALL
    val shown =
        when (selectedTab) {
            FoodSearchViewModel.TAB_RECENT -> recentFoods.matchingQuery(query)
            FoodSearchViewModel.TAB_FAVORITES -> favoriteFoods.matchingQuery(query)
            else -> if (searching) searchResults else allFoods
        }.pickable(excludeIds, foodFilter)
    val showExternal = allowOpenFoodFacts && searching && onAllTab
    val loading = onAllTab && (if (searching) isSearching else isLoadingMore)

    val listState = rememberLazyListState()
    LaunchedEffect(listState, onAllTab, searching) {
        if (!onAllTab || searching) return@LaunchedEffect
        snapshotFlow { listState.layoutInfo }
            .map { it.visibleItemsInfo.lastOrNull()?.index to it.totalItemsCount }
            .distinctUntilChanged()
            .collect { (lastVisible, total) ->
                if (lastVisible != null && lastVisible >= total - 5) viewModel.loadMoreFoods()
            }
    }

    LedgerBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState) {
        Box(modifier = Modifier.height(screenHeight * 0.92f)) {
            Column(
                modifier =
                    Modifier
                        .fillMaxSize()
                        .padding(horizontal = Dimens.ScreenPadding)
                        .padding(top = 20.dp)
                        .imePadding(),
            ) {
                LedgerSheetHeader(title = title, onClose = onDismiss)
                Spacer(modifier = Modifier.height(Dimens.HeaderGap))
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
                hint?.let { FormNote(it, modifier = Modifier.padding(top = 8.dp)) }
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

                val offVisible = isSearchingOff || offUnavailable || offResults.isNotEmpty()
                val externalVisible = showExternal && (isSearchingSwiss || swissResults.isNotEmpty() || offVisible)
                when {
                    shown.isEmpty() && loading -> LedgerLoadingRow()
                    shown.isEmpty() && !externalVisible ->
                        EmptyState(
                            when {
                                searching -> stringResource(R.string.food_search_no_results, query.trim())
                                selectedTab == FoodSearchViewModel.TAB_RECENT -> stringResource(R.string.food_search_no_recent)
                                selectedTab == FoodSearchViewModel.TAB_FAVORITES -> stringResource(R.string.favorites_no_foods)
                                else -> stringResource(R.string.food_search_no_foods)
                            },
                        )
                    else ->
                        LazyColumn(
                            state = listState,
                            modifier = Modifier.fillMaxWidth(),
                            contentPadding = PaddingValues(bottom = Dimens.ScreenPadding),
                        ) {
                            items(shown, key = { it.id }) { food ->
                                // The whole row adds the food, so the "+" is a mark rather than a button.
                                LedgerPickRow(
                                    name = food.name,
                                    brand = food.brand,
                                    meta = macroLine(food.protein, food.carbs, food.fat),
                                    calories = food.calories.formatAsInt(),
                                    onClick = { onFoodSelected(food) },
                                    trailing = { PickRowAddMark() },
                                )
                            }
                            if (showExternal) {
                                swissFoodsSection(swissResults, isSearchingSwiss) { product ->
                                    SwissFoodListItem(
                                        product = product,
                                        onClick = { viewModel.selectSwissProduct(product, onFoodSelected) },
                                        enabled = resolvingSwissId == null,
                                        busy = resolvingSwissId == product.id,
                                        trailing = { PickRowAddMark() },
                                    )
                                }
                                openFoodFactsSection(
                                    products = offResults,
                                    isLoading = isSearchingOff,
                                    unavailable = offUnavailable,
                                    enabled = !isResolvingOff,
                                    onSelect = { product -> viewModel.selectOffProduct(product, onFoodSelected) },
                                )
                            }
                        }
                }
            }
            AppSnackbarHost(snackbarHostState, modifier = Modifier.align(Alignment.BottomCenter))
        }
    }
}
