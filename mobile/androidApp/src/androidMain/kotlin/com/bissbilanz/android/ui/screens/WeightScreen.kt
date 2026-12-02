package com.bissbilanz.android.ui.screens

import androidx.compose.animation.Crossfade
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.CalendarToday
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.ErrorReporter
import com.bissbilanz.analytics.WEIGHT_PROJECTION_WINDOW_DAYS
import com.bissbilanz.analytics.WeightChartInput
import com.bissbilanz.analytics.WeightProjections
import com.bissbilanz.analytics.weightProjections
import com.bissbilanz.android.R
import com.bissbilanz.android.health.HealthConnectService
import com.bissbilanz.android.health.HealthSyncPreferences
import com.bissbilanz.android.tips.HelpSlugs
import com.bissbilanz.android.tips.HintCard
import com.bissbilanz.android.tips.TipIds
import com.bissbilanz.android.tips.TipStore
import com.bissbilanz.android.tips.openHelp
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.DialogAction
import com.bissbilanz.android.ui.components.DialogActionTone
import com.bissbilanz.android.ui.components.EmptyState
import com.bissbilanz.android.ui.components.Eyebrow
import com.bissbilanz.android.ui.components.HeaderIconAction
import com.bissbilanz.android.ui.components.HeroFigure
import com.bissbilanz.android.ui.components.LedgerAlertDialog
import com.bissbilanz.android.ui.components.LedgerDatePickerDialog
import com.bissbilanz.android.ui.components.LedgerDetailRow
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.LedgerTextArea
import com.bissbilanz.android.ui.components.LoadingScreen
import com.bissbilanz.android.ui.components.MacroColumn
import com.bissbilanz.android.ui.components.MacroColumns
import com.bissbilanz.android.ui.components.NumberFieldRow
import com.bissbilanz.android.ui.components.PickerRow
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.ReviewSheetRequest
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.SectionTextAction
import com.bissbilanz.android.ui.components.SegmentedRange
import com.bissbilanz.android.ui.components.WeightTrendChart
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.rememberHaptic
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.android.ui.viewmodels.WeightViewModel
import com.bissbilanz.android.util.formatIsoDate
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.android.util.headerDayLabel
import com.bissbilanz.android.util.toEditableString
import com.bissbilanz.model.WeightCreate
import com.bissbilanz.model.WeightEntry
import com.bissbilanz.model.WeightTrendEntry
import com.bissbilanz.model.WeightUpdate
import com.bissbilanz.repository.WeightRepository
import com.bissbilanz.util.WeightField
import com.bissbilanz.util.toLocalizedDoubleOrNull
import kotlinx.coroutines.launch
import kotlinx.datetime.LocalDate
import kotlinx.datetime.TimeZone
import kotlinx.datetime.todayIn
import org.koin.androidx.compose.koinViewModel
import org.koin.compose.koinInject
import kotlin.math.abs
import kotlin.time.Clock

/**
 * The weight log: the latest weight as the headline figure with the trend, change and
 * projection beside it as columns, the trend chart over the chosen range, the target as a
 * ledger, then every entry (tap to edit, the bin to delete). New weights come from the
 * header's accent "+".
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WeightScreen(
    navController: NavController,
    showBack: Boolean = false,
) {
    val viewModel: WeightViewModel = koinViewModel()
    val weightRepo: WeightRepository = koinInject()
    val errorReporter: ErrorReporter = koinInject()
    val tipStore: TipStore = koinInject()
    val healthConnect: HealthConnectService = koinInject()
    val healthSyncPrefs: HealthSyncPreferences = koinInject()
    val context = LocalContext.current
    // Read once per screen visit, like HealthConnectScreen's own toggles — this is not
    // a live sync target, just a one-time nudge to try the real thing.
    val healthConnectTipEligible =
        remember { healthConnect.isAvailable() && !healthSyncPrefs.readWeight }
    val dismissedTipIds by tipStore.dismissedIds.collectAsStateWithLifecycle()
    val showHealthConnectTip = healthConnectTipEligible && TipIds.HEALTH_CONNECT_WEIGHT !in dismissedTipIds
    val trendData by viewModel.trendData.collectAsStateWithLifecycle()
    val entries by viewModel.entries.collectAsStateWithLifecycle()
    val selectedRange by viewModel.selectedRange.collectAsStateWithLifecycle()
    val projectionDays by viewModel.projectionDays.collectAsStateWithLifecycle()
    val isLoading by viewModel.isLoading.collectAsStateWithLifecycle()
    val goals by viewModel.goals.collectAsStateWithLifecycle()
    val snackbarMessage by viewModel.snackbarMessage.collectAsStateWithLifecycle()

    var showAddDialog by rememberSaveable { mutableStateOf(false) }
    var showTargetDialog by rememberSaveable { mutableStateOf(false) }
    var entryToDeleteId by rememberSaveable { mutableStateOf<String?>(null) }
    var entryToEditId by rememberSaveable { mutableStateOf<String?>(null) }
    val entryToDelete = entries.find { it.id == entryToDeleteId }
    val entryToEdit = entries.find { it.id == entryToEditId }
    val scope = rememberCoroutineScope()
    val snackbarHostState = remember { SnackbarHostState() }
    val haptic = rememberHaptic()

    UiMessageSnackbar(snackbarMessage, snackbarHostState, viewModel::clearSnackbar)
    ReviewSheetRequest("weight-log") { showAddDialog = true }

    val projections =
        remember(entries) {
            weightProjections(entries.map { WeightChartInput(date = it.entryDate, weightKg = it.weightKg, loggedAt = it.loggedAt) })
        }

    val ranges = listOf("7d", "30d", "90d", stringResource(R.string.weight_range_all))
    val projectionOptions = listOf(0, 14, 30, 60)
    val projectionLabels = listOf(stringResource(R.string.weight_projection_off), "14d", "30d", "60d")

    val loggedMessage = stringResource(R.string.weight_logged_success)
    val logFailedMessage = stringResource(R.string.weight_log_failed)
    val updatedMessage = stringResource(R.string.weight_update_success)
    val updateFailedMessage = stringResource(R.string.weight_update_failed)
    val deleteFailedMessage = stringResource(R.string.sleep_delete_failed)

    if (showTargetDialog) {
        WeightTargetDialog(
            initialTargetKg = goals?.targetWeightKg,
            initialTargetDate = goals?.targetDate,
            onDismiss = { showTargetDialog = false },
            onSave = { kg, date ->
                viewModel.setTarget(kg, date)
                showTargetDialog = false
            },
        )
    }

    if (showAddDialog) {
        AddWeightDialog(
            onDismiss = { showAddDialog = false },
            onSave = { weight, notes ->
                haptic(HapticFeedbackType.LongPress)
                scope.launch {
                    try {
                        val today = Clock.System.todayIn(TimeZone.currentSystemDefault()).toString()
                        weightRepo.createEntry(WeightCreate(weightKg = weight, entryDate = today, notes = notes.ifBlank { null }))
                        viewModel.refreshTrend()
                        snackbarHostState.showSnackbar(loggedMessage)
                    } catch (e: Exception) {
                        if (e is kotlinx.coroutines.CancellationException) throw e
                        errorReporter.captureException(e)
                        snackbarHostState.showSnackbar(logFailedMessage)
                    }
                }
                showAddDialog = false
            },
        )
    }

    entryToEdit?.let { entry ->
        EditWeightDialog(
            entry = entry,
            onDismiss = { entryToEditId = null },
            onSave = { weight, notes ->
                scope.launch {
                    try {
                        weightRepo.updateEntry(
                            entry.id,
                            WeightUpdate(weightKg = weight, notes = notes.ifBlank { null }),
                            if (entry.notes != null && notes.isBlank()) setOf(WeightField.NOTES) else emptySet(),
                        )
                        viewModel.refreshTrend()
                        snackbarHostState.showSnackbar(updatedMessage)
                    } catch (e: Exception) {
                        if (e is kotlinx.coroutines.CancellationException) throw e
                        errorReporter.captureException(e)
                        snackbarHostState.showSnackbar(updateFailedMessage)
                    }
                }
                entryToEditId = null
            },
        )
    }

    entryToDelete?.let { entry ->
        LedgerAlertDialog(
            onDismissRequest = { entryToDeleteId = null },
            title = stringResource(R.string.weight_delete_title),
            body = { Text(stringResource(R.string.weight_delete_text, formatIsoDate(entry.entryDate))) },
            confirmButton = {
                DialogAction(stringResource(R.string.action_delete), tone = DialogActionTone.Destructive, onClick = {
                    scope.launch {
                        try {
                            weightRepo.deleteEntry(entry.id)
                            viewModel.refreshTrend()
                        } catch (e: Exception) {
                            if (e is kotlinx.coroutines.CancellationException) throw e
                            errorReporter.captureException(e)
                            snackbarHostState.showSnackbar(deleteFailedMessage)
                        }
                    }
                    entryToDeleteId = null
                })
            },
            dismissButton = {
                DialogAction(
                    stringResource(R.string.dialog_cancel),
                    { entryToDeleteId = null },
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
                title = stringResource(R.string.weight_screen_title),
                onBack = if (showBack) ({ navController.popBackStack() }) else null,
                actions = {
                    HeaderIconAction(
                        Icons.Default.Add,
                        stringResource(R.string.weight_add_content_desc),
                        {
                            haptic(HapticFeedbackType.LongPress)
                            showAddDialog = true
                        },
                        tint = Ledger.colors.accent,
                    )
                },
            )
        },
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
    ) { padding ->
        PullToRefreshWrapper(
            onRefresh = { viewModel.refresh() },
            modifier = Modifier.fillMaxSize().padding(padding),
        ) {
            Crossfade(targetState = isLoading && entries.isEmpty(), label = "weight") { loading ->
                if (loading) {
                    LoadingScreen()
                } else if (entries.isEmpty() && trendData.isEmpty()) {
                    EmptyState(stringResource(R.string.weight_empty))
                } else {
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
                        if (showHealthConnectTip) {
                            item(key = "health-connect-tip") {
                                HintCard(
                                    title = stringResource(R.string.tip_health_connect_weight_title),
                                    text = stringResource(R.string.tip_health_connect_weight_text),
                                    onLearnMore = {
                                        openHelp(context, HelpSlugs.MOBILE_EXTRAS)
                                        tipStore.dismiss(TipIds.HEALTH_CONNECT_WEIGHT)
                                    },
                                    onDismiss = { tipStore.dismiss(TipIds.HEALTH_CONNECT_WEIGHT) },
                                    modifier = Modifier.padding(bottom = Dimens.CardGap),
                                )
                            }
                        }

                        item(key = "headline") {
                            WeightHeadline(latest = entries.firstOrNull(), trendData = trendData)
                        }

                        projections?.let {
                            item(key = "projected") {
                                WeightProjectionSection(it, modifier = Modifier.padding(top = Dimens.CardGap + 8.dp))
                            }
                        }

                        item(key = "chart") {
                            Column(modifier = Modifier.padding(top = Dimens.CardGap)) {
                                SegmentedRange(
                                    options = ranges,
                                    selectedIndex = selectedRange,
                                    onSelect = { viewModel.selectRange(it) },
                                    segmentWidth = 52.dp,
                                )
                                if (trendData.isNotEmpty()) {
                                    Spacer(Modifier.height(16.dp))
                                    WeightTrendChart(
                                        trendData = trendData,
                                        projectionDays = projectionDays,
                                        modifier = Modifier.fillMaxWidth().height(220.dp),
                                    )
                                    Spacer(Modifier.height(10.dp))
                                    WeightChartLegend(showProjection = projectionDays > 0 && trendData.size >= 3)
                                }
                                if (trendData.size >= 3) {
                                    Spacer(Modifier.height(8.dp))
                                    LedgerRow(
                                        label = stringResource(R.string.ledger_weight_projection),
                                        minHeight = 52.dp,
                                        trailing = {
                                            SegmentedRange(
                                                options = projectionLabels,
                                                selectedIndex = projectionOptions.indexOf(projectionDays).coerceAtLeast(0),
                                                onSelect = { viewModel.setProjectionDays(projectionOptions[it]) },
                                                segmentWidth = 48.dp,
                                            )
                                        },
                                    )
                                }
                            }
                        }

                        item(key = "target") {
                            WeightTargetSection(
                                targetWeightKg = goals?.targetWeightKg,
                                targetDate = goals?.targetDate,
                                latestWeightKg = entries.firstOrNull()?.weightKg,
                                onEdit = { showTargetDialog = true },
                                modifier = Modifier.padding(top = Dimens.CardGap + 8.dp),
                            )
                        }

                        item(key = "entries") {
                            SectionHeader(
                                stringResource(R.string.ledger_weight_entries),
                                modifier = Modifier.padding(top = Dimens.CardGap + 8.dp),
                            )
                        }
                        items(entries, key = { it.id }) { entry ->
                            LedgerDetailRow(
                                title = formatIsoDate(entry.entryDate),
                                titleStyle = Ledger.type.rowValueLarge,
                                subtitle = entry.notes,
                                value = stringResource(R.string.weight_kg_value, decimal1(entry.weightKg)),
                                onClick = { entryToEditId = entry.id },
                                onClickLabel = stringResource(R.string.weight_edit_content_desc),
                                modifier = Modifier.animateItem(),
                                trailing = {
                                    HeaderIconAction(
                                        Icons.Default.Delete,
                                        stringResource(R.string.weight_delete_content_desc),
                                        { entryToDeleteId = entry.id },
                                        tint = Ledger.colors.tertiary,
                                    )
                                },
                            )
                        }
                    }
                }
            }
        }
    }
}

/**
 * The latest weight as the display figure under its day, then the moving average and the
 * change over the range as mono columns.
 */
@Composable
private fun WeightHeadline(
    latest: WeightEntry?,
    trendData: List<WeightTrendEntry>,
) {
    Column(modifier = Modifier.fillMaxWidth()) {
        latest?.let { entry ->
            runCatching { LocalDate.parse(entry.entryDate.take(10)) }.getOrNull()?.let { Eyebrow(headerDayLabel(it)) }
            Spacer(Modifier.height(4.dp))
            HeroFigure(
                value = decimal1(entry.weightKg),
                unit = stringResource(R.string.weight_kg_unit),
                style = Ledger.type.display,
                color = Ledger.colors.ink,
            )
        }
        val first = trendData.firstOrNull()
        val last = trendData.lastOrNull()
        if (first != null && last != null) {
            val delta = last.weightKg - first.weightKg
            val kg = " " + stringResource(R.string.weight_kg_unit)
            Spacer(Modifier.height(18.dp))
            MacroColumns(
                columns =
                    listOf(
                        MacroColumn(stringResource(R.string.ledger_weight_trend), decimal1(last.movingAvg), kg, Ledger.colors.ink),
                        MacroColumn(
                            stringResource(R.string.ledger_weight_change),
                            (
                                if (delta > 0) {
                                    "+"
                                } else if (delta < 0) {
                                    "−"
                                } else {
                                    ""
                                }
                            ) + decimal1(abs(delta)),
                            kg,
                            Ledger.colors.ink,
                        ),
                    ),
            )
        }
    }
}

/**
 * The weights the fit over the last 90 days projects, as columns. The header says which
 * days it rests on, because the chart's dashed line fits the chosen range instead.
 */
@Composable
private fun WeightProjectionSection(
    projections: WeightProjections,
    modifier: Modifier = Modifier,
) {
    val kg = " " + stringResource(R.string.weight_kg_unit)
    Column(modifier = modifier.fillMaxWidth()) {
        SectionHeader(stringResource(R.string.ledger_weight_projected)) {
            Text(
                stringResource(R.string.ledger_weight_projection_basis, WEIGHT_PROJECTION_WINDOW_DAYS),
                style = Ledger.type.caption,
                color = Ledger.colors.secondary,
                maxLines = 1,
            )
        }
        Spacer(Modifier.height(12.dp))
        MacroColumns(
            columns =
                listOf(
                    MacroColumn("14d", decimal1(projections.in14d), kg, Ledger.colors.ink),
                    MacroColumn("30d", decimal1(projections.in30d), kg, Ledger.colors.ink),
                    MacroColumn("60d", decimal1(projections.in60d), kg, Ledger.colors.ink),
                ),
        )
    }
}

/** What the chart's marks mean: dots for the weights, the line for the trend, dashes for the projection. */
@Composable
private fun WeightChartLegend(showProjection: Boolean) {
    val ink = Ledger.colors.ink
    val secondary = Ledger.colors.secondary
    Row(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
        LegendItem(stringResource(R.string.weight_widget_title)) {
            Canvas(Modifier.size(10.dp)) { drawCircle(secondary, radius = 2.5.dp.toPx()) }
        }
        LegendItem(stringResource(R.string.ledger_weight_trend)) {
            Canvas(Modifier.width(16.dp).height(10.dp)) {
                drawLine(ink, Offset(0f, size.height / 2), Offset(size.width, size.height / 2), strokeWidth = 2.dp.toPx())
            }
        }
        if (showProjection) {
            LegendItem(stringResource(R.string.ledger_weight_projection)) {
                Canvas(Modifier.width(16.dp).height(10.dp)) {
                    drawLine(
                        ink,
                        Offset(0f, size.height / 2),
                        Offset(size.width, size.height / 2),
                        strokeWidth = 1.5.dp.toPx(),
                        pathEffect = PathEffect.dashPathEffect(floatArrayOf(4.dp.toPx(), 3.dp.toPx())),
                    )
                }
            }
        }
    }
}

@Composable
private fun LegendItem(
    label: String,
    swatch: @Composable () -> Unit,
) {
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
        swatch()
        Text(label, style = Ledger.type.label, color = Ledger.colors.secondary, maxLines = 1)
    }
}

/**
 * The weight target as a ledger: the target and its date, and how far the latest weight is
 * from it (or that it is reached). Without a target, an accent line to set one.
 */
@Composable
private fun WeightTargetSection(
    targetWeightKg: Double?,
    targetDate: String?,
    latestWeightKg: Double?,
    onEdit: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(modifier = modifier.fillMaxWidth()) {
        SectionHeader(stringResource(R.string.weight_target_dialog_title)) {
            if (targetWeightKg != null) SectionTextAction(stringResource(R.string.action_edit), onEdit)
        }
        if (targetWeightKg == null) {
            LedgerRow(
                label = stringResource(R.string.weight_target_set),
                labelColor = Ledger.colors.accent,
                onClick = onEdit,
            )
        } else {
            TargetRows(targetWeightKg, targetDate, latestWeightKg, onEdit)
        }
    }
}

@Composable
private fun TargetRows(
    targetWeightKg: Double,
    targetDate: String?,
    latestWeightKg: Double?,
    onEdit: () -> Unit,
) {
    Column(modifier = Modifier.fillMaxWidth()) {
        LedgerRow(
            label = stringResource(R.string.ledger_weight_target),
            value = stringResource(R.string.weight_kg_value, decimal1(targetWeightKg)),
            valueColor = Ledger.colors.ink,
            valueStyle = Ledger.type.rowValueLarge,
            onClick = onEdit,
        )
        if (targetDate != null) {
            LedgerRow(
                label = stringResource(R.string.ledger_weight_target_date),
                value = formatIsoDate(targetDate),
                valueStyle = Ledger.type.rowValueLarge,
                onClick = onEdit,
            )
        }
        if (latestWeightKg != null) {
            val remaining = latestWeightKg - targetWeightKg
            if (abs(remaining) < 0.05) {
                LedgerRow(label = stringResource(R.string.weight_target_reached), labelColor = Ledger.colors.positive)
            } else {
                LedgerRow(
                    label = stringResource(R.string.ledger_weight_to_go),
                    value = stringResource(R.string.weight_kg_value, decimal1(abs(remaining))),
                    valueStyle = Ledger.type.rowValueLarge,
                )
            }
        }
    }
}

@Composable
private fun WeightTargetDialog(
    initialTargetKg: Double?,
    initialTargetDate: String?,
    onDismiss: () -> Unit,
    onSave: (Double?, String?) -> Unit,
) {
    var kgDraft by rememberSaveable { mutableStateOf(initialTargetKg?.toEditableString() ?: "") }
    val parsedKg = kgDraft.toLocalizedDoubleOrNull()?.takeIf { it > 0 }
    val kgInvalid = kgDraft.isNotBlank() && parsedKg == null
    var dateDraft by rememberSaveable { mutableStateOf(initialTargetDate) }
    var showDatePicker by rememberSaveable { mutableStateOf(false) }

    if (showDatePicker) {
        LedgerDatePickerDialog(
            initialDate = dateDraft?.let { runCatching { LocalDate.parse(it) }.getOrNull() },
            onDismiss = { showDatePicker = false },
            onConfirm = { dateDraft = it.toString() },
        )
    }

    LedgerAlertDialog(
        onDismissRequest = onDismiss,
        title = stringResource(R.string.weight_target_dialog_title),
        body = {
            Column {
                NumberFieldRow(
                    label = stringResource(R.string.weight_target_kg_label),
                    value = kgDraft,
                    onValueChange = { kgDraft = it },
                    isError = kgInvalid,
                    note = if (kgInvalid) stringResource(R.string.weight_target_invalid) else null,
                )
                PickerRow(
                    label = stringResource(R.string.weight_target_date_label),
                    value = dateDraft?.let { formatIsoDate(it) } ?: "—",
                    onClick = { showDatePicker = true },
                    icon = Icons.Default.CalendarToday,
                )
            }
        },
        confirmButton = {
            // A blank field clears the target; anything else must be a valid weight
            // instead of silently clearing it.
            DialogAction(
                stringResource(R.string.weight_save),
                onClick = { onSave(parsedKg, if (parsedKg != null) dateDraft else null) },
                enabled = !kgInvalid,
            )
        },
        dismissButton = {
            Row {
                if (initialTargetKg != null) {
                    DialogAction(stringResource(R.string.weight_target_clear), { onSave(null, null) }, tone = DialogActionTone.Destructive)
                }
                DialogAction(stringResource(R.string.weight_cancel), onDismiss, tone = DialogActionTone.Dismiss)
            }
        },
    )
}

@Composable
fun AddWeightDialog(
    onDismiss: () -> Unit,
    onSave: (Double, String) -> Unit,
) {
    var weightText by rememberSaveable { mutableStateOf("") }
    var notes by rememberSaveable { mutableStateOf("") }
    WeightEntryDialog(
        title = stringResource(R.string.weight_log_title),
        weightText = weightText,
        onWeightChange = { weightText = it },
        notes = notes,
        onNotesChange = { notes = it },
        onDismiss = onDismiss,
        onSave = onSave,
    )
}

@Composable
fun EditWeightDialog(
    entry: WeightEntry,
    onDismiss: () -> Unit,
    onSave: (Double, String) -> Unit,
) {
    var weightText by rememberSaveable { mutableStateOf(entry.weightKg.toEditableString()) }
    var notes by rememberSaveable { mutableStateOf(entry.notes ?: "") }
    WeightEntryDialog(
        title = stringResource(R.string.weight_edit_title),
        weightText = weightText,
        onWeightChange = { weightText = it },
        notes = notes,
        onNotesChange = { notes = it },
        onDismiss = onDismiss,
        onSave = onSave,
    )
}

/** A weight and an optional note: the weight as a mono ledger line, the note below it. */
@Composable
private fun WeightEntryDialog(
    title: String,
    weightText: String,
    onWeightChange: (String) -> Unit,
    notes: String,
    onNotesChange: (String) -> Unit,
    onDismiss: () -> Unit,
    onSave: (Double, String) -> Unit,
) {
    val weight = weightText.toLocalizedDoubleOrNull()?.takeIf { it > 0 }
    LedgerAlertDialog(
        onDismissRequest = onDismiss,
        title = title,
        body = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                NumberFieldRow(
                    label = stringResource(R.string.weight_input_label),
                    value = weightText,
                    onValueChange = onWeightChange,
                    placeholder = decimal1(0.0),
                    divider = false,
                )
                LedgerTextArea(
                    value = notes,
                    onValueChange = onNotesChange,
                    label = stringResource(R.string.weight_notes_label),
                    modifier = Modifier.fillMaxWidth(),
                    minLines = 2,
                    maxLines = 4,
                )
            }
        },
        confirmButton = {
            DialogAction(
                stringResource(R.string.weight_save),
                onClick = { if (weight != null) onSave(weight, notes) },
                enabled = weight != null,
            )
        },
        dismissButton = { DialogAction(stringResource(R.string.weight_cancel), onDismiss, tone = DialogActionTone.Dismiss) },
    )
}

/** One decimal in the UI locale ("76,8" in German), always shown. */
private fun decimal1(value: Double): String = formatLocalizedNumber(value, 1, minDecimals = 1)
