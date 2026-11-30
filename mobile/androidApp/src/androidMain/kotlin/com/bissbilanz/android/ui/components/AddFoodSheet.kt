package com.bissbilanz.android.ui.components

import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.CalendarToday
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.bissbilanz.android.BuildConfig
import com.bissbilanz.android.R
import com.bissbilanz.android.StoreScreenshots
import com.bissbilanz.android.tips.AnchoredTip
import com.bissbilanz.android.tips.HelpSlugs
import com.bissbilanz.android.tips.TipIds
import com.bissbilanz.android.tips.TipStore
import com.bissbilanz.android.ui.screens.ExtendedNutrientSections
import com.bissbilanz.android.ui.theme.CaloriesBlue
import com.bissbilanz.android.ui.theme.CarbsOrange
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.FatYellow
import com.bissbilanz.android.ui.theme.FiberGreen
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.ProteinRed
import com.bissbilanz.android.ui.viewmodels.AddFoodViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.android.util.dayLabel
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.api.generated.model.OpenFoodFactsProduct
import com.bissbilanz.model.Food
import com.bissbilanz.model.Recipe
import com.bissbilanz.util.formatAsInt
import com.bissbilanz.util.mealTypes
import com.bissbilanz.util.toLocalizedDoubleOrNull
import com.bissbilanz.util.toNutrientDoubles
import kotlinx.datetime.LocalDate
import kotlinx.datetime.TimeZone
import kotlinx.datetime.toLocalDateTime
import kotlinx.datetime.todayIn
import org.koin.androidx.compose.koinViewModel
import org.koin.compose.koinInject
import kotlin.math.roundToInt
import kotlin.time.Clock
import kotlin.time.Instant

private const val TAB_RECENT = 0
private const val TAB_FAVORITES = 1
private const val TAB_ALL = 2
private const val TAB_RECIPES = 3
private const val TAB_QUICK = 4
private const val SERVING_STEP = 0.5

/**
 * Log food: a header (the meal it logs to, the day, Close), a search field beside the barcode
 * scanner, underline tabs (Recent, Favorites, All foods, Recipes, Quick) and the picker list.
 * Tapping a row expands it in place with a serving stepper and an add button; the "+" on a row
 * adds one serving directly. The sheet stays open after logging so several things can be
 * logged in a row, and each expanded row says what it leaves of the day's calories.
 *
 * [onScanBarcode], [onDescribeMeal] and [onAskAssistant] are the other ways to log; each is
 * offered when given.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AddFoodSheet(
    mealType: String,
    date: String,
    onDismiss: () -> Unit,
    onLogged: () -> Unit = {},
    onScanBarcode: (() -> Unit)? = null,
    onDescribeMeal: (() -> Unit)? = null,
    onAskAssistant: (() -> Unit)? = null,
) {
    val viewModel: AddFoodViewModel = koinViewModel()
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    // Cleared when the sheet leaves, so the next opening starts empty on its first frame;
    // a rotation recreates the sheet and keeps the search.
    val activity = LocalActivity.current
    DisposableEffect(viewModel) {
        onDispose {
            if (activity?.isChangingConfigurations != true) viewModel.reset()
        }
    }

    // Debug-only: the store screenshot run types a search without needing a keyboard.
    if (BuildConfig.DEBUG) {
        val screenshotQuery by StoreScreenshots.searchQuery.collectAsStateWithLifecycle()
        LaunchedEffect(screenshotQuery) {
            screenshotQuery?.let {
                viewModel.updateQuery(it)
                StoreScreenshots.consumeSearchQuery()
            }
        }
    }

    val query by viewModel.query.collectAsStateWithLifecycle()
    val snackbarMessage by viewModel.snackbarMessage.collectAsStateWithLifecycle()
    val caloriesLeft by viewModel.caloriesLeft.collectAsStateWithLifecycle()

    var selectedTab by rememberSaveable { mutableIntStateOf(TAB_RECENT) }
    // Typing searches everything: from Recent or Favorites the list switches to All foods.
    LaunchedEffect(query) {
        if (query.length >= 2 && (selectedTab == TAB_RECENT || selectedTab == TAB_FAVORITES)) selectedTab = TAB_ALL
    }

    // The caller's day is only the starting point; the sheet can backdate.
    var logDate by rememberSaveable(date) { mutableStateOf(date) }
    var showDatePicker by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(logDate) { viewModel.showDay(logDate) }

    val nowLocal = remember { Clock.System.now().toLocalDateTime(TimeZone.currentSystemDefault()) }
    var eatenHour by rememberSaveable { mutableIntStateOf(nowLocal.hour) }
    var eatenMinute by rememberSaveable { mutableIntStateOf(nowLocal.minute) }

    // The caller's meal is only the default: the user may be logging something else.
    var selectedMeal by rememberSaveable(mealType) { mutableStateOf(mealType) }
    var expandedKey by rememberSaveable { mutableStateOf<String?>(null) }

    val snackbarHostState = remember { SnackbarHostState() }
    UiMessageSnackbar(snackbarMessage, snackbarHostState, viewModel::clearSnackbar)

    val log =
        LogActions(
            food = { food, servings ->
                viewModel.logFood(food, selectedMeal, servings, logDate, buildEatenAt(logDate, eatenHour, eatenMinute)) {
                    expandedKey = null
                    onLogged()
                }
            },
            recipe = { recipe, servings ->
                viewModel.logRecipe(recipe, selectedMeal, servings, logDate, buildEatenAt(logDate, eatenHour, eatenMinute)) {
                    expandedKey = null
                    onLogged()
                }
            },
        )

    if (showDatePicker) {
        LogDatePicker(logDate, onPicked = { logDate = it }, onDismiss = { showDatePicker = false })
    }

    val screenHeight = LocalConfiguration.current.screenHeightDp.dp

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        dragHandle = null,
        containerColor = Ledger.colors.ground,
    ) {
        Box(modifier = Modifier.height(screenHeight * 0.92f)) {
            Column(
                modifier =
                    Modifier
                        .fillMaxHeight()
                        .padding(horizontal = Dimens.ScreenPadding)
                        .padding(top = 20.dp)
                        .imePadding(),
            ) {
                LogFoodHeader(
                    meal = selectedMeal,
                    extraMeal = mealType,
                    logDate = logDate,
                    onMeal = { selectedMeal = it },
                    onPickDate = { showDatePicker = true },
                    onClose = onDismiss,
                    onDescribeMeal = onDescribeMeal,
                    onAskAssistant = onAskAssistant,
                )
                Spacer(Modifier.height(Dimens.HeaderGap))
                SearchRow(
                    query = query,
                    onQuery = viewModel::updateQuery,
                    onScanBarcode = onScanBarcode,
                    placeholder =
                        stringResource(
                            if (selectedTab == TAB_RECIPES) R.string.recipe_list_search_placeholder else R.string.food_search_placeholder,
                        ),
                )
                Spacer(Modifier.height(Dimens.HeaderGap))
                UnderlineTabs(
                    tabs =
                        listOf(
                            stringResource(R.string.food_search_tab_recent),
                            stringResource(R.string.favorites_title),
                            stringResource(R.string.log_food_tab_all),
                            stringResource(R.string.recipe_list_title),
                            stringResource(R.string.add_food_tab_quick),
                        ),
                    selectedIndex = selectedTab,
                    onSelect = {
                        selectedTab = it
                        expandedKey = null
                    },
                )
                Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                    val picker =
                        PickerState(
                            expandedKey = expandedKey,
                            onExpand = { key -> expandedKey = if (expandedKey == key) null else key },
                            caloriesLeft = caloriesLeft,
                            eatenHour = eatenHour,
                            eatenMinute = eatenMinute,
                            onEatenTime = { h, m ->
                                eatenHour = h
                                eatenMinute = m
                            },
                            log = log,
                        )
                    when (selectedTab) {
                        TAB_RECENT -> RecentList(viewModel, picker)
                        TAB_FAVORITES -> FavoritesList(viewModel, picker)
                        TAB_ALL -> AllFoodsList(viewModel, query, picker)
                        TAB_RECIPES -> RecipesList(viewModel, query, picker)
                        TAB_QUICK -> QuickEntry(viewModel, selectedMeal, logDate, onLogged)
                    }
                }
            }
            AppSnackbarHost(snackbarHostState, modifier = Modifier.align(Alignment.BottomCenter))
        }
    }
}

/** What logging a food or recipe from a row does, set up once by the sheet. */
private class LogActions(
    val food: (Food, Double) -> Unit,
    val recipe: (Recipe, Double) -> Unit,
)

/** The state every picker list shares: which row is open, the eaten time, the day's balance. */
private class PickerState(
    val expandedKey: String?,
    val onExpand: (String) -> Unit,
    val caloriesLeft: Double?,
    val eatenHour: Int,
    val eatenMinute: Int,
    val onEatenTime: (Int, Int) -> Unit,
    val log: LogActions,
)

@Composable
private fun LogFoodHeader(
    meal: String,
    extraMeal: String,
    logDate: String,
    onMeal: (String) -> Unit,
    onPickDate: () -> Unit,
    onClose: () -> Unit,
    onDescribeMeal: (() -> Unit)?,
    onAskAssistant: (() -> Unit)?,
) {
    var showMeals by remember { mutableStateOf(false) }
    var showMore by remember { mutableStateOf(false) }
    val today = Clock.System.todayIn(TimeZone.currentSystemDefault())
    val day = runCatching { LocalDate.parse(logDate) }.getOrNull()
    val logTo = stringResource(R.string.log_food_log_to)
    val eyebrow = if (day == null || day == today) logTo else "$logTo · ${dayLabel(day)}"
    ScreenHeader(
        title = mealTypeDisplayName(meal),
        eyebrow = eyebrow,
        titleContent = {
            Box {
                Row(
                    modifier =
                        Modifier
                            .heightIn(min = 32.dp)
                            .clip(RoundedCornerShape(Dimens.ControlRadius))
                            .clickable(role = Role.DropdownList, onClickLabel = stringResource(R.string.log_food_pick_meal)) {
                                showMeals =
                                    true
                            },
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text(
                        mealTypeDisplayName(meal),
                        style = Ledger.type.title,
                        color = Ledger.colors.ink,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false),
                    )
                    Icon(
                        Icons.Default.KeyboardArrowDown,
                        contentDescription = null,
                        tint = Ledger.colors.ink,
                        modifier = Modifier.size(20.dp),
                    )
                }
                LedgerDropdownMenu(expanded = showMeals, onDismissRequest = { showMeals = false }) {
                    (mealTypes + extraMeal).distinctBy { it.lowercase() }.forEach { option ->
                        DropdownMenuItem(
                            text = { Text(mealTypeDisplayName(option)) },
                            onClick = {
                                showMeals = false
                                onMeal(option)
                            },
                            colors = ledgerMenuItemColors(),
                        )
                    }
                }
            }
        },
    ) {
        HeaderIconAction(Icons.Default.CalendarToday, stringResource(R.string.log_food_pick_date), onPickDate)
        if (onDescribeMeal != null || onAskAssistant != null) {
            Box {
                HeaderIconAction(Icons.Default.MoreVert, stringResource(R.string.log_food_more_actions), { showMore = true })
                LedgerDropdownMenu(expanded = showMore, onDismissRequest = { showMore = false }) {
                    onDescribeMeal?.let { action ->
                        DropdownMenuItem(
                            text = { Text(stringResource(R.string.ai_task_title)) },
                            onClick = {
                                showMore = false
                                action()
                            },
                            colors = ledgerMenuItemColors(),
                        )
                    }
                    onAskAssistant?.let { action ->
                        DropdownMenuItem(
                            text = { Text(stringResource(R.string.chat_ask)) },
                            onClick = {
                                showMore = false
                                action()
                            },
                            colors = ledgerMenuItemColors(),
                        )
                    }
                }
            }
        }
        HeaderTextAction(stringResource(R.string.action_close), onClose, dismiss = true)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SearchRow(
    query: String,
    onQuery: (String) -> Unit,
    onScanBarcode: (() -> Unit)?,
    placeholder: String,
) {
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
        LedgerSearchField(
            value = query,
            onValueChange = onQuery,
            placeholder = placeholder,
            leadingIcon = Icons.Default.Search,
            modifier = Modifier.weight(1f),
        )
        if (onScanBarcode != null) {
            val tipStore: TipStore = koinInject()
            val dismissed by tipStore.dismissedIds.collectAsStateWithLifecycle()
            AnchoredTip(
                tipId = TipIds.SCANNING,
                title = stringResource(R.string.tip_scanning_title),
                text = stringResource(R.string.tip_scanning_text),
                helpSlug = HelpSlugs.SCANNING,
                // After the first-run layout tip, so two tips never show at once.
                eligible = TipIds.DASHBOARD_LAYOUT in dismissed,
            ) {
                IconButton(
                    onClick = onScanBarcode,
                    modifier =
                        Modifier
                            .size(Dimens.FieldHeight)
                            .clip(RoundedCornerShape(Dimens.ControlRadius))
                            .background(Ledger.colors.ink),
                ) {
                    Icon(Icons.Default.QrCodeScanner, stringResource(R.string.log_food_scan), tint = Ledger.colors.onInk)
                }
            }
        }
    }
}

@Composable
private fun RecentList(
    viewModel: AddFoodViewModel,
    picker: PickerState,
) {
    val recentFoods by viewModel.recentFoods.collectAsStateWithLifecycle()
    if (recentFoods.isEmpty()) {
        EmptyState(stringResource(R.string.food_search_no_recent))
        return
    }
    LazyColumn(modifier = Modifier.fillMaxHeight()) {
        foodRows(recentFoods, picker, keyPrefix = "recent")
    }
}

@Composable
private fun FavoritesList(
    viewModel: AddFoodViewModel,
    picker: PickerState,
) {
    val favoriteFoods by viewModel.favoriteFoods.collectAsStateWithLifecycle()
    val favoriteRecipes by viewModel.favoriteRecipes.collectAsStateWithLifecycle()
    if (favoriteFoods.isEmpty() && favoriteRecipes.isEmpty()) {
        EmptyState(stringResource(R.string.add_food_no_favorites))
        return
    }
    LazyColumn(modifier = Modifier.fillMaxHeight()) {
        foodRows(favoriteFoods, picker, keyPrefix = "fav")
        recipeRows(favoriteRecipes, picker, keyPrefix = "fav")
    }
}

@Composable
private fun AllFoodsList(
    viewModel: AddFoodViewModel,
    query: String,
    picker: PickerState,
) {
    if (query.length >= 2) {
        SearchResults(viewModel, query, picker)
        return
    }
    val allFoods by viewModel.allFoods.collectAsStateWithLifecycle()
    val canLoadMore by viewModel.canLoadMoreFoods.collectAsStateWithLifecycle()
    LaunchedEffect(Unit) { if (viewModel.allFoods.value == null) viewModel.loadMoreFoods() }
    val foods = allFoods
    when {
        foods == null -> {
            LoadingRow()
        }

        foods.isEmpty() -> {
            EmptyState(stringResource(R.string.food_search_no_results, ""))
        }

        else -> {
            val listState = rememberLazyListState()
            // The next page loads as the end of the list comes into view.
            LaunchedEffect(listState, foods.size, canLoadMore) {
                snapshotFlow {
                    listState.layoutInfo.visibleItemsInfo
                        .lastOrNull()
                        ?.index ?: 0
                }.collect { last -> if (canLoadMore && last >= foods.size - 5) viewModel.loadMoreFoods() }
            }
            LazyColumn(state = listState, modifier = Modifier.fillMaxHeight()) {
                foodRows(foods, picker, keyPrefix = "all")
                if (canLoadMore) item(key = "more") { LoadingRow() }
            }
        }
    }
}

@Composable
private fun SearchResults(
    viewModel: AddFoodViewModel,
    query: String,
    picker: PickerState,
) {
    val searchResults by viewModel.searchResults.collectAsStateWithLifecycle()
    val recipeResults by viewModel.recipeResults.collectAsStateWithLifecycle()
    val isSearching by viewModel.isSearching.collectAsStateWithLifecycle()
    val offResults by viewModel.offResults.collectAsStateWithLifecycle()
    val isSearchingOff by viewModel.isSearchingOff.collectAsStateWithLifecycle()
    val isResolvingOff by viewModel.isResolvingOff.collectAsStateWithLifecycle()
    val listState = rememberLazyListState()
    // A fresh result set starts at its top.
    LaunchedEffect(isSearching) {
        if (!isSearching) listState.scrollToItem(0)
    }
    val hasResults = searchResults.isNotEmpty() || recipeResults.isNotEmpty() || offResults.isNotEmpty()
    when {
        isSearching && !hasResults -> {
            LoadingRow()
        }

        !isSearching && !hasResults && !isSearchingOff -> {
            EmptyState(stringResource(R.string.food_search_no_results, query))
        }

        else -> {
            Column {
                Box(modifier = Modifier.fillMaxWidth().height(2.dp)) {
                    if (isSearching) LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                }
                LazyColumn(state = listState, modifier = Modifier.fillMaxHeight()) {
                    foodRows(searchResults, picker, keyPrefix = "search")
                    if (recipeResults.isNotEmpty()) {
                        item(key = "recipes-header") {
                            SectionHeader(stringResource(R.string.recipe_list_title), modifier = Modifier.padding(top = 18.dp))
                        }
                        recipeRows(recipeResults, picker, keyPrefix = "search")
                    }
                    openFoodFactsSection(
                        products = offResults,
                        isLoading = isSearchingOff,
                        enabled = !isResolvingOff,
                        onSelect = { product: OpenFoodFactsProduct ->
                            viewModel.selectOffProduct(product) { food -> picker.onExpand("food:${food.id}") }
                        },
                    )
                }
            }
        }
    }
}

@Composable
private fun RecipesList(
    viewModel: AddFoodViewModel,
    query: String,
    picker: PickerState,
) {
    val recipes by viewModel.allRecipes.collectAsStateWithLifecycle()
    if (recipes.isEmpty()) {
        EmptyState(stringResource(R.string.add_food_no_recipes))
        return
    }
    // Name matches first, then recipes carrying the query as a label.
    val visible by produceState(recipes, recipes, query) {
        value = if (query.isBlank()) recipes else viewModel.searchRecipes(query)
    }
    if (visible.isEmpty()) {
        EmptyState(stringResource(R.string.recipe_list_no_results))
        return
    }
    LazyColumn(modifier = Modifier.fillMaxHeight()) {
        recipeRows(visible, picker, keyPrefix = "recipes")
    }
}

@Composable
private fun LoadingRow() {
    Box(modifier = Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
        CircularProgressIndicator(modifier = Modifier.size(22.dp), strokeWidth = 2.dp)
    }
}

private fun LazyListScope.foodRows(
    foods: List<Food>,
    picker: PickerState,
    keyPrefix: String,
) {
    items(foods, key = { "$keyPrefix-food-${it.id}" }) { food ->
        val key = "food:${food.id}"
        if (picker.expandedKey == key) {
            val serving = servingLabel(food.servingSize, unitLabel(food.servingUnit.value))
            ExpandedPick(
                name = food.name,
                detail = listOfNotNull(food.brand?.takeIf { it.isNotBlank() }, serving).joinToString(" · "),
                perServing = PickMacros(food.calories, food.protein, food.carbs, food.fat),
                amountFor = { servings -> servingLabel(food.servingSize * servings, unitLabel(food.servingUnit.value)) },
                picker = picker,
                onAdd = { servings -> picker.log.food(food, servings) },
                nutrients = { servings -> ExtendedNutrientSections(food = food, visibleNutrients = null, servings = servings) },
            )
        } else {
            PickRow(
                name = food.name,
                macros = PickMacros(food.calories, food.protein, food.carbs, food.fat),
                onClick = { picker.onExpand(key) },
                onAddOne = { picker.log.food(food, 1.0) },
            )
        }
    }
}

private fun LazyListScope.recipeRows(
    recipes: List<Recipe>,
    picker: PickerState,
    keyPrefix: String,
) {
    items(recipes, key = { "$keyPrefix-recipe-${it.id}" }) { recipe ->
        val key = "recipe:${recipe.id}"
        if (picker.expandedKey == key) {
            ExpandedPick(
                name = recipe.name,
                detail =
                    stringResource(
                        R.string.recipe_list_item_summary,
                        formatLocalizedNumber(recipe.totalServings, 2),
                        recipe.ingredients.size,
                    ),
                perServing = PickMacros(recipe.calories, recipe.protein, recipe.carbs, recipe.fat),
                amountFor = { servings -> "${formatLocalizedNumber(servings, 2)} ×" },
                picker = picker,
                onAdd = { servings -> picker.log.recipe(recipe, servings) },
                nutrients = null,
            )
        } else {
            PickRow(
                name = recipe.name,
                macros = PickMacros(recipe.calories, recipe.protein, recipe.carbs, recipe.fat),
                onClick = { picker.onExpand(key) },
                onAddOne = { picker.log.recipe(recipe, 1.0) },
            )
        }
    }
}

/** Per-serving calories and macros of a pickable food or recipe. */
private data class PickMacros(
    val calories: Double,
    val protein: Double,
    val carbs: Double,
    val fat: Double,
) {
    fun times(servings: Double) = PickMacros(calories * servings, protein * servings, carbs * servings, fat * servings)
}

/** "P 34 · C 0 · F 2" with the localised macro letters. */
@Composable
private fun macroMeta(macros: PickMacros): String {
    val p = stringResource(R.string.macro_chip_protein)
    val c = stringResource(R.string.macro_chip_carbs)
    val f = stringResource(R.string.macro_chip_fat)
    return "$p ${macros.protein.roundToInt()} · $c ${macros.carbs.roundToInt()} · $f ${macros.fat.roundToInt()}"
}

/** A whole number with a real minus sign, as Ledger sets negative figures. */
internal fun Double.signedKcal(): String = formatAsInt().replace("-", "−")

/** A picker row: name over the macro line, mono calories, an accent "+" that adds one serving. */
@Composable
private fun PickRow(
    name: String,
    macros: PickMacros,
    onClick: () -> Unit,
    onAddOne: () -> Unit,
) {
    Column {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = Dimens.PickerRowHeight)
                    .clickable(onClick = onClick),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Column(modifier = Modifier.weight(1f).padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(name, style = Ledger.type.body, color = Ledger.colors.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Text(macroMeta(macros), style = Ledger.type.meta, color = Ledger.colors.secondary, maxLines = 1)
            }
            Text(macros.calories.formatAsInt(), style = Ledger.type.rowValueLarge, color = Ledger.colors.ink, maxLines = 1)
            IconButton(onClick = onAddOne, modifier = Modifier.size(Dimens.TouchTarget)) {
                Icon(
                    Icons.Default.Add,
                    contentDescription = stringResource(R.string.log_food_add_one, name),
                    tint = Ledger.colors.accent,
                    modifier = Modifier.size(22.dp),
                )
            }
        }
        HairlineRule()
    }
}

/**
 * The tapped row, raised: name and detail, the calorie figure for the chosen amount in accent,
 * the serving stepper beside "Add 225 g", then the macros and what the entry leaves of the day.
 */
@Composable
private fun ExpandedPick(
    name: String,
    detail: String,
    perServing: PickMacros,
    amountFor: (Double) -> String,
    picker: PickerState,
    onAdd: (Double) -> Unit,
    nutrients: (@Composable (Double) -> Unit)?,
) {
    var servingsText by rememberSaveable(name) { mutableStateOf(formatLocalizedNumber(1.0, 2)) }
    var showNutrients by rememberSaveable(name) { mutableStateOf(false) }
    var showTimePicker by remember { mutableStateOf(false) }
    val servings = servingsText.toLocalizedDoubleOrNull()?.takeIf { it > 0 }
    val total = perServing.times(servings ?: 1.0)

    if (showTimePicker) {
        EatenTimeDialog(picker.eatenHour, picker.eatenMinute, onPicked = picker.onEatenTime, onDismiss = { showTimePicker = false })
    }

    Column(modifier = Modifier.padding(vertical = 6.dp)) {
        ExpandedBlock {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Text(name, style = Ledger.type.bodyStrong, color = Ledger.colors.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text(detail, style = Ledger.type.label, color = Ledger.colors.secondary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Text(total.calories.formatAsInt(), style = Ledger.type.emphasis, color = Ledger.colors.accent, maxLines = 1)
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Stepper(
                    value = servingsText,
                    onValueChange = { servingsText = it },
                    suffix = " ×",
                    onDecrement = {
                        val next = ((servings ?: 1.0) - SERVING_STEP).coerceAtLeast(SERVING_STEP)
                        servingsText = formatLocalizedNumber(next, 2)
                    },
                    onIncrement = { servingsText = formatLocalizedNumber((servings ?: 0.0) + SERVING_STEP, 2) },
                    decrementEnabled = (servings ?: 0.0) > SERVING_STEP,
                    decrementDescription = stringResource(R.string.log_food_less),
                    incrementDescription = stringResource(R.string.log_food_more),
                    valueMinWidth = 70.dp,
                )
                PrimaryButton(
                    text = stringResource(R.string.log_food_add_amount, amountFor(servings ?: 1.0)),
                    onClick = { servings?.let(onAdd) },
                    enabled = servings != null,
                    modifier = Modifier.weight(1f),
                )
            }
            val left = picker.caloriesLeft?.let { (it - total.calories).signedKcal() }
            Text(
                listOfNotNull(macroMeta(total), left?.let { stringResource(R.string.log_food_leaves, it) }).joinToString(" · "),
                style = Ledger.type.meta,
                color = Ledger.colors.secondary,
            )
            Row {
                QuietAction(stringResource(R.string.log_food_eaten_at, formatTimeOfDay(picker.eatenHour, picker.eatenMinute))) {
                    showTimePicker = true
                }
                if (nutrients != null) {
                    QuietAction(stringResource(R.string.log_food_show_nutrients)) { showNutrients = !showNutrients }
                }
            }
            if (showNutrients && nutrients != null) {
                Column { nutrients(servings ?: 1.0) }
            }
        }
    }
}

/** A small secondary text action inside the expanded row. */
@Composable
private fun QuietAction(
    text: String,
    onClick: () -> Unit,
) {
    TextButton(
        onClick = onClick,
        shape = RoundedCornerShape(Dimens.ControlRadius),
        contentPadding = PaddingValues(horizontal = 0.dp, vertical = 0.dp),
        modifier = Modifier.heightIn(min = 32.dp).padding(end = 16.dp),
    ) {
        Text(text, style = Ledger.type.labelMedium, color = Ledger.colors.secondary, maxLines = 1)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun EatenTimeDialog(
    hour: Int,
    minute: Int,
    onPicked: (Int, Int) -> Unit,
    onDismiss: () -> Unit,
) {
    val timeState = rememberTimePickerState(initialHour = hour, initialMinute = minute)
    AlertDialog(
        onDismissRequest = onDismiss,
        confirmButton = {
            TextButton(onClick = {
                onPicked(timeState.hour, timeState.minute)
                onDismiss()
            }) { Text(stringResource(R.string.dialog_ok)) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.dialog_cancel)) } },
        text = {
            Box(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { TimePicker(state = timeState) }
        },
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun LogDatePicker(
    logDate: String,
    onPicked: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    val initialMillis =
        runCatching { LocalDate.parse(logDate).toEpochDays().toLong() * 86_400_000L }
            .getOrDefault(0L)
    val pickerState = rememberDatePickerState(initialSelectedDateMillis = initialMillis)
    DatePickerDialog(
        onDismissRequest = onDismiss,
        confirmButton = {
            TextButton(onClick = {
                pickerState.selectedDateMillis?.let { millis ->
                    onPicked(
                        Instant
                            .fromEpochMilliseconds(millis)
                            .toLocalDateTime(TimeZone.UTC)
                            .date
                            .toString(),
                    )
                }
                onDismiss()
            }) { Text(stringResource(R.string.dialog_ok)) }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text(stringResource(R.string.dialog_cancel)) }
        },
    ) { DatePicker(state = pickerState) }
}

/** A quick entry without a food: name, calories, macros, extra nutrients and a note. */
@Composable
private fun QuickEntry(
    viewModel: AddFoodViewModel,
    meal: String,
    logDate: String,
    onLogged: () -> Unit,
) {
    val isSaving by viewModel.isSaving.collectAsStateWithLifecycle()
    val visibleNutrients by viewModel.visibleNutrients.collectAsStateWithLifecycle()
    var name by rememberSaveable { mutableStateOf("") }
    var calories by rememberSaveable { mutableStateOf("") }
    var protein by rememberSaveable { mutableStateOf("") }
    var carbs by rememberSaveable { mutableStateOf("") }
    var fat by rememberSaveable { mutableStateOf("") }
    var fiber by rememberSaveable { mutableStateOf("") }
    var nutrients by rememberSaveable { mutableStateOf<Map<String, String>>(emptyMap()) }
    var notes by rememberSaveable { mutableStateOf("") }

    Column(
        modifier = Modifier.verticalScroll(rememberScrollState()).padding(top = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        OutlinedTextField(
            value = name,
            onValueChange = { name = it },
            label = { Text(stringResource(R.string.food_form_name)) },
            modifier = Modifier.fillMaxWidth(),
            singleLine = true,
        )
        NutrientTextField(stringResource(R.string.add_food_quick_calories), calories, CaloriesBlue) { calories = it }
        NutrientTextField(stringResource(R.string.add_food_quick_protein), protein, ProteinRed) { protein = it }
        NutrientTextField(stringResource(R.string.add_food_quick_carbs), carbs, CarbsOrange) { carbs = it }
        NutrientTextField(stringResource(R.string.add_food_quick_fat), fat, FatYellow) { fat = it }
        NutrientTextField(stringResource(R.string.food_form_fiber_optional), fiber, FiberGreen) { fiber = it }
        QuickNutrientInputs(
            nutrients = nutrients,
            onNutrientsChange = { nutrients = it },
            visibleNutrientKeys = visibleNutrients,
        )
        OutlinedTextField(
            value = notes,
            onValueChange = { notes = it },
            label = { Text(stringResource(R.string.weight_notes_label)) },
            modifier = Modifier.fillMaxWidth(),
            minLines = 2,
            maxLines = 4,
        )
        if (name.isNotBlank() && !canSaveQuickEntry(name, calories)) {
            Text(
                stringResource(R.string.entry_edit_calories_required),
                style = Ledger.type.label,
                color = Ledger.colors.secondary,
            )
        }
        if (isSaving) {
            LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
        }
        PrimaryButton(
            text = stringResource(R.string.action_save),
            onClick = {
                viewModel.logQuickEntry(
                    meal,
                    logDate,
                    name,
                    calories.toLocalizedDoubleOrNull(),
                    protein.toLocalizedDoubleOrNull(),
                    carbs.toLocalizedDoubleOrNull(),
                    fat.toLocalizedDoubleOrNull(),
                    fiber.toLocalizedDoubleOrNull(),
                    nutrients.toNutrientDoubles().ifEmpty { null },
                    notes,
                ) {
                    name = ""
                    calories = ""
                    protein = ""
                    carbs = ""
                    fat = ""
                    fiber = ""
                    nutrients = emptyMap()
                    notes = ""
                    onLogged()
                }
            },
            modifier = Modifier.fillMaxWidth(),
            enabled = canSaveQuickEntry(name, calories) && !isSaving,
            large = true,
        )
        Spacer(modifier = Modifier.height(16.dp))
    }
}

/** "150 g": an amount and its unit, the number in the UI locale. */
internal fun servingLabel(
    amount: Double,
    unit: String,
): String = "${formatLocalizedNumber(amount, 1)} $unit"

/** A serving unit as people write it ("fl oz", not "fl_oz"). */
internal fun unitLabel(unit: String): String = unit.replace('_', ' ')

/**
 * The server rejects an entry with neither food nor recipe unless quickCalories is positive,
 * and the sync queue then strands it as a local temp_ row, so Save waits for a calorie value.
 */
internal fun canSaveQuickEntry(
    name: String,
    calories: String,
): Boolean = name.isNotBlank() && (calories.toLocalizedDoubleOrNull() ?: 0.0) > 0.0
