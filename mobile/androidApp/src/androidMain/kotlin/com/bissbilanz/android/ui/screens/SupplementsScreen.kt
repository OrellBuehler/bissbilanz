package com.bissbilanz.android.ui.screens

import androidx.compose.animation.Crossfade
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import androidx.navigation.compose.currentBackStackEntryAsState
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.navigation.NAV_KEY_EDIT_SUPPLEMENT_ID
import com.bissbilanz.android.sync.RefreshManager
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.EmptyState
import com.bissbilanz.android.ui.components.HeaderIconAction
import com.bissbilanz.android.ui.components.HeroFigure
import com.bissbilanz.android.ui.components.LedgerBar
import com.bissbilanz.android.ui.components.LedgerCheckbox
import com.bissbilanz.android.ui.components.LedgerDetailRow
import com.bissbilanz.android.ui.components.LoadingScreen
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.ReviewSheetRequest
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.SectionIconAction
import com.bissbilanz.android.ui.components.SupplementEditSheet
import com.bissbilanz.android.ui.components.scheduleDisplayName
import com.bissbilanz.android.ui.components.timeOfDayDisplayName
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.rememberHaptic
import com.bissbilanz.model.Supplement
import com.bissbilanz.repository.SupplementRepository
import com.bissbilanz.util.SupplementSchedule
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.datetime.LocalDate
import kotlinx.datetime.TimeZone
import kotlinx.datetime.todayIn
import org.koin.compose.koinInject
import kotlin.time.Clock

// Single-ingredient supplements show the backing food's dosage label
// (e.g. "1000 IU"); multi-ingredient show an ingredient count summary.
@Composable
private fun dosageSummary(supplement: Supplement): String {
    val ings = supplement.ingredients
    return when {
        ings.isEmpty() -> ""
        ings.size == 1 -> ings[0].food.ingredientsText ?: ""
        else -> stringResource(R.string.supplements_ingredient_count, ings.size)
    }
}

/**
 * Supplements: how many of today's are taken as the headline figure over a bar, then
 * today's checklist as a ledger (tick a line to log it, the pencil to edit it, the
 * section's accent "+" to add one) and the inactive ones below.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SupplementsScreen(
    navController: NavController,
    showBack: Boolean = false,
) {
    val supplementRepo: SupplementRepository = koinInject()
    val refreshManager: RefreshManager = koinInject()
    val errorReporter: ErrorReporter = koinInject()
    val supplementsFlow = remember(supplementRepo) { supplementRepo.supplements() }
    // Null until the local list has been read, so "not loaded yet" is not mistaken for "none".
    val loadedSupplements by supplementsFlow.collectAsStateWithLifecycle<List<Supplement>?>(null)
    val supplements = loadedSupplements.orEmpty()
    var isLoading by remember { mutableStateOf(true) }
    val scope = rememberCoroutineScope()
    val snackbarHostState = remember { SnackbarHostState() }
    val haptic = rememberHaptic()
    val today = Clock.System.todayIn(TimeZone.currentSystemDefault()).toString()
    var takenIds by remember { mutableStateOf(setOf<String>()) }
    var pendingIds by remember { mutableStateOf(setOf<String>()) }
    var showCreateSheet by rememberSaveable { mutableStateOf(false) }
    var editingSupplementId by rememberSaveable { mutableStateOf<String?>(null) }
    val loadFailedMessage = stringResource(R.string.supplements_load_failed)
    val updateFailedMessage = stringResource(R.string.supplements_update_failed)

    ReviewSheetRequest("supplement-add") { showCreateSheet = true }

    // The Reminders screen deep-links here to edit a specific supplement's reminder
    // times, the same savedStateHandle relay the barcode scanner uses for its own
    // "create food from this barcode" handoff.
    val navBackStackEntry by navController.currentBackStackEntryAsState()
    LaunchedEffect(navBackStackEntry) {
        val id = navBackStackEntry?.savedStateHandle?.remove<String>(NAV_KEY_EDIT_SUPPLEMENT_ID)
        if (id != null) editingSupplementId = id
    }

    LaunchedEffect(Unit) {
        // The local checklist first, so a revisit shows the ticks at once instead of
        // all supplements as untaken until the server answers.
        try {
            takenIds = withContext(Dispatchers.IO) { supplementRepo.cachedChecklist(today) }.map { it.supplementId }.toSet()
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
        }
        val refreshFailed =
            try {
                supplementRepo.refresh()
                false
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                true
            }
        // The checklist must still come from the local logs when offline, otherwise every
        // supplement shows as untaken and ticking it logs a duplicate.
        try {
            val logs =
                if (refreshFailed) {
                    withContext(Dispatchers.IO) { supplementRepo.cachedChecklist(today) }
                } else {
                    supplementRepo.getChecklist(today)
                }
            takenIds = logs.map { it.supplementId }.toSet()
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
        }
        isLoading = false
        if (refreshFailed) snackbarHostState.showSnackbar(loadFailedMessage)
    }

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()
    val openCreate = {
        haptic(HapticFeedbackType.LongPress)
        showCreateSheet = true
    }

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            AppTopBar(
                scrollBehavior = scrollBehavior,
                title = stringResource(R.string.chart_supplements),
                onBack = if (showBack) ({ navController.popBackStack() }) else null,
                actions = {
                    HeaderIconAction(
                        Icons.Default.DateRange,
                        stringResource(R.string.calendar_title),
                        { navController.navigate("supplement-history") },
                    )
                },
            )
        },
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
    ) { padding ->
        if (showCreateSheet) {
            SupplementEditSheet(
                supplementId = null,
                onDismiss = { showCreateSheet = false },
                onSaved = { showCreateSheet = false },
            )
        }

        if (editingSupplementId != null) {
            SupplementEditSheet(
                supplementId = editingSupplementId,
                onDismiss = { editingSupplementId = null },
                onSaved = { editingSupplementId = null },
            )
        }

        PullToRefreshWrapper(
            onRefresh = {
                refreshManager.refreshAll()
                try {
                    takenIds = supplementRepo.getChecklist(today).map { it.supplementId }.toSet()
                } catch (e: Exception) {
                    if (e is kotlinx.coroutines.CancellationException) throw e
                    errorReporter.captureException(e)
                }
            },
            modifier = Modifier.fillMaxSize().padding(padding),
        ) {
            val showSpinner = loadedSupplements == null || (supplements.isEmpty() && isLoading)
            Crossfade(targetState = showSpinner, label = "supplements") { loading ->
                if (loading) {
                    LoadingScreen()
                } else if (supplements.isEmpty()) {
                    EmptyState(
                        stringResource(R.string.supplements_empty),
                        action = {
                            PrimaryButton(
                                text = stringResource(R.string.supplements_add),
                                onClick = openCreate,
                            )
                        },
                    )
                } else {
                    val todayDate = LocalDate.parse(today)
                    val (activeSupplements, notDueSupplements) =
                        supplements.filter { it.isActive }.partition { SupplementSchedule.isDueOn(it, todayDate) }
                    val takenCount = activeSupplements.count { it.id in takenIds }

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
                        item(key = "headline") {
                            Column(modifier = Modifier.fillMaxWidth()) {
                                HeroFigure(
                                    value = "$takenCount/${activeSupplements.size}",
                                    unit = stringResource(R.string.ledger_supplements_taken_today),
                                    style = Ledger.type.figure,
                                    color = Ledger.colors.ink,
                                )
                                if (activeSupplements.isNotEmpty()) {
                                    Spacer(Modifier.height(12.dp))
                                    LedgerBar(
                                        progress = takenCount.toFloat() / activeSupplements.size.toFloat(),
                                        color = Ledger.colors.positive,
                                        height = Dimens.HeroBarHeight,
                                    )
                                }
                            }
                        }

                        item(key = "checklist-header") {
                            SectionHeader(
                                stringResource(R.string.supplements_today_checklist),
                                modifier = Modifier.padding(top = Dimens.CardGap + 8.dp),
                            ) {
                                SectionIconAction(
                                    Icons.Default.Add,
                                    stringResource(R.string.supplements_add),
                                    openCreate,
                                    tint = Ledger.colors.accent,
                                )
                            }
                        }

                        itemsIndexed(activeSupplements, key = { _, supplement -> supplement.id }) { index, supplement ->
                            val isTaken = takenIds.contains(supplement.id)
                            SupplementChecklistItem(
                                supplement = supplement,
                                isTaken = isTaken,
                                onEdit = { editingSupplementId = supplement.id },
                                modifier = Modifier.animateItem(),
                                divider = index != activeSupplements.lastIndex,
                                onToggle = toggle@{
                                    if (supplement.id in pendingIds) return@toggle
                                    pendingIds = pendingIds + supplement.id
                                    haptic(HapticFeedbackType.LongPress)
                                    takenIds =
                                        if (isTaken) takenIds - supplement.id else takenIds + supplement.id
                                    scope.launch {
                                        try {
                                            if (isTaken) {
                                                supplementRepo.unlogSupplement(supplement.id, today)
                                            } else {
                                                supplementRepo.logSupplement(supplement.id, today)
                                            }
                                        } catch (e: Exception) {
                                            if (e is kotlinx.coroutines.CancellationException) throw e
                                            takenIds =
                                                if (isTaken) takenIds + supplement.id else takenIds - supplement.id
                                            errorReporter.captureException(e)
                                            pendingIds = pendingIds - supplement.id
                                            snackbarHostState.showSnackbar(updateFailedMessage)
                                        }
                                        pendingIds = pendingIds - supplement.id
                                    }
                                },
                            )
                        }

                        if (notDueSupplements.isNotEmpty()) {
                            item(key = "not-due-header") {
                                SectionHeader(
                                    stringResource(R.string.supplements_not_due_today),
                                    modifier = Modifier.padding(top = Dimens.CardGap + 8.dp),
                                )
                            }
                            itemsIndexed(notDueSupplements, key = { _, supplement -> supplement.id }) { index, supplement ->
                                LedgerDetailRow(
                                    title = supplement.name,
                                    subtitle =
                                        listOfNotNull(
                                            scheduleDisplayName(supplement.scheduleType, supplement.scheduleDays),
                                            supplement.timeOfDay?.let { timeOfDayDisplayName(it.value) },
                                        ).joinToString(" · "),
                                    onClick = { editingSupplementId = supplement.id },
                                    onClickLabel = stringResource(R.string.supplements_edit),
                                    modifier = Modifier.animateItem(),
                                    divider = index != notDueSupplements.lastIndex,
                                )
                            }
                        }

                        val inactiveSupplements = supplements.filter { !it.isActive }
                        if (inactiveSupplements.isNotEmpty()) {
                            item(key = "inactive-header") {
                                SectionHeader(
                                    stringResource(R.string.supplements_inactive),
                                    modifier = Modifier.padding(top = Dimens.CardGap + 8.dp),
                                )
                            }
                            itemsIndexed(inactiveSupplements, key = { _, supplement -> supplement.id }) { index, supplement ->
                                LedgerDetailRow(
                                    title = supplement.name,
                                    titleColor = Ledger.colors.secondary,
                                    subtitle = dosageSummary(supplement),
                                    modifier = Modifier.animateItem(),
                                    divider = index != inactiveSupplements.lastIndex,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

/**
 * One supplement of today's checklist as a ledger line: a checkbox, the name with its
 * dosage, the schedule (and a multi-ingredient one's ingredients) under it, and a pencil
 * to edit. The whole line ticks it; a taken one is struck through in the secondary colour.
 */
@Composable
fun SupplementChecklistItem(
    supplement: Supplement,
    isTaken: Boolean,
    onToggle: () -> Unit,
    onEdit: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
    divider: Boolean = true,
) {
    val schedule =
        listOfNotNull(
            scheduleDisplayName(supplement.scheduleType, supplement.scheduleDays),
            supplement.timeOfDay?.let { timeOfDayDisplayName(it.value) },
        ).joinToString(" · ")
    val ings = supplement.ingredients
    val ingredients =
        if (ings.size > 1) {
            ings.joinToString(", ") { ing ->
                val label = ing.food.ingredientsText
                if (label.isNullOrBlank()) ing.food.name else "${ing.food.name} $label"
            }
        } else {
            null
        }
    LedgerDetailRow(
        title = supplement.name,
        titleSuffix = dosageSummary(supplement).ifBlank { null },
        titleStyle =
            if (isTaken) Ledger.type.bodyDense.copy(textDecoration = TextDecoration.LineThrough) else Ledger.type.bodyDense,
        titleColor = if (isTaken) Ledger.colors.secondary else Ledger.colors.ink,
        subtitle = listOfNotNull(schedule.ifBlank { null }, ingredients).joinToString("\n"),
        subtitleMaxLines = 3,
        modifier =
            modifier.toggleable(
                value = isTaken,
                role = Role.Checkbox,
                onValueChange = { onToggle() },
            ),
        divider = divider,
        leading = { LedgerCheckbox(checked = isTaken) },
        trailing = {
            onEdit?.let {
                HeaderIconAction(Icons.Default.Edit, stringResource(R.string.supplements_edit), it, tint = Ledger.colors.secondary)
            }
        },
    )
}
