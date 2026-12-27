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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Chat
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.CalendarToday
import androidx.compose.material.icons.filled.EditNote
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.MoreHoriz
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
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
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.bissbilanz.analytics.BudgetMacro
import com.bissbilanz.analytics.BudgetSuggestion
import com.bissbilanz.analytics.FitSuggestion
import com.bissbilanz.android.BuildConfig
import com.bissbilanz.android.R
import com.bissbilanz.android.StoreScreenshots
import com.bissbilanz.android.tips.AnchoredTip
import com.bissbilanz.android.tips.HelpSlugs
import com.bissbilanz.android.tips.TipIds
import com.bissbilanz.android.tips.TipStore
import com.bissbilanz.android.ui.screens.ExtendedNutrientSections
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.AddFoodViewModel
import com.bissbilanz.android.ui.viewmodels.OpenLeftover
import com.bissbilanz.android.ui.viewmodels.PlanningViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.android.util.headerDayLabel
import com.bissbilanz.api.generated.model.OpenFoodFactsProduct
import com.bissbilanz.api.generated.model.PlannedMealUpsert
import com.bissbilanz.api.generated.model.SwissFoodProduct
import com.bissbilanz.model.Food
import com.bissbilanz.model.Recipe
import com.bissbilanz.util.asFood
import com.bissbilanz.util.formatAsInt
import com.bissbilanz.util.mealTypes
import com.bissbilanz.util.swissServings
import com.bissbilanz.util.toLocalizedDoubleOrNull
import com.bissbilanz.util.toNutrientDoubles
import kotlinx.datetime.LocalDate
import kotlinx.datetime.TimeZone
import kotlinx.datetime.toLocalDateTime
import kotlinx.datetime.todayIn
import org.koin.androidx.compose.koinViewModel
import org.koin.compose.koinInject
import kotlin.math.abs
import kotlin.time.Clock

private const val TAB_RECENT = 0
private const val TAB_FAVORITES = 1
private const val TAB_ALL = 2
private const val TAB_RECIPES = 3
private const val SERVING_STEP = 0.5

/**
 * Log food: a header (the meal it logs to, the day, Close), a search field beside the barcode
 * scanner, underline tabs (Recent, Favorites, All foods, Recipes) and the picker list. The
 * header's menu holds Quick entry (a sheet of its own), the day to log to and, when given, the
 * assistant's ways to log.
 * Tapping a row expands it in place with a serving stepper and an add button; the "+" on a row
 * adds one serving directly. The sheet stays open after logging so several things can be
 * logged in a row, and each expanded row says what it leaves of the day's calories. Today, the
 * Recent tab opens with "Fits what's left": a few of the user's own foods and recipes that fit
 * the calories still open, at a proposed amount (shared analytics/FitSuggestions.kt).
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
    planning: PlanTarget? = null,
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
    var showQuickEntry by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(logDate) { viewModel.showDay(logDate) }

    val nowLocal = remember { Clock.System.now().toLocalDateTime(TimeZone.currentSystemDefault()) }
    var eatenHour by rememberSaveable { mutableIntStateOf(nowLocal.hour) }
    var eatenMinute by rememberSaveable { mutableIntStateOf(nowLocal.minute) }

    // The caller's meal is only the default: the user may be logging something else.
    var selectedMeal by rememberSaveable(mealType) { mutableStateOf(mealType) }
    var expandedKey by rememberSaveable { mutableStateOf<String?>(null) }
    LaunchedEffect(selectedMeal) { viewModel.showMeal(selectedMeal) }

    var people by rememberSaveable { mutableIntStateOf(1) }
    var showEatingOut by rememberSaveable { mutableStateOf(false) }
    var showNote by rememberSaveable { mutableStateOf(false) }
    val planViewModel: PlanningViewModel? = if (planning != null) koinViewModel() else null
    val leftovers =
        planViewModel?.let { plan ->
            remember(plan, logDate) { plan.leftovers(logDate) }.collectAsStateWithLifecycle(emptyList()).value.filterNot {
                it.cook.id ==
                    planning?.swapMealId
            }
        } ?: emptyList()
    val planSource: (PlannedMealUpsert) -> Unit = { source ->
        planViewModel?.let { plan ->
            val body = source.copy(date = logDate, mealType = selectedMeal)
            val swap = planning?.swapMealId
            if (swap != null) plan.swap(swap, body, onDismiss) else plan.add(body, onDismiss)
        }
    }

    val snackbarHostState = remember { SnackbarHostState() }
    UiMessageSnackbar(snackbarMessage, snackbarHostState, viewModel::clearSnackbar)

    val log =
        LogActions(
            food = food@{ food, servings ->
                if (planning != null) {
                    planSource(plannedSource(foodId = food.id, servings = servings, people = people))
                    return@food
                }
                viewModel.logFood(food, selectedMeal, servings, logDate, buildEatenAt(logDate, eatenHour, eatenMinute)) {
                    expandedKey = null
                    onLogged()
                }
            },
            recipe = recipe@{ recipe, servings ->
                if (planning != null) {
                    planSource(plannedSource(recipeId = recipe.id, servings = servings, people = people))
                    return@recipe
                }
                viewModel.logRecipe(recipe, selectedMeal, servings, logDate, buildEatenAt(logDate, eatenHour, eatenMinute)) {
                    expandedKey = null
                    onLogged()
                }
            },
        )

    if (showDatePicker) {
        LedgerDatePickerDialog(
            initialDate = runCatching { LocalDate.parse(logDate) }.getOrNull(),
            onConfirm = { logDate = it.toString() },
            onDismiss = { showDatePicker = false },
        )
    }

    if (showQuickEntry) {
        QuickEntrySheet(
            viewModel = viewModel,
            meal = selectedMeal,
            logDate = logDate,
            onDismiss = { showQuickEntry = false },
            onLogged = {
                showQuickEntry = false
                onLogged()
            },
        )
    }

    if (showEatingOut) {
        QuickEntrySheet(
            viewModel = viewModel,
            meal = selectedMeal,
            logDate = logDate,
            initialName = stringResource(R.string.plan_eating_out),
            onPlan = {
                showEatingOut = false
                planSource(it)
            },
            onDismiss = { showEatingOut = false },
            onLogged = {},
        )
    }

    if (showNote) {
        PlanNoteSheet(
            onDismiss = { showNote = false },
            onSave = {
                showNote = false
                planSource(plannedSource(quickName = it, people = people))
            },
        )
    }

    val screenHeight = LocalConfiguration.current.screenHeightDp.dp

    LedgerBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState) {
        Box(modifier = Modifier.height(screenHeight * 0.92f)) {
            Column(
                modifier =
                    Modifier
                        .fillMaxHeight()
                        .padding(horizontal = Dimens.ScreenPadding)
                        .padding(top = Dimens.SheetTopPadding)
                        .imePadding(),
            ) {
                LogFoodHeader(
                    planning = planning != null,
                    meal = selectedMeal,
                    extraMeal = mealType,
                    logDate = logDate,
                    onMeal = { selectedMeal = it },
                    onPickDate = { showDatePicker = true },
                    onQuickEntry = { showQuickEntry = true },
                    onClose = onDismiss,
                    onDescribeMeal = onDescribeMeal,
                    onAskAssistant = onAskAssistant,
                )
                Spacer(Modifier.height(Dimens.HeaderGap))
                SearchRow(
                    query = query,
                    onQuery = { viewModel.updateQuery(it, external = selectedTab != TAB_RECIPES) },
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
                            plan =
                                planning?.let {
                                    PlanPicker(
                                        showPeople = it.swapMealId == null,
                                        people = people,
                                        onPeople = { people = it },
                                        leftovers = leftovers,
                                        onLeftover = { left ->
                                            planSource(left.asSource(people))
                                        },
                                        onEatingOut = { showEatingOut = true },
                                        onNote = { showNote = true },
                                    )
                                },
                        )
                    when (selectedTab) {
                        TAB_RECENT -> RecentList(viewModel, picker, showFits = query.isBlank() && planning == null)
                        TAB_FAVORITES -> FavoritesList(viewModel, picker)
                        TAB_ALL -> AllFoodsList(viewModel, query, picker)
                        TAB_RECIPES -> RecipesList(viewModel, query, picker)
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
    /** Set while the sheet plans a meal instead of logging it. */
    val plan: PlanPicker?,
)

private class PlanPicker(
    val showPeople: Boolean,
    val people: Int,
    val onPeople: (Int) -> Unit,
    val leftovers: List<OpenLeftover>,
    val onLeftover: (OpenLeftover) -> Unit,
    val onEatingOut: () -> Unit,
    val onNote: () -> Unit,
)

private fun plannedSource(
    foodId: String? = null,
    recipeId: String? = null,
    quickName: String? = null,
    servings: Double = 1.0,
    people: Int = 1,
) = PlannedMealUpsert(
    date = "",
    mealType = "",
    foodId = foodId,
    recipeId = recipeId,
    quickName = quickName,
    servings = servings,
    people = people,
)

/** One serving of what is left, or all of it when that is less. */
private fun OpenLeftover.asSource(people: Int): PlannedMealUpsert {
    val quick = cook.foodId == null && cook.recipeId == null
    return plannedSource(
        foodId = cook.foodId,
        recipeId = cook.recipeId,
        quickName = cook.quickName.takeIf { quick },
        servings = minOf(1.0, servings),
        people = people,
    ).copy(
        leftoverOfId = cook.id,
        quickCalories = cook.quickCalories.takeIf { quick },
        quickProtein = cook.quickProtein.takeIf { quick },
        quickCarbs = cook.quickCarbs.takeIf { quick },
        quickFat = cook.quickFat.takeIf { quick },
        quickFiber = cook.quickFiber.takeIf { quick },
    )
}

@Composable
private fun LogFoodHeader(
    planning: Boolean,
    meal: String,
    extraMeal: String,
    logDate: String,
    onMeal: (String) -> Unit,
    onPickDate: () -> Unit,
    onQuickEntry: () -> Unit,
    onClose: () -> Unit,
    onDescribeMeal: (() -> Unit)?,
    onAskAssistant: (() -> Unit)?,
) {
    var showMeals by remember { mutableStateOf(false) }
    var showMore by remember { mutableStateOf(false) }
    val today = Clock.System.todayIn(TimeZone.currentSystemDefault())
    val day = runCatching { LocalDate.parse(logDate) }.getOrNull()
    val logTo = stringResource(R.string.log_food_log_to)
    val dayName = day?.let { headerDayLabel(it) }
    val planEyebrow = stringResource(R.string.plan_sheet_eyebrow)
    val eyebrow =
        if (planning) {
            planEyebrow
        } else if (day == null || day == today) {
            logTo
        } else {
            "$logTo · $dayName"
        }
    val title = if (planning) "${planDayLabel(logDate)}, ${shortMealName(meal)}" else mealTypeDisplayName(meal)
    ScreenHeader(
        title = title,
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
                        title,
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
                    if (planning) {
                        DropdownMenuItem(
                            text = { Text(stringResource(R.string.log_food_pick_date)) },
                            leadingIcon = { Icon(Icons.Default.CalendarToday, contentDescription = null) },
                            onClick = {
                                showMeals = false
                                onPickDate()
                            },
                            colors = ledgerMenuItemColors(),
                        )
                    }
                }
            }
        },
    ) {
        if (!planning) {
            Box {
                HeaderIconAction(Icons.Default.MoreHoriz, stringResource(R.string.log_food_more_actions), { showMore = true })
                LedgerDropdownMenu(expanded = showMore, onDismissRequest = { showMore = false }) {
                    DropdownMenuItem(
                        text = { Text(stringResource(R.string.log_food_quick_entry)) },
                        leadingIcon = { Icon(Icons.Default.EditNote, contentDescription = null) },
                        onClick = {
                            showMore = false
                            onQuickEntry()
                        },
                        colors = ledgerMenuItemColors(),
                    )
                    // The chosen day, so a backdated log stays visible from the menu too.
                    DropdownMenuItem(
                        text = { Text(stringResource(R.string.log_food_pick_date)) },
                        leadingIcon = { Icon(Icons.Default.CalendarToday, contentDescription = null) },
                        trailingIcon = {
                            Text(dayName ?: logDate, style = Ledger.type.label, color = Ledger.colors.secondary, maxLines = 1)
                        },
                        onClick = {
                            showMore = false
                            onPickDate()
                        },
                        colors = ledgerMenuItemColors(),
                    )
                    onDescribeMeal?.let { action ->
                        DropdownMenuItem(
                            text = { Text(stringResource(R.string.ai_task_title)) },
                            leadingIcon = { Icon(Icons.Default.AutoAwesome, contentDescription = null) },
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
                            leadingIcon = { Icon(Icons.AutoMirrored.Filled.Chat, contentDescription = null) },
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
                    Icon(
                        painterResource(R.drawable.ic_barcode),
                        stringResource(R.string.log_food_scan),
                        tint = Ledger.colors.onInk,
                        modifier = Modifier.size(22.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun RecentList(
    viewModel: AddFoodViewModel,
    picker: PickerState,
    showFits: Boolean,
) {
    val recentFoods by viewModel.recentFoods.collectAsStateWithLifecycle()
    val fitsState = viewModel.fits.collectAsStateWithLifecycle()
    val fits = if (showFits) fitsState.value else emptyList()
    val plan = picker.plan
    if (recentFoods.isEmpty() && fits.isEmpty() && plan == null) {
        EmptyState(stringResource(R.string.food_search_no_recent))
        return
    }
    val listState = rememberLazyListState()
    // The suggestions arrive after the recents: a list still at its top stays there, so they show
    // above the recents instead of the list keeping the first recent row in view. [fits] is read
    // above, so a change recomposes this list and runs the check.
    SideEffect {
        if (listState.firstVisibleItemIndex == 0 && listState.firstVisibleItemScrollOffset == 0) listState.requestScrollToItem(0)
    }
    val query by viewModel.query.collectAsStateWithLifecycle()
    LazyColumn(state = listState, modifier = Modifier.fillMaxHeight()) {
        if (plan != null && query.isBlank()) leftoverRows(plan)
        if (fits.isNotEmpty()) {
            item(key = "fits-header") {
                SectionHeader(stringResource(R.string.log_food_fits_title), modifier = Modifier.padding(top = 12.dp)) {
                    picker.caloriesLeft?.let { left ->
                        Text(
                            stringResource(R.string.log_food_fits_left, left.formatAsInt()),
                            style = Ledger.type.meta,
                            color = Ledger.colors.secondary,
                            maxLines = 1,
                        )
                    }
                }
            }
            fitRows(fits, picker)
            if (recentFoods.isNotEmpty()) {
                item(key = "recent-header") {
                    SectionHeader(stringResource(R.string.food_search_tab_recent), modifier = Modifier.padding(top = 22.dp))
                }
            }
        }
        foodRows(recentFoods, picker, keyPrefix = "recent")
        if (plan != null && query.isBlank()) withoutFoodRows(plan)
    }
}

private fun LazyListScope.leftoverRows(plan: PlanPicker) {
    if (plan.leftovers.isEmpty()) return
    item(key = "leftovers-header") {
        SectionHeader(stringResource(R.string.plan_leftovers), modifier = Modifier.padding(top = 12.dp))
    }
    items(plan.leftovers, key = { "leftover-${it.cook.id}" }) { left ->
        val from = planWeekday(left.cook.date)
        LedgerPickRow(
            name = left.cook.name,
            meta =
                if (left.servings == 1.0) {
                    stringResource(R.string.plan_leftover_one, from)
                } else {
                    stringResource(R.string.plan_leftover_many, planNumber(left.servings), from)
                },
            calories = null,
            onClick = { plan.onLeftover(left) },
            onAdd = { plan.onLeftover(left) },
            addDescription = stringResource(R.string.plan_add_named, left.cook.name),
        )
    }
}

private fun LazyListScope.withoutFoodRows(plan: PlanPicker) {
    item(key = "without-food") {
        Column(modifier = Modifier.padding(top = 22.dp, bottom = 24.dp)) {
            SectionHeader(stringResource(R.string.plan_without_food))
            LedgerRow(
                label = stringResource(R.string.plan_eating_out),
                value = stringResource(R.string.plan_estimate),
                minHeight = Dimens.FieldHeight,
                onClick = plan.onEatingOut,
            )
            LedgerRow(
                label = stringResource(R.string.plan_note),
                value = stringResource(R.string.plan_note_hint),
                minHeight = Dimens.FieldHeight,
                onClick = plan.onNote,
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PlanNoteSheet(
    onDismiss: () -> Unit,
    onSave: (String) -> Unit,
) {
    var text by rememberSaveable { mutableStateOf("") }
    LedgerBottomSheet(onDismissRequest = onDismiss) {
        LedgerSheetContent(
            title = stringResource(R.string.plan_note),
            onClose = onDismiss,
            bottomBar = {
                PrimaryButton(
                    onClick = { onSave(text.trim()) },
                    enabled = text.isNotBlank(),
                    large = true,
                    modifier = Modifier.weight(1f),
                ) {
                    Text(stringResource(R.string.plan_add), maxLines = 1)
                }
            },
        ) {
            LedgerTextField(
                value = text,
                onValueChange = { text = it.take(NAME_INPUT_LIMIT) },
                label = stringResource(R.string.plan_note_label),
                placeholder = stringResource(R.string.plan_note_hint),
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}

/**
 * The "Fits what's left" rows: each at the amount the rule proposes, with the gap it closes most
 * as its caption; "+" logs that amount, a tap opens the row with the amount already set.
 */
private fun LazyListScope.fitRows(
    fits: List<FitSuggestion>,
    picker: PickerState,
) {
    items(fits, key = { "fits-${it.suggestion.key}" }) { fit ->
        val key = "fits:${fit.suggestion.key}"
        val servings = fit.suggestion.servings
        val calories = fit.suggestion.macros.calories
        val food = fit.food
        val recipe = fit.recipe
        val name = food?.name ?: recipe?.name.orEmpty()
        val amountFor = { chosen: Double -> fitAmount(food, chosen) }
        val amount = amountFor(servings)
        val log: (Double) -> Unit = { chosen ->
            when {
                food != null -> picker.log.food(food, chosen)
                recipe != null -> picker.log.recipe(recipe, chosen)
            }
        }
        if (picker.expandedKey == key) {
            val perServing =
                food?.let { PickMacros(it.calories, it.protein, it.carbs, it.fat) }
                    ?: recipe?.let { PickMacros(it.calories, it.protein, it.carbs, it.fat) }
                    ?: return@items
            ExpandedPick(
                name = name,
                detail = listOfNotNull(food?.brand?.takeIf { it.isNotBlank() }, amount).joinToString(" · "),
                perServing = perServing,
                amountFor = amountFor,
                picker = picker,
                onAdd = log,
                nutrients = food?.let { { chosen -> ExtendedNutrientSections(food = it, visibleNutrients = null, servings = chosen) } },
                initialServings = servings,
            )
        } else {
            LedgerPickRow(
                name = name,
                brand = food?.brand,
                meta = listOfNotNull(amount, fitHelps(fit.suggestion)).joinToString(" · "),
                calories = calories.formatAsInt(),
                onClick = { picker.onExpand(key) },
                onAdd = { log(servings) },
                addDescription = stringResource(R.string.log_food_fits_add, amount, name),
                rating = food?.rating ?: recipe?.rating,
            )
        }
    }
}

/** "150 g" of a food with a serving size, else the count: "1.5 ×", as on the web. */
private fun fitAmount(
    food: Food?,
    servings: Double,
): String =
    if (food != null && food.servingSize > 0) {
        servingLabel(food.servingSize * servings, unitLabel(food.servingUnit.value))
    } else {
        "${formatLocalizedNumber(servings, 2)} ×"
    }

/** "+31 g protein": the gap a suggestion closes most, null when it closes none. */
@Composable
private fun fitHelps(suggestion: BudgetSuggestion): String? {
    val macro = suggestion.helps ?: return null
    val grams = suggestion.macros[macro]
    val value = formatLocalizedNumber(grams, if (abs(grams) < 10) 1 else 0)
    val res =
        when (macro) {
            BudgetMacro.PROTEIN -> R.string.log_food_fits_protein
            BudgetMacro.CARBS -> R.string.log_food_fits_carbs
            BudgetMacro.FAT -> R.string.log_food_fits_fat
            BudgetMacro.FIBER -> R.string.log_food_fits_fiber
        }
    return stringResource(res, value)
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
            LedgerLoadingRow()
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
                if (canLoadMore) item(key = "more") { LedgerLoadingRow() }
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
    val offUnavailable by viewModel.offUnavailable.collectAsStateWithLifecycle()
    val isResolvingOff by viewModel.isResolvingOff.collectAsStateWithLifecycle()
    val swissResults by viewModel.swissResults.collectAsStateWithLifecycle()
    val isSearchingSwiss by viewModel.isSearchingSwiss.collectAsStateWithLifecycle()
    val resolvingSwissId by viewModel.resolvingSwissId.collectAsStateWithLifecycle()
    val listState = rememberLazyListState()
    // A query typed on the Recipes tab did not ask the Swiss Food Composition Database.
    LaunchedEffect(query) { viewModel.showExternalGroups() }
    // A fresh result set starts at its top.
    LaunchedEffect(isSearching) {
        if (!isSearching) listState.scrollToItem(0)
    }
    val hasResults = searchResults.isNotEmpty() || recipeResults.isNotEmpty() || swissResults.isNotEmpty() || offResults.isNotEmpty()
    when {
        isSearching && !hasResults -> {
            LedgerLoadingRow()
        }

        !isSearching && !hasResults && !offUnavailable && !isSearchingOff && !isSearchingSwiss -> {
            EmptyState(stringResource(R.string.food_search_no_results, query))
        }

        else -> {
            Column {
                Box(modifier = Modifier.fillMaxWidth().height(Dimens.MacroBarHeight)) {
                    if (isSearching) LedgerProgressBar(progress = null)
                }
                LazyColumn(state = listState, modifier = Modifier.fillMaxHeight()) {
                    foodRows(searchResults, picker, keyPrefix = "search")
                    if (recipeResults.isNotEmpty()) {
                        item(key = "recipes-header") {
                            SectionHeader(stringResource(R.string.recipe_list_title), modifier = Modifier.padding(top = 18.dp))
                        }
                        recipeRows(recipeResults, picker, keyPrefix = "search")
                    }
                    // A Swiss hit becomes one of the user's foods only when it is added.
                    swissFoodsSection(swissResults, isSearchingSwiss) { product ->
                        SwissPick(product, picker, resolvingId = resolvingSwissId) { servings ->
                            viewModel.selectSwissProduct(product) { food -> picker.log.food(food, swissServings(servings, product, food)) }
                        }
                    }
                    openFoodFactsSection(
                        products = offResults,
                        isLoading = isSearchingOff,
                        unavailable = offUnavailable,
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
                brand = food.brand,
                macros = PickMacros(food.calories, food.protein, food.carbs, food.fat),
                rating = food.rating,
                onClick = { picker.onExpand(key) },
                onAddOne = { picker.log.food(food, 1.0) },
                planning = picker.plan != null,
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
                brand = null,
                macros = PickMacros(recipe.calories, recipe.protein, recipe.carbs, recipe.fat),
                rating = recipe.rating,
                onClick = { picker.onExpand(key) },
                onAddOne = { picker.log.recipe(recipe, 1.0) },
                planning = picker.plan != null,
            )
        }
    }
}

/**
 * A Swiss Food Composition Database hit, per 100 g: "+" adds 100 g, a tap opens it like a food
 * row with its whole nutrient profile; the group's attribution stays right below it. [onAdd]
 * gets the servings of 100 g.
 */
@Composable
private fun SwissPick(
    product: SwissFoodProduct,
    picker: PickerState,
    resolvingId: String?,
    onAdd: (Double) -> Unit,
) {
    val key = "swiss:${product.id}"
    val amountFor = { servings: Double -> servingLabel(product.servingSize * servings, unitLabel(product.servingUnit)) }
    if (picker.expandedKey == key) {
        val food = remember(product) { product.asFood() }
        ExpandedPick(
            name = product.name,
            detail = "${amountFor(1.0)} · ${product.sourceName}",
            perServing = PickMacros(product.calories, product.protein, product.carbs, product.fat),
            amountFor = amountFor,
            picker = picker,
            onAdd = onAdd,
            nutrients = { servings -> ExtendedNutrientSections(food = food, visibleNutrients = null, servings = servings) },
            enabled = resolvingId == null,
            busy = resolvingId == product.id,
        )
    } else {
        SwissFoodListItem(
            product = product,
            onClick = { picker.onExpand(key) },
            enabled = resolvingId == null,
            busy = resolvingId == product.id,
            onAdd = { onAdd(1.0) },
            addDescription = stringResource(R.string.log_food_fits_add, amountFor(1.0), product.name),
        )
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
private fun macroMeta(macros: PickMacros): String = macroLine(macros.protein, macros.carbs, macros.fat)

/** A whole number with a real minus sign, as Ledger sets negative figures. */
internal fun Double.signedKcal(): String = formatAsInt().replace("-", "−")

/** A picker row: name over the brand and macro line, mono calories, an accent "+" that adds one serving. */
@Composable
private fun PickRow(
    name: String,
    brand: String?,
    macros: PickMacros,
    rating: Int?,
    onClick: () -> Unit,
    onAddOne: () -> Unit,
    planning: Boolean,
) {
    LedgerPickRow(
        name = name,
        brand = brand,
        meta = macroMeta(macros),
        calories = macros.calories.formatAsInt(),
        onClick = onClick,
        onAdd = onAddOne,
        addDescription = stringResource(if (planning) R.string.plan_add_named else R.string.log_food_add_one, name),
        rating = rating,
    )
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
    initialServings: Double = 1.0,
    enabled: Boolean = true,
    busy: Boolean = false,
) {
    val initialText = formatLocalizedNumber(initialServings, 2)
    var servingsText by rememberSaveable(name, initialServings) { mutableStateOf(initialText) }
    var showNutrients by rememberSaveable(name) { mutableStateOf(false) }
    var showTimePicker by remember { mutableStateOf(false) }
    // The stepper shows two decimals; an amount left as it was offered is logged exactly (1.125, not 1.13).
    val servings = if (servingsText == initialText) initialServings else servingsText.toLocalizedDoubleOrNull()?.takeIf { it > 0 }
    val total = perServing.times(servings ?: 1.0)

    if (showTimePicker) {
        LedgerTimePickerDialog(
            initialHour = picker.eatenHour,
            initialMinute = picker.eatenMinute,
            onConfirm = picker.onEatenTime,
            onDismiss = { showTimePicker = false },
        )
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
                    onClick = { servings?.let(onAdd) },
                    enabled = servings != null && enabled,
                    modifier = Modifier.weight(1f),
                ) {
                    if (busy) {
                        InlineSpinner()
                        Spacer(modifier = Modifier.width(10.dp))
                    }
                    Text(
                        if (picker.plan != null) {
                            stringResource(R.string.plan_add)
                        } else {
                            stringResource(R.string.log_food_add_amount, amountFor(servings ?: 1.0))
                        },
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            picker.plan?.takeIf { it.showPeople }?.let { plan ->
                StepperLine(
                    label = stringResource(R.string.plan_people),
                    value = plan.people.toString(),
                    onDecrement = { plan.onPeople(maxOf(1, plan.people - 1)) },
                    onIncrement = { plan.onPeople(minOf(50, plan.people + 1)) },
                    decrementEnabled = plan.people > 1,
                    incrementEnabled = plan.people < 50,
                )
            }
            val left = picker.caloriesLeft?.takeIf { picker.plan == null }?.let { (it - total.calories).signedKcal() }
            Text(
                listOfNotNull(macroMeta(total), left?.let { stringResource(R.string.log_food_leaves, it) }).joinToString(" · "),
                style = Ledger.type.meta,
                color = Ledger.colors.secondary,
            )
            Row {
                if (picker.plan == null) {
                    QuietAction(stringResource(R.string.log_food_eaten_at, formatTimeOfDay(picker.eatenHour, picker.eatenMinute))) {
                        showTimePicker = true
                    }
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

/**
 * Quick entry, opened from Log food's menu: a food-less entry (name, calories, macros, extra
 * nutrients and a note) for the meal and day the Log food sheet is on, in a sheet of its own
 * with Save in the bottom bar.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun QuickEntrySheet(
    viewModel: AddFoodViewModel,
    meal: String,
    logDate: String,
    onDismiss: () -> Unit,
    onLogged: () -> Unit,
    initialName: String = "",
    plannedMealId: String? = null,
    // Given, the form plans a meal instead of logging it: no nutrients or note, calories optional.
    onPlan: ((PlannedMealUpsert) -> Unit)? = null,
) {
    val isSaving by viewModel.isSaving.collectAsStateWithLifecycle()
    val visibleNutrients by viewModel.visibleNutrients.collectAsStateWithLifecycle()
    var name by rememberSaveable { mutableStateOf(initialName) }
    var calories by rememberSaveable { mutableStateOf("") }
    var protein by rememberSaveable { mutableStateOf("") }
    var carbs by rememberSaveable { mutableStateOf("") }
    var fat by rememberSaveable { mutableStateOf("") }
    var fiber by rememberSaveable { mutableStateOf("") }
    var nutrients by rememberSaveable { mutableStateOf<Map<String, String>>(emptyMap()) }
    var notes by rememberSaveable { mutableStateOf("") }

    val today = Clock.System.todayIn(TimeZone.currentSystemDefault())
    val day = runCatching { LocalDate.parse(logDate) }.getOrNull()
    val logTo = stringResource(if (onPlan != null) R.string.plan_sheet_eyebrow else R.string.log_food_log_to)
    val mealName = mealTypeDisplayName(meal)
    val eyebrow = if (day == null || day == today) "$logTo · $mealName" else "$logTo · $mealName · ${headerDayLabel(day)}"

    LedgerBottomSheet(onDismissRequest = onDismiss) {
        LedgerSheetContent(
            title = stringResource(R.string.log_food_quick_entry),
            onClose = onDismiss,
            eyebrow = eyebrow,
            contentSpacing = 12.dp,
            bottomBar = {
                PrimaryButton(
                    onClick = {
                        if (onPlan != null) {
                            onPlan(
                                plannedSource(quickName = name.trim()).copy(
                                    quickCalories = calories.toLocalizedDoubleOrNull(),
                                    quickProtein = protein.toLocalizedDoubleOrNull(),
                                    quickCarbs = carbs.toLocalizedDoubleOrNull(),
                                    quickFat = fat.toLocalizedDoubleOrNull(),
                                    quickFiber = fiber.toLocalizedDoubleOrNull(),
                                ),
                            )
                            return@PrimaryButton
                        }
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
                            plannedMealId,
                        ) { onLogged() }
                    },
                    enabled = (if (onPlan != null) name.isNotBlank() else canSaveQuickEntry(name, calories)) && !isSaving,
                    large = true,
                    modifier = Modifier.weight(1f),
                ) {
                    if (isSaving) {
                        InlineSpinner()
                    } else {
                        Text(
                            stringResource(if (onPlan != null) R.string.plan_add else R.string.action_save),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            },
        ) {
            LedgerTextField(
                value = name,
                onValueChange = { name = if (onPlan != null) it.take(NAME_INPUT_LIMIT) else it },
                label = stringResource(R.string.food_form_name),
                modifier = Modifier.fillMaxWidth(),
            )
            Column {
                NutrientTextField(stringResource(R.string.add_food_quick_calories), calories) { calories = it }
                NutrientTextField(stringResource(R.string.add_food_quick_protein), protein) { protein = it }
                NutrientTextField(stringResource(R.string.add_food_quick_carbs), carbs) { carbs = it }
                NutrientTextField(stringResource(R.string.add_food_quick_fat), fat) { fat = it }
                NutrientTextField(stringResource(R.string.food_form_fiber_optional), fiber) { fiber = it }
            }
            if (onPlan == null) {
                QuickNutrientInputs(
                    nutrients = nutrients,
                    onNutrientsChange = { nutrients = it },
                    visibleNutrientKeys = visibleNutrients,
                )
            }
            if (onPlan == null) {
                LedgerTextArea(
                    value = notes,
                    onValueChange = { notes = it },
                    label = stringResource(R.string.weight_notes_label),
                    modifier = Modifier.fillMaxWidth(),
                    minLines = 2,
                    maxLines = 4,
                )
            }
            if (onPlan == null && name.isNotBlank() && !canSaveQuickEntry(name, calories)) {
                FormNote(stringResource(R.string.entry_edit_calories_required))
            }
        }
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
