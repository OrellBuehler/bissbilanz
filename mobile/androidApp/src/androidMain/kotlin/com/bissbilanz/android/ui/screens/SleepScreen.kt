package com.bissbilanz.android.ui.screens

import androidx.compose.animation.Crossfade
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.CalendarToday
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.android.R
import com.bissbilanz.android.health.HealthConnectService
import com.bissbilanz.android.health.HealthSyncPreferences
import com.bissbilanz.android.sync.RefreshManager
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
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.HeaderIconAction
import com.bissbilanz.android.ui.components.HeroFigure
import com.bissbilanz.android.ui.components.LedgerAlertDialog
import com.bissbilanz.android.ui.components.LedgerBottomSheet
import com.bissbilanz.android.ui.components.LedgerChartStyle
import com.bissbilanz.android.ui.components.LedgerDatePickerDialog
import com.bissbilanz.android.ui.components.LedgerDetailRow
import com.bissbilanz.android.ui.components.LedgerNumberField
import com.bissbilanz.android.ui.components.LedgerSeriesChart
import com.bissbilanz.android.ui.components.LedgerSheetContent
import com.bissbilanz.android.ui.components.LedgerSlider
import com.bissbilanz.android.ui.components.LedgerTextArea
import com.bissbilanz.android.ui.components.LedgerTimePickerDialog
import com.bissbilanz.android.ui.components.LoadingScreen
import com.bissbilanz.android.ui.components.MacroColumn
import com.bissbilanz.android.ui.components.MacroColumns
import com.bissbilanz.android.ui.components.NumberFieldRow
import com.bissbilanz.android.ui.components.PickerRow
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.ReviewSheetRequest
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.SegmentedRange
import com.bissbilanz.android.ui.components.ToggleRow
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.rememberHaptic
import com.bissbilanz.android.ui.viewmodels.SleepViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.android.util.SleepTimes
import com.bissbilanz.android.util.formatDayMonth
import com.bissbilanz.android.util.formatHeaderDay
import com.bissbilanz.android.util.formatIsoDate
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.android.util.resolveSleepTimes
import com.bissbilanz.android.util.sameMinute
import com.bissbilanz.api.generated.model.SleepCreate
import com.bissbilanz.api.generated.model.SleepEntry
import com.bissbilanz.api.generated.model.SleepUpdate
import com.bissbilanz.util.SleepField
import kotlinx.datetime.LocalDate
import kotlinx.datetime.LocalTime
import kotlinx.datetime.TimeZone
import kotlinx.datetime.toLocalDateTime
import kotlinx.datetime.todayIn
import org.koin.androidx.compose.koinViewModel
import org.koin.compose.koinInject
import kotlin.math.roundToInt
import kotlin.time.Clock
import kotlin.time.Instant

/**
 * Sleep: last night's hours as the headline figure with the 7-day averages as columns,
 * duration and quality charts over the chosen range, then every night as a ledger line
 * (tap to edit, the bin to delete). New nights come from the header's accent "+".
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SleepScreen(
    navController: NavController,
    showBack: Boolean = false,
) {
    val viewModel: SleepViewModel = koinViewModel()
    val refreshManager: RefreshManager = koinInject()
    val tipStore: TipStore = koinInject()
    val healthConnect: HealthConnectService = koinInject()
    val healthSyncPrefs: HealthSyncPreferences = koinInject()
    val context = LocalContext.current
    // Read once per screen visit, like HealthConnectScreen's own toggles — this is not
    // a live sync target, just a one-time nudge to try the real thing.
    val healthConnectTipEligible =
        remember { healthConnect.isAvailable() && !healthSyncPrefs.readSleep }
    val dismissedTipIds by tipStore.dismissedIds.collectAsStateWithLifecycle()
    val showHealthConnectTip = healthConnectTipEligible && TipIds.HEALTH_CONNECT_SLEEP !in dismissedTipIds
    val entries by viewModel.entries.collectAsStateWithLifecycle()
    val selectedRange by viewModel.selectedRange.collectAsStateWithLifecycle()
    val isLoading by viewModel.isLoading.collectAsStateWithLifecycle()
    val snackbarMessage by viewModel.snackbarMessage.collectAsStateWithLifecycle()

    var showAddSheet by rememberSaveable { mutableStateOf(false) }
    var entryToEditId by rememberSaveable { mutableStateOf<String?>(null) }
    var entryToDeleteId by rememberSaveable { mutableStateOf<String?>(null) }
    val entryToEdit = entries.find { it.id == entryToEditId }
    val entryToDelete = entries.find { it.id == entryToDeleteId }

    val snackbarHostState = remember { SnackbarHostState() }
    val haptic = rememberHaptic()

    val ranges = listOf("7d", "30d", "90d", stringResource(R.string.weight_range_all))

    UiMessageSnackbar(snackbarMessage, snackbarHostState, viewModel::clearSnackbar)
    ReviewSheetRequest("sleep-log") { showAddSheet = true }

    if (showAddSheet) {
        SleepEditSheet(
            existing = null,
            onDismiss = { showAddSheet = false },
            onSave = { create ->
                haptic(HapticFeedbackType.LongPress)
                viewModel.createEntry(create)
                showAddSheet = false
            },
        )
    }

    entryToEdit?.let { entry ->
        SleepEditSheet(
            existing = entry,
            onDismiss = { entryToEditId = null },
            onSave = { create ->
                viewModel.updateEntry(
                    entry.id,
                    SleepUpdate(
                        durationMinutes = create.durationMinutes,
                        quality = create.quality,
                        entryDate = create.entryDate,
                        bedtime = create.bedtime,
                        wakeTime = create.wakeTime,
                        wakeUps = create.wakeUps,
                        notes = create.notes,
                    ),
                    buildSet {
                        if (entry.bedtime != null && create.bedtime == null) add(SleepField.BEDTIME)
                        if (entry.wakeTime != null && create.wakeTime == null) add(SleepField.WAKE_TIME)
                        if (entry.wakeUps != null && create.wakeUps == null) add(SleepField.WAKE_UPS)
                        if (entry.notes != null && create.notes == null) add(SleepField.NOTES)
                    },
                )
                entryToEditId = null
            },
        )
    }

    entryToDelete?.let { entry ->
        LedgerAlertDialog(
            onDismissRequest = { entryToDeleteId = null },
            title = stringResource(R.string.sleep_delete_dialog_title),
            body = { Text(stringResource(R.string.sleep_delete_dialog_text, formatIsoDate(entry.entryDate))) },
            confirmButton = {
                DialogAction(stringResource(R.string.action_delete), tone = DialogActionTone.Destructive, onClick = {
                    viewModel.deleteEntry(entry.id)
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
                title = stringResource(R.string.sleep_section_title),
                onBack = if (showBack) ({ navController.popBackStack() }) else null,
                actions = {
                    HeaderIconAction(
                        Icons.Default.Add,
                        stringResource(R.string.sleep_log_content_desc),
                        {
                            haptic(HapticFeedbackType.LongPress)
                            showAddSheet = true
                        },
                        tint = Ledger.colors.accent,
                    )
                },
            )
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
            Crossfade(targetState = isLoading && entries.isEmpty(), label = "sleep") { loading ->
                if (loading) {
                    LoadingScreen()
                } else if (entries.isEmpty()) {
                    EmptyState(stringResource(R.string.sleep_no_entries))
                } else {
                    val chartEntries = remember(entries, selectedRange) { viewModel.chartEntries(entries) }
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
                                    title = stringResource(R.string.tip_health_connect_sleep_title),
                                    text = stringResource(R.string.tip_health_connect_sleep_text),
                                    onLearnMore = {
                                        openHelp(context, HelpSlugs.MOBILE_EXTRAS)
                                        tipStore.dismiss(TipIds.HEALTH_CONNECT_SLEEP)
                                    },
                                    onDismiss = { tipStore.dismiss(TipIds.HEALTH_CONNECT_SLEEP) },
                                    modifier = Modifier.padding(bottom = Dimens.CardGap),
                                )
                            }
                        }

                        item(key = "headline") { SleepHeadline(entries) }

                        item(key = "range") {
                            SegmentedRange(
                                options = ranges,
                                selectedIndex = selectedRange,
                                onSelect = { viewModel.selectRange(it) },
                                segmentWidth = 52.dp,
                                modifier = Modifier.padding(top = Dimens.CardGap),
                            )
                        }

                        if (chartEntries.size >= 3) {
                            item(key = "charts") {
                                val labels = chartEntries.map { entry -> dayMonth(entry.entryDate) }
                                val hours = stringResource(R.string.insights_hours_unit)
                                Column(modifier = Modifier.padding(top = Dimens.CardGap)) {
                                    SectionHeader(stringResource(R.string.sleep_duration_trend))
                                    Spacer(Modifier.height(12.dp))
                                    LedgerSeriesChart(
                                        values = chartEntries.map { it.durationMinutes / 60f },
                                        labels = labels,
                                        contentDescription = stringResource(R.string.ledger_sleep_duration_chart_description),
                                        style = LedgerChartStyle.Bars,
                                        yMin = 0f,
                                        unit = hours,
                                        decimals = 1,
                                        modifier = Modifier.fillMaxWidth().height(160.dp),
                                    )
                                    Spacer(Modifier.height(Dimens.CardGap))
                                    SectionHeader(stringResource(R.string.sleep_quality_trend))
                                    Spacer(Modifier.height(12.dp))
                                    LedgerSeriesChart(
                                        values = chartEntries.map { it.quality.toFloat() },
                                        labels = labels,
                                        contentDescription = stringResource(R.string.ledger_sleep_quality_chart_description),
                                        style = LedgerChartStyle.Line,
                                        yMin = 0f,
                                        yMax = 10f,
                                        modifier = Modifier.fillMaxWidth().height(130.dp),
                                    )
                                }
                            }
                        }

                        item(key = "entries-header") {
                            SectionHeader(
                                stringResource(R.string.sleep_recent),
                                modifier = Modifier.padding(top = Dimens.CardGap + 8.dp),
                            )
                        }
                        itemsIndexed(entries, key = { _, entry -> entry.id }) { index, entry ->
                            LedgerDetailRow(
                                title = formatIsoDate(entry.entryDate),
                                titleStyle = Ledger.type.rowValueLarge,
                                subtitle = sleepDetail(entry),
                                value = "${decimal1(entry.durationMinutes / 60.0)} h",
                                onClick = { entryToEditId = entry.id },
                                onClickLabel = stringResource(R.string.sleep_edit_content_desc),
                                modifier = Modifier.animateItem(),
                                divider = index != entries.lastIndex,
                                trailing = {
                                    HeaderIconAction(
                                        Icons.Default.Delete,
                                        stringResource(R.string.sleep_delete_content_desc),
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
 * Last night (the newest entry) as the display figure in hours, its quality and times under
 * it, then the 7-day average of hours and quality as columns, mirroring the iOS summary.
 */
@Composable
private fun SleepHeadline(entries: List<SleepEntry>) {
    val latest = entries.firstOrNull() ?: return
    val recent = entries.take(7)
    Column(modifier = Modifier.fillMaxWidth()) {
        val night = runCatching { LocalDate.parse(latest.entryDate.take(10)) }.getOrNull()
        Eyebrow(stringResource(R.string.sleep_last_night) + " · " + (night?.let { formatHeaderDay(it) } ?: formatIsoDate(latest.entryDate)))
        Spacer(Modifier.height(4.dp))
        HeroFigure(
            value = decimal1(latest.durationMinutes / 60.0),
            unit = stringResource(R.string.insights_hours_unit),
            style = Ledger.type.display,
            color = Ledger.colors.ink,
        )
        Spacer(Modifier.height(6.dp))
        Text(sleepDetail(latest), style = Ledger.type.label, color = Ledger.colors.secondary)
        Spacer(Modifier.height(18.dp))
        MacroColumns(
            columns =
                listOf(
                    MacroColumn(
                        stringResource(R.string.sleep_seven_day_average),
                        decimal1(recent.map { it.durationMinutes }.average() / 60.0),
                        " " + stringResource(R.string.insights_hours_unit),
                        Ledger.colors.ink,
                    ),
                    MacroColumn(
                        stringResource(R.string.sleep_avg_quality),
                        decimal1(recent.map { it.quality }.average()),
                        "/10",
                        Ledger.colors.ink,
                    ),
                ),
        )
    }
}

/** "Quality 8/10 · Bed 23:10 · Wake 06:40 · 2 wake-ups · note" for a night. */
@Composable
private fun sleepDetail(entry: SleepEntry): String {
    val bed = entry.bedtime?.let { formatTimeOfDay(it) }
    val wake = entry.wakeTime?.let { formatTimeOfDay(it) }
    return listOfNotNull(
        stringResource(R.string.sleep_quality_value, formatLocalizedNumber(entry.quality, 1)),
        if (bed != null && wake != null) stringResource(R.string.sleep_bed_wake_summary, bed, wake) else null,
        entry.wakeUps?.takeIf { it > 0 }?.let { stringResource(R.string.sleep_wake_ups_summary, it) },
        entry.notes?.takeIf { it.isNotBlank() },
    ).joinToString(" · ")
}

private fun dayMonth(iso: String): String = runCatching { formatDayMonth(LocalDate.parse(iso.take(10))) }.getOrDefault(iso)

/** Renders an ISO instant as a local HH:MM label; falls back to the raw string. */
private fun formatTimeOfDay(iso: String): String =
    runCatching {
        val local = Instant.parse(iso).toLocalDateTime(TimeZone.currentSystemDefault())
        "${local.hour.toString().padStart(2, '0')}:${local.minute.toString().padStart(2, '0')}"
    }.getOrDefault(iso)

private val LocalTimeSaver = Saver<LocalTime, String>(save = { it.toString() }, restore = { LocalTime.parse(it) })

/**
 * Logs or edits a night: the date, the duration in hours and minutes, the quality on a
 * slider, optional bed and wake times (which rewrite the duration), wake-ups and a note.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SleepEditSheet(
    existing: SleepEntry?,
    onDismiss: () -> Unit,
    onSave: (SleepCreate) -> Unit,
) {
    val zone = TimeZone.currentSystemDefault()
    val today = Clock.System.todayIn(zone)
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    var date by rememberSaveable { mutableStateOf(existing?.entryDate ?: today.toString()) }
    var hours by rememberSaveable { mutableStateOf(((existing?.durationMinutes ?: 480) / 60).toString()) }
    var minutes by rememberSaveable { mutableStateOf(((existing?.durationMinutes ?: 480) % 60).toString()) }
    var quality by rememberSaveable { mutableFloatStateOf((existing?.quality ?: 7.0).toFloat()) }
    var notes by rememberSaveable { mutableStateOf(existing?.notes ?: "") }
    var wakeUpsText by rememberSaveable { mutableStateOf(existing?.wakeUps?.toString() ?: "") }

    val existingBed = remember(existing) { existing?.bedtime?.let { localTimeOrNull(it, zone) } }
    val existingWake = remember(existing) { existing?.wakeTime?.let { localTimeOrNull(it, zone) } }
    var timesEnabled by rememberSaveable { mutableStateOf(existingBed != null && existingWake != null) }
    var bedtime by rememberSaveable(stateSaver = LocalTimeSaver) { mutableStateOf(existingBed ?: LocalTime(23, 0)) }
    var wakeTime by rememberSaveable(stateSaver = LocalTimeSaver) { mutableStateOf(existingWake ?: LocalTime(7, 0)) }
    val originalTimes =
        remember(existing) {
            val bed = existing?.bedtime?.let { runCatching { Instant.parse(it) }.getOrNull() }
            val wake = existing?.wakeTime?.let { runCatching { Instant.parse(it) }.getOrNull() }
            if (bed != null && wake != null) SleepTimes(bed, wake) else null
        }
    val originalEntryDate = remember(existing) { existing?.entryDate?.let { runCatching { LocalDate.parse(it) }.getOrNull() } }

    fun currentTimes(): SleepTimes =
        resolveSleepTimes(
            entryDate = runCatching { LocalDate.parse(date) }.getOrDefault(today),
            bedtime = bedtime,
            wakeTime = wakeTime,
            zone = zone,
            original = originalTimes,
            originalEntryDate = originalEntryDate,
        )

    // Picking a bed or wake time rewrites the duration so the two never disagree; the
    // fields stay editable for nights with time awake in bed. Back on the stored times,
    // the stored (asleep) duration comes back rather than the time in bed.
    fun syncDurationFromTimes() {
        val times = currentTimes()
        val slept = if (existing != null && times == originalTimes) existing.durationMinutes else times.durationMinutes
        hours = (slept / 60).toString()
        minutes = (slept % 60).toString()
    }

    var showDatePicker by rememberSaveable { mutableStateOf(false) }
    var showBedtimePicker by rememberSaveable { mutableStateOf(false) }
    var showWakePicker by rememberSaveable { mutableStateOf(false) }

    val totalMinutes = (hours.toIntOrNull() ?: 0) * 60 + (minutes.toIntOrNull() ?: 0)
    val durationError = totalMinutes <= 0

    if (showDatePicker) {
        LedgerDatePickerDialog(
            initialDate = runCatching { LocalDate.parse(date) }.getOrDefault(today),
            onDismiss = { showDatePicker = false },
            onConfirm = { date = it.toString() },
        )
    }

    if (showBedtimePicker) {
        LedgerTimePickerDialog(
            initialHour = bedtime.hour,
            initialMinute = bedtime.minute,
            title = stringResource(R.string.sleep_bedtime_label),
            is24Hour = true,
            onDismiss = { showBedtimePicker = false },
            onConfirm = { hour, minute ->
                showBedtimePicker = false
                val picked = LocalTime(hour, minute)
                if (!sameMinute(picked, bedtime)) {
                    bedtime = picked
                    syncDurationFromTimes()
                }
            },
        )
    }

    if (showWakePicker) {
        LedgerTimePickerDialog(
            initialHour = wakeTime.hour,
            initialMinute = wakeTime.minute,
            title = stringResource(R.string.sleep_wake_time_label),
            is24Hour = true,
            onDismiss = { showWakePicker = false },
            onConfirm = { hour, minute ->
                showWakePicker = false
                val picked = LocalTime(hour, minute)
                if (!sameMinute(picked, wakeTime)) {
                    wakeTime = picked
                    syncDurationFromTimes()
                }
            },
        )
    }

    LedgerBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState) {
        LedgerSheetContent(
            title = stringResource(if (existing == null) R.string.sleep_log_dialog_title else R.string.sleep_edit_title),
            onClose = onDismiss,
            eyebrow = stringResource(R.string.sleep_section_title),
            bottomBar = {
                PrimaryButton(
                    text = stringResource(R.string.action_save),
                    enabled = !durationError,
                    large = true,
                    modifier = Modifier.weight(1f),
                    onClick = {
                        val times = if (timesEnabled) currentTimes() else null
                        onSave(
                            SleepCreate(
                                durationMinutes = totalMinutes,
                                quality = quality.roundToInt().toDouble(),
                                entryDate = date,
                                bedtime = times?.bedtime?.toString(),
                                wakeTime = times?.wakeTime?.toString(),
                                wakeUps = wakeUpsText.toIntOrNull(),
                                notes = notes.trim().ifBlank { null },
                            ),
                        )
                    },
                )
            },
        ) {
            PickerRow(
                label = stringResource(R.string.insights_sleep_date_label),
                value = formatIsoDate(date),
                onClick = { showDatePicker = true },
                icon = Icons.Default.CalendarToday,
            )

            // Hours and minutes side by side on one ledger line.
            NumberFieldRow(
                label = stringResource(R.string.insights_sleep_duration_label),
                value = hours,
                onValueChange = { hours = it.filter { c -> c.isDigit() } },
                suffix = stringResource(R.string.insights_hours_unit),
                isError = durationError,
                note = if (durationError) stringResource(R.string.insights_sleep_duration_error) else null,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Next),
                fieldWidth = 76.dp,
                trailing = {
                    LedgerNumberField(
                        value = minutes,
                        onValueChange = { minutes = it.filter { c -> c.isDigit() } },
                        suffix = stringResource(R.string.insights_minutes_unit),
                        isError = durationError,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Next),
                        modifier = Modifier.width(88.dp),
                    )
                },
            )

            // Quality: the value in mono, the slider under it, its two ends named.
            Column(modifier = Modifier.padding(top = 10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        stringResource(R.string.ledger_sleep_quality),
                        style = Ledger.type.bodyDense,
                        color = Ledger.colors.ink,
                        modifier = Modifier.weight(1f),
                    )
                    Text("${quality.roundToInt()}/10", style = Ledger.type.rowValueLarge, color = Ledger.colors.ink)
                }
                LedgerSlider(
                    value = quality,
                    onValueChange = { quality = it },
                    valueRange = 1f..10f,
                    steps = 8,
                    modifier = Modifier.fillMaxWidth(),
                )
                Row {
                    Text(stringResource(R.string.sleep_quality_poor), style = Ledger.type.caption, color = Ledger.colors.secondary)
                    Spacer(Modifier.weight(1f))
                    Text(stringResource(R.string.sleep_quality_great), style = Ledger.type.caption, color = Ledger.colors.secondary)
                }
                Spacer(Modifier.height(8.dp))
            }
            HairlineRule()

            ToggleRow(
                label = stringResource(R.string.sleep_bed_and_wake_times),
                checked = timesEnabled,
                onCheckedChange = {
                    timesEnabled = it
                    if (it) syncDurationFromTimes()
                },
            )
            HairlineRule()
            if (timesEnabled) {
                PickerRow(
                    label = stringResource(R.string.sleep_bedtime_label),
                    value = formatLocalTime(bedtime),
                    onClick = { showBedtimePicker = true },
                    icon = Icons.Default.Schedule,
                )
                PickerRow(
                    label = stringResource(R.string.sleep_wake_time_label),
                    value = formatLocalTime(wakeTime),
                    onClick = { showWakePicker = true },
                    icon = Icons.Default.Schedule,
                )
            }

            NumberFieldRow(
                label = stringResource(R.string.sleep_wake_ups_label),
                value = wakeUpsText,
                onValueChange = { wakeUpsText = it.filter { c -> c.isDigit() } },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Next),
                placeholder = "0",
                fieldWidth = 88.dp,
                divider = false,
            )

            Spacer(Modifier.height(Dimens.CardGap))
            LedgerTextArea(
                value = notes,
                onValueChange = { notes = it },
                label = stringResource(R.string.weight_notes_label),
                modifier = Modifier.fillMaxWidth(),
                minLines = 2,
                maxLines = 4,
            )
        }
    }
}

private fun formatLocalTime(time: LocalTime): String = "${time.hour.toString().padStart(2, '0')}:${time.minute.toString().padStart(2, '0')}"

private fun localTimeOrNull(
    iso: String,
    zone: TimeZone,
): LocalTime? = runCatching { Instant.parse(iso).toLocalDateTime(zone).time }.getOrNull()

/** One decimal in the UI locale ("76,8" in German), always shown. */
private fun decimal1(value: Double): String = formatLocalizedNumber(value, 1, minDecimals = 1)
