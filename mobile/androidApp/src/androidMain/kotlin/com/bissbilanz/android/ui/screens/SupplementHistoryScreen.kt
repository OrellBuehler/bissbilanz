package com.bissbilanz.android.ui.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CalendarToday
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.navigation.NavController
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.sync.RefreshManager
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.EmptyState
import com.bissbilanz.android.ui.components.Eyebrow
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.HeroFigure
import com.bissbilanz.android.ui.components.InlineSpinner
import com.bissbilanz.android.ui.components.LedgerBar
import com.bissbilanz.android.ui.components.LedgerDatePickerDialog
import com.bissbilanz.android.ui.components.PickerRow
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.ReviewSheetRequest
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.SectionStatus
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.formatDayMonth
import com.bissbilanz.android.util.formatShortDate
import com.bissbilanz.model.Supplement
import com.bissbilanz.model.SupplementHistoryEntry
import com.bissbilanz.repository.SupplementRepository
import com.bissbilanz.util.SupplementSchedule
import kotlinx.coroutines.launch
import kotlinx.datetime.*
import org.koin.compose.koinInject
import kotlin.math.roundToInt
import kotlin.time.Clock

private data class IngredientRow(
    val name: String,
    val detail: String,
)

private data class DayItem(
    val name: String,
    val summary: String,
    val ingredients: List<IngredientRow>,
)

private data class DayAdherence(
    val date: String,
    val taken: List<DayItem>,
    val missed: List<DayItem>,
)

private fun computeAdherence(
    history: List<SupplementHistoryEntry>,
    allSupplements: List<Supplement>,
    from: LocalDate,
    to: LocalDate,
    ingredientCountTemplate: String,
): List<DayAdherence> {
    val active = allSupplements.filter { it.isActive }
    if (active.isEmpty()) return emptyList()

    val logsByDate = mutableMapOf<String, MutableSet<String>>()
    for (entry in history) {
        logsByDate.getOrPut(entry.date) { mutableSetOf() }.add(entry.supplementId)
    }

    val days = mutableListOf<DayAdherence>()
    var current = to
    while (current >= from) {
        val dateStr = current.toString()
        val due =
            active.filter { s ->
                SupplementSchedule.isSupplementDue(s.scheduleType, s.scheduleDays, s.scheduleStartDate, current)
            }
        if (due.isNotEmpty()) {
            val takenIds = logsByDate[dateStr] ?: emptySet()

            fun Supplement.toItem(): DayItem {
                val ings = ingredients
                val summary =
                    when {
                        ings.isEmpty() -> ""
                        ings.size == 1 -> ings[0].food.ingredientsText.orEmpty()
                        else -> String.format(ingredientCountTemplate, ings.size)
                    }
                return DayItem(
                    name = name,
                    summary = summary,
                    ingredients =
                        ings.map { ing ->
                            IngredientRow(
                                name = ing.food.name,
                                detail = ing.food.ingredientsText.orEmpty(),
                            )
                        },
                )
            }
            days.add(
                DayAdherence(
                    date = dateStr,
                    taken = due.filter { takenIds.contains(it.id) }.map { it.toItem() },
                    missed = due.filter { !takenIds.contains(it.id) }.map { it.toItem() },
                ),
            )
        }
        current = current.minus(DatePeriod(days = 1))
    }
    return days
}

/**
 * Which supplements were taken on which day over a period: the share taken as the headline
 * figure, the period as two picker lines, then one ledger per day with a check (taken) or a
 * cross (missed) per supplement; a multi-ingredient one folds out its ingredients.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SupplementHistoryScreen(navController: NavController) {
    val supplementRepo: SupplementRepository = koinInject()
    val refreshManager: RefreshManager = koinInject()
    val errorReporter: ErrorReporter = koinInject()
    val scope = rememberCoroutineScope()
    val snackbarHostState = remember { SnackbarHostState() }
    var isLoading by remember { mutableStateOf(true) }

    val today = Clock.System.todayIn(TimeZone.currentSystemDefault())
    var fromDate by remember { mutableStateOf(today.minus(DatePeriod(days = 30))) }
    var toDate by remember { mutableStateOf(today) }
    var adherence by remember { mutableStateOf<List<DayAdherence>>(emptyList()) }
    var expandedItems by remember { mutableStateOf(setOf<String>()) }

    var showFromPicker by remember { mutableStateOf(false) }
    var showToPicker by remember { mutableStateOf(false) }

    val loadFailedMessage = stringResource(R.string.supplement_history_load_failed)
    val ingredientCountTemplate = stringResource(R.string.supplements_ingredient_count)

    val fetchData: suspend () -> Unit = {
        try {
            val history = supplementRepo.getHistory(fromDate.toString(), toDate.toString())
            val allSupplements = supplementRepo.getAllSupplements()
            adherence = computeAdherence(history, allSupplements, fromDate, toDate, ingredientCountTemplate)
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
            isLoading = false
            snackbarHostState.showSnackbar(loadFailedMessage)
        }
    }

    val loadData: suspend () -> Unit = {
        isLoading = true
        fetchData()
        isLoading = false
    }

    LaunchedEffect(Unit) { loadData() }
    // Debug-only: the design review capture of the date picker.
    ReviewSheetRequest("history-from", ready = !isLoading) { showFromPicker = true }

    if (showFromPicker) {
        LedgerDatePickerDialog(
            initialDate = fromDate,
            onDismiss = { showFromPicker = false },
            onConfirm = { fromDate = it },
        )
    }

    if (showToPicker) {
        LedgerDatePickerDialog(
            initialDate = toDate,
            onDismiss = { showToPicker = false },
            onConfirm = { toDate = it },
        )
    }

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            AppTopBar(
                scrollBehavior = scrollBehavior,
                title = stringResource(R.string.supplement_history_title),
                onBack = { navController.popBackStack() },
            )
        },
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
    ) { padding ->
        PullToRefreshWrapper(
            onRefresh = {
                refreshManager.refreshAll()
                fetchData()
            },
            modifier = Modifier.fillMaxSize().padding(padding),
        ) {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding =
                    PaddingValues(
                        start = Dimens.ScreenPadding,
                        top = 4.dp,
                        end = Dimens.ScreenPadding,
                        bottom = Dimens.ScreenPadding * 2,
                    ),
            ) {
                val due = adherence.sumOf { it.taken.size + it.missed.size }
                // Always the first item, even while empty: the list keeps its first visible item
                // in place, so a headline inserted above "period" later would be scrolled away.
                item(key = "headline") {
                    if (!isLoading && due > 0) {
                        val taken = adherence.sumOf { it.taken.size }
                        val share = taken.toFloat() / due
                        Column(modifier = Modifier.fillMaxWidth().padding(bottom = Dimens.CardGap + 8.dp)) {
                            Eyebrow("${formatDayMonth(fromDate)} – ${formatDayMonth(toDate)}")
                            Spacer(Modifier.height(4.dp))
                            HeroFigure(
                                value = "${(share * 100).roundToInt()}%",
                                unit = stringResource(R.string.ledger_supplement_history_taken_share, taken, due),
                                style = Ledger.type.figure,
                                color = Ledger.colors.ink,
                            )
                            Spacer(Modifier.height(12.dp))
                            LedgerBar(progress = share, color = Ledger.colors.positive, height = Dimens.HeroBarHeight)
                        }
                    }
                }

                item(key = "period") {
                    Column(modifier = Modifier.fillMaxWidth()) {
                        SectionHeader(stringResource(R.string.ledger_supplement_history_period))
                        PickerRow(
                            label = stringResource(R.string.supplement_history_from),
                            value = formatShortDate(fromDate),
                            onClick = { showFromPicker = true },
                            icon = Icons.Default.CalendarToday,
                        )
                        PickerRow(
                            label = stringResource(R.string.supplement_history_to),
                            value = formatShortDate(toDate),
                            onClick = { showToPicker = true },
                            icon = Icons.Default.CalendarToday,
                            divider = false,
                        )
                        Spacer(Modifier.height(14.dp))
                        PrimaryButton(
                            text = stringResource(R.string.supplement_history_filter),
                            onClick = { scope.launch { loadData() } },
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }

                if (isLoading) {
                    item(key = "loading") {
                        Box(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 32.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            InlineSpinner(color = Ledger.colors.ink, size = 22.dp)
                        }
                    }
                } else if (adherence.isEmpty()) {
                    item(key = "empty") {
                        EmptyState(stringResource(R.string.supplement_history_empty))
                    }
                } else {
                    items(adherence, key = { it.date }) { day ->
                        DayAdherenceLedger(
                            day = day,
                            expandedItems = expandedItems,
                            onToggleExpand = { key ->
                                expandedItems =
                                    if (expandedItems.contains(key)) {
                                        expandedItems - key
                                    } else {
                                        expandedItems + key
                                    }
                            },
                            modifier = Modifier.animateItem(),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun DayAdherenceLedger(
    day: DayAdherence,
    expandedItems: Set<String>,
    onToggleExpand: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val total = day.taken.size + day.missed.size
    Column(modifier = modifier.fillMaxWidth().padding(top = Dimens.CardGap + 8.dp)) {
        SectionHeader(formatShortDate(LocalDate.parse(day.date))) {
            SectionStatus(
                stringResource(R.string.supplements_taken_count, day.taken.size, total),
                color = if (day.missed.isEmpty()) Ledger.colors.positive else Ledger.colors.secondary,
            )
        }
        day.taken.forEachIndexed { index, item ->
            HistorySupplementRow(
                divider = index != day.taken.lastIndex || day.missed.isNotEmpty(),
                item = item,
                taken = true,
                itemKey = "${day.date}-taken-${item.name}",
                expandedItems = expandedItems,
                onToggleExpand = onToggleExpand,
            )
        }
        day.missed.forEachIndexed { index, item ->
            HistorySupplementRow(
                divider = index != day.missed.lastIndex,
                item = item,
                taken = false,
                itemKey = "${day.date}-missed-${item.name}",
                expandedItems = expandedItems,
                onToggleExpand = onToggleExpand,
            )
        }
    }
}

@Composable
private fun HistorySupplementRow(
    item: DayItem,
    taken: Boolean,
    itemKey: String,
    expandedItems: Set<String>,
    onToggleExpand: (String) -> Unit,
    divider: Boolean = true,
) {
    val hasIngredients = item.ingredients.size > 1
    val isExpanded = expandedItems.contains(itemKey)
    val secondary = Ledger.colors.secondary
    val suffixSize = Ledger.type.label.fontSize

    Column {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = Dimens.RowHeight)
                    .then(
                        if (hasIngredients) {
                            Modifier.clickable(role = Role.Button) { onToggleExpand(itemKey) }.heightIn(min = Dimens.TouchTarget)
                        } else {
                            Modifier
                        },
                    ).padding(vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Icon(
                imageVector = if (taken) Icons.Default.Check else Icons.Default.Close,
                contentDescription = stringResource(if (taken) R.string.supplement_history_taken else R.string.supplement_history_missed),
                tint = if (taken) Ledger.colors.positive else Ledger.colors.destructive,
                modifier = Modifier.size(16.dp),
            )
            Text(
                buildAnnotatedString {
                    append(item.name)
                    if (item.summary.isNotBlank()) {
                        append(" ")
                        withStyle(SpanStyle(fontSize = suffixSize, color = secondary)) { append(item.summary) }
                    }
                },
                style = Ledger.type.bodyDense,
                color = if (taken) Ledger.colors.ink else Ledger.colors.secondary,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            if (hasIngredients) {
                Icon(
                    imageVector = Icons.Default.ExpandMore,
                    contentDescription = stringResource(R.string.supplement_history_toggle_ingredients),
                    modifier = Modifier.size(18.dp).rotate(if (isExpanded) 180f else 0f),
                    tint = Ledger.colors.secondary,
                )
            }
        }

        AnimatedVisibility(visible = hasIngredients && isExpanded) {
            Column(modifier = Modifier.padding(start = 26.dp, bottom = 8.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                item.ingredients.forEach { ing ->
                    val label =
                        if (ing.detail.isBlank()) ing.name else "${ing.name} — ${ing.detail}"
                    Text(label, style = Ledger.type.label, color = Ledger.colors.secondary)
                }
            }
        }
        if (divider) HairlineRule()
    }
}
