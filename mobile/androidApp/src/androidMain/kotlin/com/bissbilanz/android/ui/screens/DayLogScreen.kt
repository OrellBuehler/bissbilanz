package com.bissbilanz.android.ui.screens

import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Clear
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.*
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.*
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.android.R
import com.bissbilanz.android.chat.ViewedDiaryDay
import com.bissbilanz.android.navigation.PendingLogConfirmation
import com.bissbilanz.android.sync.RefreshManager
import com.bissbilanz.android.ui.components.AddFoodSheet
import com.bissbilanz.android.ui.components.AiMealSheet
import com.bissbilanz.android.ui.components.AppCard
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.DayLogSkeleton
import com.bissbilanz.android.ui.components.EntryEditSheet
import com.bissbilanz.android.ui.components.LedgerFab
import com.bissbilanz.android.ui.components.MacroChipRow
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.mealTypeDisplayName
import com.bissbilanz.android.ui.theme.*
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.viewmodels.DayLogViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.android.util.dayLabel
import com.bissbilanz.android.util.formatShortDate
import com.bissbilanz.mode.AppMode
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.model.Entry
import com.bissbilanz.util.formatAsInt
import com.bissbilanz.util.mealForCurrentTime
import com.bissbilanz.util.mealTypes
import com.bissbilanz.util.normalizeMealType
import com.bissbilanz.util.resolvedCalories
import com.bissbilanz.util.resolvedCarbs
import com.bissbilanz.util.resolvedFat
import com.bissbilanz.util.resolvedName
import com.bissbilanz.util.resolvedProtein
import com.bissbilanz.util.toDisplayString
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.datetime.*
import kotlinx.datetime.LocalDate
import org.koin.androidx.compose.koinViewModel
import org.koin.compose.koinInject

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
    val scope = rememberCoroutineScope()

    val listState = rememberLazyListState()
    var highlightedId by remember { mutableStateOf<String?>(null) }
    var handledHighlightId by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(date) {
        viewModel.loadEntries(date)
    }

    UiMessageSnackbar(snackbarMessage, snackbarHostState, viewModel::clearSnackbar)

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
    val mealGroups = remember(matchingEntries) { matchingEntries.groupBy { normalizeMealType(it.mealType) } }
    val sortedMeals =
        remember(mealGroups) {
            mealTypes.filter { mealGroups.containsKey(it) } +
                mealGroups.keys.filter { it !in mealTypes }
        }

    // Index of the highlighted entry among the LazyColumn items: the optional search
    // field, then per meal one header item followed by its entries.
    val highlightIndex =
        remember(sortedMeals, mealGroups, visibleEntries, searchQuery, highlightEntryId) {
            if (highlightEntryId == null) return@remember null
            var index = if (visibleEntries.isNotEmpty() || searchQuery.isNotEmpty()) 1 else 0
            for (meal in sortedMeals) {
                val mealEntries = mealGroups[meal] ?: continue
                index += 1
                val position = mealEntries.indexOfFirst { it.id == highlightEntryId }
                if (position >= 0) return@remember index + position
                index += mealEntries.size
            }
            null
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
        val parsedDate = LocalDate.parse(date)
        val previousDay = parsedDate.minus(1, DateTimeUnit.DAY)
        val yesterday = previousDay.toString()
        AlertDialog(
            onDismissRequest = { showCopyDialog = false },
            title = { Text(stringResource(R.string.dashboard_copy_from_yesterday)) },
            text = {
                Text(stringResource(R.string.daylog_copy_dialog_text, formatShortDate(previousDay), formatShortDate(parsedDate)))
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        showCopyDialog = false
                        scope.launch {
                            val count = viewModel.copyEntries(yesterday, date)
                            val message =
                                when (count) {
                                    null -> context.getString(R.string.dashboard_copy_error)
                                    0 -> context.getString(R.string.daylog_no_entries_to_copy)
                                    else -> context.resources.getQuantityString(R.plurals.daylog_copied_entries, count, count)
                                }
                            if (count != null && count > 0) viewModel.loadEntries(date, force = true)
                            snackbarHostState.showSnackbar(message)
                        }
                    },
                ) {
                    Text(stringResource(R.string.dashboard_copy))
                }
            },
            dismissButton = {
                TextButton(onClick = { showCopyDialog = false }) { Text(stringResource(R.string.dialog_cancel)) }
            },
        )
    }

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            AppTopBar(
                scrollBehavior = scrollBehavior,
                title = dayLabel(LocalDate.parse(date)),
                onBack = { navController.popBackStack() },
                actions = {
                    // Queuing a meal for the assistant needs the server, so it is
                    // hidden in local mode — same rule as the dashboard and iOS.
                    if (!isLocalMode) {
                        IconButton(onClick = { showAiMealSheet = true }) {
                            Icon(Icons.Default.AutoAwesome, stringResource(R.string.ai_task_content_desc))
                        }
                    }
                    IconButton(onClick = { showCopyDialog = true }) {
                        Icon(Icons.Default.ContentCopy, stringResource(R.string.dashboard_copy_from_yesterday))
                    }
                    IconButton(onClick = { showQuickAddSheet = true }) {
                        Icon(Icons.Default.Edit, stringResource(R.string.daylog_quick_add))
                    }
                },
            )
        },
        floatingActionButton = {
            LedgerFab(
                // Logs to the day on screen, not today — the food search tab always logs today.
                onClick = {
                    haptic(HapticFeedbackType.LongPress)
                    addFoodForMeal = mealForCurrentTime()
                },
            ) {
                Icon(Icons.Default.Add, stringResource(R.string.dashboard_add_entry))
            }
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
                onLogged = {
                    addFoodForMeal = null
                    viewModel.loadEntries(date, force = true)
                },
            )
        }

        if (showAiMealSheet) {
            AiMealSheet(
                date = date,
                onDismiss = { showAiMealSheet = false },
                onQueued = {
                    showAiMealSheet = false
                    scope.launch { snackbarHostState.showSnackbar(aiQueuedMessage) }
                },
                onConnectAssistant = {
                    showAiMealSheet = false
                    navController.navigate("connect-claude")
                },
            )
        }

        if (isLoading) {
            DayLogSkeleton(Modifier.padding(padding))
        } else {
            PullToRefreshWrapper(
                onRefresh = { refreshManager.refreshAll(date) },
                modifier = Modifier.fillMaxSize().padding(padding),
            ) {
                LazyColumn(
                    state = listState,
                    modifier = Modifier.fillMaxSize().testTag("dayLogList"),
                    verticalArrangement = Arrangement.spacedBy(Dimens.ListGap),
                    contentPadding =
                        PaddingValues(
                            start = Dimens.ScreenPadding,
                            top = Dimens.ListGap,
                            end = Dimens.ScreenPadding,
                            bottom = Dimens.FabClearance,
                        ),
                ) {
                    if (visibleEntries.isNotEmpty() || searchQuery.isNotEmpty()) {
                        item(key = "search", contentType = "search") {
                            Spacer(modifier = Modifier.height(8.dp))
                            OutlinedTextField(
                                value = searchQuery,
                                onValueChange = { searchQuery = it },
                                placeholder = { Text(stringResource(R.string.daylog_search_placeholder)) },
                                leadingIcon = {
                                    Icon(Icons.Default.Search, stringResource(R.string.food_search_icon_desc))
                                },
                                trailingIcon = {
                                    if (searchQuery.isNotEmpty()) {
                                        IconButton(onClick = { searchQuery = "" }) {
                                            Icon(Icons.Default.Clear, stringResource(R.string.daylog_search_clear))
                                        }
                                    }
                                },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                    }

                    if (matchingEntries.isEmpty()) {
                        item(key = "empty", contentType = "empty") {
                            Box(
                                modifier = Modifier.fillMaxWidth().padding(vertical = 48.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(
                                    if (searchQuery.isBlank()) {
                                        stringResource(R.string.daylog_no_entries_for_day)
                                    } else {
                                        stringResource(R.string.daylog_search_no_results, searchQuery)
                                    },
                                    style = MaterialTheme.typography.bodyLarge,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    } else {
                        sortedMeals.forEach { meal ->
                            val mealEntries = mealGroups[meal] ?: return@forEach

                            val mealCalories = mealEntries.sumOf { it.resolvedCalories() }
                            val mealProtein = mealEntries.sumOf { it.resolvedProtein() }
                            val mealCarbs = mealEntries.sumOf { it.resolvedCarbs() }
                            val mealFat = mealEntries.sumOf { it.resolvedFat() }

                            item(key = "header-$meal", contentType = "header") {
                                Spacer(modifier = Modifier.height(8.dp))
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(
                                        mealTypeDisplayName(meal),
                                        style = MaterialTheme.typography.titleMedium,
                                        fontWeight = FontWeight.SemiBold,
                                        modifier = Modifier.weight(1f),
                                    )
                                    Text(
                                        stringResource(R.string.format_kcal, mealCalories.formatAsInt()),
                                        style = MaterialTheme.typography.titleSmall,
                                        color = CaloriesBlue.macroTextTone(),
                                        fontWeight = FontWeight.Bold,
                                    )
                                }
                                MacroChipRow(
                                    protein = mealProtein,
                                    carbs = mealCarbs,
                                    fat = mealFat,
                                    modifier = Modifier.padding(bottom = 4.dp),
                                )
                            }
                            items(mealEntries, key = { it.id }, contentType = { "entry" }) { entry ->
                                Box(
                                    modifier =
                                        Modifier
                                            .animateItem()
                                            .padding(vertical = 2.dp)
                                            .then(
                                                if (entry.id == highlightedId) {
                                                    Modifier.border(2.dp, MaterialTheme.colorScheme.primary, MaterialTheme.shapes.medium)
                                                } else {
                                                    Modifier
                                                },
                                            ),
                                ) {
                                    SwipeToDismissEntry(
                                        entry = entry,
                                        onDelete = {
                                            haptic(HapticFeedbackType.LongPress)
                                            val deletedEntry = entry
                                            viewModel.scheduleDelete(deletedEntry)
                                            scope.launch {
                                                val result =
                                                    snackbarHostState.showSnackbar(
                                                        message = context.getString(R.string.entry_deleted, deletedEntry.resolvedName()),
                                                        actionLabel = context.getString(R.string.undo),
                                                        duration = SnackbarDuration.Short,
                                                    )
                                                when (result) {
                                                    SnackbarResult.ActionPerformed -> viewModel.undoDelete(deletedEntry.id)
                                                    SnackbarResult.Dismissed -> viewModel.commitDelete(deletedEntry.id)
                                                }
                                            }
                                        },
                                        onClick = {
                                            editingEntryId = entry.id
                                        },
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

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SwipeToDismissEntry(
    entry: Entry,
    onDelete: () -> Unit,
    onClick: () -> Unit,
    onEdit: () -> Unit = onClick,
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
            val deleting = dismissState.targetValue == SwipeToDismissBoxValue.EndToStart
            val editing = dismissState.targetValue == SwipeToDismissBoxValue.StartToEnd
            val color by animateColorAsState(
                when {
                    deleting -> MaterialTheme.colorScheme.errorContainer
                    editing -> MaterialTheme.colorScheme.secondaryContainer
                    else -> MaterialTheme.colorScheme.surface
                },
                label = "bg",
            )
            Box(
                modifier =
                    Modifier
                        .fillMaxSize()
                        .background(color)
                        .padding(horizontal = 20.dp),
                contentAlignment = if (editing) Alignment.CenterStart else Alignment.CenterEnd,
            ) {
                if (editing) {
                    Icon(
                        Icons.Default.Edit,
                        stringResource(R.string.daylog_edit_entry),
                        tint = MaterialTheme.colorScheme.onSecondaryContainer,
                    )
                } else {
                    Icon(
                        Icons.Default.Delete,
                        stringResource(R.string.daylog_delete_entry),
                        tint = MaterialTheme.colorScheme.onErrorContainer,
                    )
                }
            }
        },
    ) {
        EntryListItem(entry, onClick)
    }
}

@Composable
fun EntryListItem(
    entry: Entry,
    onClick: () -> Unit,
) {
    val name = entry.resolvedName()
    val calories = entry.resolvedCalories()
    val protein = entry.resolvedProtein()

    AppCard(
        modifier = Modifier.fillMaxWidth(),
        onClick = onClick,
    ) {
        ListItem(
            colors = ListItemDefaults.colors(containerColor = Color.Transparent),
            headlineContent = { Text(name, maxLines = 1, overflow = TextOverflow.Ellipsis) },
            supportingContent = {
                Text(
                    stringResource(
                        R.string.daylog_entry_summary,
                        entry.servings.toDisplayString(),
                        calories.formatAsInt(),
                        protein.formatAsInt(),
                    ),
                )
            },
            trailingContent = {
                entry.food?.brand?.let {
                    Text(it, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            },
        )
    }
}
