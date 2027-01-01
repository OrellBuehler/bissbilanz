package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Clear
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.EditNote
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.android.R
import com.bissbilanz.android.chat.ViewedDiaryDay
import com.bissbilanz.android.navigation.PendingLogConfirmation
import com.bissbilanz.android.sync.RefreshManager
import com.bissbilanz.android.ui.components.AddFoodSheet
import com.bissbilanz.android.ui.components.AiMealSheet
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.DayLedgerSkeleton
import com.bissbilanz.android.ui.components.DayTotals
import com.bissbilanz.android.ui.components.DialogAction
import com.bissbilanz.android.ui.components.DialogActionTone
import com.bissbilanz.android.ui.components.EntryEditSheet
import com.bissbilanz.android.ui.components.EntryRow
import com.bissbilanz.android.ui.components.HeaderIconAction
import com.bissbilanz.android.ui.components.LedgerAlertDialog
import com.bissbilanz.android.ui.components.LedgerSearchField
import com.bissbilanz.android.ui.components.MacroChipRow
import com.bissbilanz.android.ui.components.PlannedRow
import com.bissbilanz.android.ui.components.PlannedStatus
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.ReviewSheetRequest
import com.bissbilanz.android.ui.components.SecondaryButton
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.SectionIconAction
import com.bissbilanz.android.ui.components.horizontalBleed
import com.bissbilanz.android.ui.components.mealTypeDisplayName
import com.bissbilanz.android.ui.components.rememberPlanHost
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.rememberHaptic
import com.bissbilanz.android.ui.viewmodels.DayLogViewModel
import com.bissbilanz.android.ui.viewmodels.PlanningViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.android.util.dayLabel
import com.bissbilanz.android.util.displayName
import com.bissbilanz.android.util.formatHeaderDay
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.android.util.formatShortDate
import com.bissbilanz.api.generated.model.PlannedMeal
import com.bissbilanz.mode.AppMode
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.model.Entry
import com.bissbilanz.util.formatAsInt
import com.bissbilanz.util.mealTypes
import com.bissbilanz.util.normalizeMealType
import com.bissbilanz.util.resolvedCalories
import com.bissbilanz.util.resolvedCarbs
import com.bissbilanz.util.resolvedFat
import com.bissbilanz.util.resolvedFiber
import com.bissbilanz.util.resolvedName
import com.bissbilanz.util.resolvedProtein
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.datetime.DateTimeUnit
import kotlinx.datetime.LocalDate
import kotlinx.datetime.minus
import org.koin.androidx.compose.koinViewModel
import org.koin.compose.koinInject
import java.time.format.TextStyle

/** One line of the day log's list, so the list and the highlight's scroll index agree. */
private sealed interface DayLogItem {
    val key: String

    data object Totals : DayLogItem {
        override val key = "totals"
    }

    data object Search : DayLogItem {
        override val key = "search"
    }

    data class MealHeader(
        val meal: String,
        val entries: List<Entry>,
        val planned: List<PlannedMeal>,
    ) : DayLogItem {
        override val key = "header-$meal"
    }

    data class Row(
        val entry: Entry,
        val last: Boolean,
    ) : DayLogItem {
        override val key = entry.id
    }

    data class Planned(
        val meal: PlannedMeal,
        val last: Boolean,
    ) : DayLogItem {
        override val key = "planned-${meal.id}"
    }

    data class MealFooter(
        val meal: String,
        val entries: List<Entry>,
    ) : DayLogItem {
        override val key = "footer-$meal"
    }

    data object Empty : DayLogItem {
        override val key = "empty"
    }
}

/**
 * A logged day as Today shows it: the day's calories and macros on top, then every meal as
 * a ledger with its kcal total and an accent "+" that logs to it, the entries as rows
 * (swipe left to delete, right or tap to edit) and the meal's macros under them.
 */
@Suppress("LocalContextGetResourceValueCall")
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DayLogScreen(
    date: String,
    navController: NavController,
    // Set from a "where it's logged" list: this entry is scrolled to and highlighted.
    highlightEntryId: String? = null,
) {
    val viewModel: DayLogViewModel = koinViewModel()
    val refreshManager: RefreshManager = koinInject()
    val viewedDiaryDay: ViewedDiaryDay = koinInject()
    DisposableEffect(date) {
        viewedDiaryDay.viewing(date)
        onDispose { viewedDiaryDay.left(date) }
    }
    val appModeManager: AppModeManager = koinInject()
    val context = LocalContext.current
    val visibleEntries by viewModel.visibleEntries.collectAsStateWithLifecycle()
    val isLoading by viewModel.isLoading.collectAsStateWithLifecycle()
    val snackbarMessage by viewModel.snackbarMessage.collectAsStateWithLifecycle()
    val appMode by appModeManager.mode.collectAsStateWithLifecycle()
    val isLocalMode = appMode == AppMode.LOCAL
    val pendingLogConfirmation by PendingLogConfirmation.confirmation.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }
    val haptic = rememberHaptic()
    var editingEntryId by rememberSaveable { mutableStateOf<String?>(null) }
    var showQuickAddSheet by rememberSaveable { mutableStateOf(false) }
    var showAiMealSheet by rememberSaveable { mutableStateOf(false) }
    var showCopyDialog by rememberSaveable { mutableStateOf(false) }
    var addFoodForMeal by rememberSaveable { mutableStateOf<String?>(null) }
    var searchQuery by rememberSaveable { mutableStateOf("") }
    val aiQueuedMessage = stringResource(R.string.ai_task_queued)
    val aiKeptMessage = stringResource(R.string.outbox_kept)
    val scope = rememberCoroutineScope()
    val day = remember(date) { LocalDate.parse(date) }

    val listState = rememberLazyListState()
    var highlightedId by remember { mutableStateOf<String?>(null) }
    var handledHighlightId by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(date) {
        viewModel.loadEntries(date)
    }

    UiMessageSnackbar(snackbarMessage, snackbarHostState, viewModel::clearSnackbar)
    val planning: PlanningViewModel = koinViewModel()
    val plan = rememberPlanHost(navController, snackbarHostState, onLogged = { viewModel.loadEntries(date, force = true) })
    val planned by remember(date) { planning.openMeals(date) }.collectAsStateWithLifecycle(emptyList())
    LaunchedEffect(date) { planning.refresh(date) }

    // Debug-only: the design review screenshots open the edit sheet on the first entry.
    ReviewSheetRequest("entry-edit", ready = visibleEntries.isNotEmpty()) {
        editingEntryId = visibleEntries.first().id
    }

    // An Assistant / shortcut log always lands here through a fresh navigation, so
    // this is the first SnackbarHostState around to show its confirmation on.
    LaunchedEffect(pendingLogConfirmation) {
        val confirmation = pendingLogConfirmation ?: return@LaunchedEffect
        PendingLogConfirmation.consume()
        val result =
            snackbarHostState.showSnackbar(
                message = confirmation.message,
                actionLabel = context.getString(R.string.undo),
                duration = SnackbarDuration.Short,
            )
        if (result == SnackbarResult.ActionPerformed) {
            viewModel.deleteEntry(confirmation.entryId)
        }
    }

    // The search field narrows the day by the name the row actually shows, and meals
    // with no match drop out of the list entirely — same behaviour as the iOS day log.
    val matchingEntries =
        remember(visibleEntries, searchQuery) {
            val query = searchQuery.trim()
            if (query.isEmpty()) {
                visibleEntries
            } else {
                visibleEntries.filter { it.resolvedName().contains(query, ignoreCase = true) }
            }
        }
    val items =
        remember(visibleEntries, matchingEntries, searchQuery, planned) {
            buildList {
                add(DayLogItem.Totals)
                if (visibleEntries.isNotEmpty() || searchQuery.isNotEmpty()) add(DayLogItem.Search)
                val groups = matchingEntries.groupBy { normalizeMealType(it.mealType) }
                val plannedGroups =
                    planned
                        .filter { searchQuery.isBlank() || it.name.contains(searchQuery.trim(), ignoreCase = true) }
                        .groupBy { normalizeMealType(it.mealType) }
                // Without a search every meal is listed, like Today, so each has its "+".
                val meals =
                    if (searchQuery.isBlank()) {
                        (mealTypes + groups.keys + plannedGroups.keys).distinct()
                    } else {
                        (mealTypes.filter { it in groups || it in plannedGroups } + groups.keys + plannedGroups.keys).distinct()
                    }
                meals.forEach { meal ->
                    val mealEntries = groups[meal].orEmpty()
                    val mealPlanned = plannedGroups[meal].orEmpty()
                    add(DayLogItem.MealHeader(meal, mealEntries, mealPlanned))
                    mealEntries.forEachIndexed { index, entry ->
                        add(DayLogItem.Row(entry, last = index == mealEntries.lastIndex && mealPlanned.isEmpty()))
                    }
                    mealPlanned.forEachIndexed { index, it -> add(DayLogItem.Planned(it, last = index == mealPlanned.lastIndex)) }
                    if (mealEntries.isNotEmpty()) add(DayLogItem.MealFooter(meal, mealEntries))
                }
                if (matchingEntries.isEmpty()) add(DayLogItem.Empty)
            }
        }

    val highlightIndex =
        remember(items, highlightEntryId) {
            highlightEntryId?.let { id -> items.indexOfFirst { it is DayLogItem.Row && it.entry.id == id }.takeIf { it >= 0 } }
        }
    LaunchedEffect(highlightIndex, isLoading) {
        val target = highlightEntryId ?: return@LaunchedEffect
        if (isLoading || highlightIndex == null || handledHighlightId == target) return@LaunchedEffect
        handledHighlightId = target
        highlightedId = target
        listState.animateScrollToItem(highlightIndex)
        delay(4000)
        highlightedId = null
    }

    if (showCopyDialog) {
        val previousDay = day.minus(1, DateTimeUnit.DAY)
        LedgerAlertDialog(
            onDismissRequest = { showCopyDialog = false },
            title = stringResource(R.string.dashboard_copy_from_yesterday),
            body = {
                Text(stringResource(R.string.daylog_copy_dialog_text, formatShortDate(previousDay), formatShortDate(day)))
            },
            confirmButton = {
                DialogAction(stringResource(R.string.dashboard_copy), onClick = {
                    showCopyDialog = false
                    scope.launch {
                        val count = viewModel.copyEntries(previousDay.toString(), date)
                        val message =
                            when (count) {
                                null -> context.getString(R.string.dashboard_copy_error)
                                0 -> context.getString(R.string.daylog_no_entries_to_copy)
                                else -> context.resources.getQuantityString(R.plurals.daylog_copied_entries, count, count)
                            }
                        if (count != null && count > 0) viewModel.loadEntries(date, force = true)
                        snackbarHostState.showSnackbar(message)
                    }
                })
            },
            dismissButton = {
                DialogAction(
                    stringResource(R.string.dialog_cancel),
                    { showCopyDialog = false },
                    tone = DialogActionTone.Dismiss,
                )
            },
        )
    }

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            AppTopBar(
                scrollBehavior = scrollBehavior,
                title = dayLabel(day),
                eyebrow = dayLogEyebrow(day),
                onBack = { navController.popBackStack() },
                actions = {
                    // Queuing a meal for the assistant needs the server, so it is
                    // hidden in local mode — same rule as the dashboard and iOS.
                    if (!isLocalMode) {
                        HeaderIconAction(
                            Icons.Default.AutoAwesome,
                            stringResource(R.string.ai_task_content_desc),
                            { showAiMealSheet = true },
                        )
                    }
                    HeaderIconAction(Icons.Default.ContentCopy, stringResource(R.string.dashboard_copy_from_yesterday), {
                        showCopyDialog =
                            true
                    })
                    HeaderIconAction(
                        Icons.Default.EditNote,
                        stringResource(R.string.daylog_quick_add),
                        { showQuickAddSheet = true },
                    )
                },
            )
        },
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
    ) { padding ->
        if (editingEntryId != null) {
            EntryEditSheet(
                entryId = editingEntryId,
                initialEntry = visibleEntries.find { it.id == editingEntryId },
                // Look the edited entry up on the day this screen is showing, not
                // today: the sheet falls back to today when `date` is null, which
                // left the form blank (and Save a no-op) whenever this screen was
                // opened for any other day.
                date = date,
                onDismiss = { editingEntryId = null },
                onMoved = { message -> scope.launch { snackbarHostState.showSnackbar(message) } },
                onSaved = {
                    editingEntryId = null
                    viewModel.loadEntries(date, force = true)
                },
            )
        }

        if (showQuickAddSheet) {
            EntryEditSheet(
                entryId = null,
                date = date,
                onDismiss = { showQuickAddSheet = false },
                onSaved = {
                    showQuickAddSheet = false
                    viewModel.loadEntries(date, force = true)
                },
            )
        }

        addFoodForMeal?.let { meal ->
            AddFoodSheet(
                mealType = meal,
                date = date,
                onDismiss = { addFoodForMeal = null },
                // Stays open after logging; the day behind it refreshes.
                onLogged = { viewModel.loadEntries(date, force = true) },
            )
        }

        if (showAiMealSheet) {
            AiMealSheet(
                date = date,
                onDismiss = { showAiMealSheet = false },
                onQueued = { sending ->
                    showAiMealSheet = false
                    scope.launch { snackbarHostState.showSnackbar(if (sending) aiQueuedMessage else aiKeptMessage) }
                },
                onConnectAssistant = {
                    showAiMealSheet = false
                    navController.navigate("connect-claude")
                },
            )
        }

        if (isLoading) {
            DayLedgerSkeleton(Modifier.padding(padding))
        } else {
            PullToRefreshWrapper(
                onRefresh = { refreshManager.refreshAll(date) },
                modifier = Modifier.fillMaxSize().padding(padding),
            ) {
                LazyColumn(
                    state = listState,
                    modifier = Modifier.fillMaxSize().testTag("dayLogList"),
                    contentPadding =
                        PaddingValues(
                            start = Dimens.ScreenPadding,
                            top = 4.dp,
                            end = Dimens.ScreenPadding,
                            bottom = Dimens.ScreenPadding * 2,
                        ),
                ) {
                    items(items, key = { it.key }, contentType = { it::class }) { item ->
                        when (item) {
                            DayLogItem.Totals -> {
                                DayTotals(
                                    calories = visibleEntries.sumOf { it.resolvedCalories() },
                                    protein = visibleEntries.sumOf { it.resolvedProtein() },
                                    carbs = visibleEntries.sumOf { it.resolvedCarbs() },
                                    fat = visibleEntries.sumOf { it.resolvedFat() },
                                    fiber = visibleEntries.sumOf { it.resolvedFiber() },
                                    modifier = Modifier.padding(bottom = Dimens.CardGap),
                                )
                            }

                            DayLogItem.Search -> {
                                LedgerSearchField(
                                    value = searchQuery,
                                    onValueChange = { searchQuery = it },
                                    placeholder = stringResource(R.string.daylog_search_placeholder),
                                    leadingIcon = Icons.Default.Search,
                                    trailing =
                                        if (searchQuery.isNotEmpty()) {
                                            {
                                                HeaderIconAction(
                                                    Icons.Default.Clear,
                                                    stringResource(R.string.daylog_search_clear),
                                                    { searchQuery = "" },
                                                    tint = Ledger.colors.secondary,
                                                )
                                            }
                                        } else {
                                            null
                                        },
                                    modifier = Modifier.fillMaxWidth().padding(bottom = 4.dp),
                                )
                            }

                            is DayLogItem.MealHeader -> {
                                val name = mealTypeDisplayName(item.meal)
                                val add: @Composable () -> Unit = {
                                    PlannedStatus(item.planned)
                                    SectionIconAction(
                                        Icons.Default.Add,
                                        stringResource(R.string.dashboard_add_to_meal, name),
                                        {
                                            haptic(HapticFeedbackType.LongPress)
                                            addFoodForMeal = item.meal
                                        },
                                        tint = Ledger.colors.accent,
                                    )
                                }
                                Column(modifier = Modifier.padding(top = Dimens.HeaderGap)) {
                                    if (item.entries.isEmpty()) {
                                        SectionHeader(title = name) { add() }
                                    } else {
                                        SectionHeader(title = name, value = item.entries.sumOf { it.resolvedCalories() }.formatAsInt()) {
                                            add()
                                        }
                                    }
                                }
                            }

                            is DayLogItem.Row -> {
                                val entry = item.entry
                                Box(modifier = Modifier.animateItem()) {
                                    SwipeToDismissEntry(
                                        entry = entry,
                                        highlighted = entry.id == highlightedId,
                                        onDelete = {
                                            haptic(HapticFeedbackType.LongPress)
                                            viewModel.scheduleDelete(entry)
                                            scope.launch {
                                                val result =
                                                    snackbarHostState.showSnackbar(
                                                        message = context.getString(R.string.entry_deleted, entry.resolvedName()),
                                                        actionLabel = context.getString(R.string.undo),
                                                        duration = SnackbarDuration.Short,
                                                    )
                                                when (result) {
                                                    SnackbarResult.ActionPerformed -> viewModel.undoDelete(entry.id)
                                                    SnackbarResult.Dismissed -> viewModel.commitDelete(entry.id)
                                                }
                                            }
                                        },
                                        onClick = { editingEntryId = entry.id },
                                        divider = !item.last,
                                    )
                                }
                            }

                            is DayLogItem.Planned -> {
                                PlannedRow(
                                    item.meal,
                                    onClick = { plan.open(item.meal.id) },
                                    onLog = { plan.log(item.meal) },
                                    divider = !item.last,
                                )
                            }

                            is DayLogItem.MealFooter -> {
                                MacroChipRow(
                                    protein = item.entries.sumOf { it.resolvedProtein() },
                                    carbs = item.entries.sumOf { it.resolvedCarbs() },
                                    fat = item.entries.sumOf { it.resolvedFat() },
                                    fiber = item.entries.sumOf { it.resolvedFiber() },
                                    modifier = Modifier.padding(top = 8.dp),
                                )
                            }

                            DayLogItem.Empty -> {
                                DayLogEmpty(
                                    searchQuery = searchQuery,
                                    onCopy = { showCopyDialog = true },
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

/** "MONDAY, 30.11.2026" above "Today"; just the weekday when the title is already the date. */
@Composable
private fun dayLogEyebrow(date: LocalDate): String =
    if (dayLabel(date) == formatShortDate(date)) date.dayOfWeek.displayName(TextStyle.FULL) else formatHeaderDay(date)

@Composable
private fun DayLogEmpty(
    searchQuery: String,
    onCopy: () -> Unit,
) {
    Column(
        modifier = Modifier.fillMaxWidth().padding(top = Dimens.CardGap * 2),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Text(
            if (searchQuery.isBlank()) {
                stringResource(R.string.daylog_no_entries_for_day)
            } else {
                stringResource(R.string.daylog_search_no_results, searchQuery)
            },
            style = Ledger.type.bodyDense,
            color = Ledger.colors.secondary,
            textAlign = TextAlign.Center,
        )
        if (searchQuery.isBlank()) {
            SecondaryButton(onClick = onCopy, modifier = Modifier.fillMaxWidth()) {
                Icon(Icons.Default.ContentCopy, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(modifier = Modifier.width(8.dp))
                Text(stringResource(R.string.dashboard_copy_from_yesterday), maxLines = 1)
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SwipeToDismissEntry(
    entry: Entry,
    onDelete: () -> Unit,
    onClick: () -> Unit,
    onEdit: () -> Unit = onClick,
    highlighted: Boolean = false,
    divider: Boolean = true,
) {
    // Trailing swipe deletes, leading swipe edits — the same two directions the
    // iOS day log offers. Neither settles into a dismissed state; both fire an
    // action and snap back.
    val dismissState = rememberSwipeToDismissBoxState()
    val dismissScope = rememberCoroutineScope()

    SwipeToDismissBox(
        state = dismissState,
        onDismiss = { value ->
            when (value) {
                SwipeToDismissBoxValue.EndToStart -> onDelete()
                SwipeToDismissBoxValue.StartToEnd -> onEdit()
                else -> Unit
            }
            dismissScope.launch { dismissState.reset() }
        },
        backgroundContent = {
            val editing = dismissState.dismissDirection == SwipeToDismissBoxValue.StartToEnd
            Box(
                modifier =
                    Modifier
                        .fillMaxSize()
                        .background(Ledger.colors.raised)
                        .padding(horizontal = 16.dp),
                contentAlignment = if (editing) Alignment.CenterStart else Alignment.CenterEnd,
            ) {
                if (editing) {
                    Icon(Icons.Default.Edit, stringResource(R.string.daylog_edit_entry), tint = Ledger.colors.ink)
                } else {
                    Icon(Icons.Default.Delete, stringResource(R.string.daylog_delete_entry), tint = Ledger.colors.destructive)
                }
            }
        },
    ) {
        EntryListItem(entry, onClick, highlighted, divider)
    }
}

/**
 * An entry as a ledger line: its name with the servings ("1.2×") and brand as the suffix,
 * the time it was eaten and the calories right. A highlighted entry (opened from a "where
 * it's logged" list) sits on the raised fill for a moment.
 */
@Composable
fun EntryListItem(
    entry: Entry,
    onClick: () -> Unit,
    highlighted: Boolean = false,
    divider: Boolean = true,
) {
    val suffix =
        listOfNotNull(
            entry.servings.takeIf { it != 1.0 }?.let { "${formatLocalizedNumber(it, 2)}×" },
            entry.food?.brand?.takeIf { it.isNotBlank() },
        ).joinToString(" · ").ifEmpty { null }
    val background = if (highlighted) Ledger.colors.raised else Ledger.colors.ground
    EntryRow(
        entry = entry,
        suffix = suffix,
        onClick = onClick,
        divider = divider,
        modifier =
            if (highlighted) {
                Modifier
                    .horizontalBleed(12.dp)
                    .background(background, RoundedCornerShape(Dimens.ControlRadius))
                    .padding(horizontal = 12.dp)
            } else {
                Modifier.background(background)
            },
    )
}
