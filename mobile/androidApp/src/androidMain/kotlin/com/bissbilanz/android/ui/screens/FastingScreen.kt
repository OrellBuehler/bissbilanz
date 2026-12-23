package com.bissbilanz.android.ui.screens

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.android.R
import com.bissbilanz.android.fasting.FastingManager
import com.bissbilanz.android.fasting.FastingSession
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.BottomActionBar
import com.bissbilanz.android.ui.components.ChoiceRow
import com.bissbilanz.android.ui.components.DialogAction
import com.bissbilanz.android.ui.components.DialogActionTone
import com.bissbilanz.android.ui.components.Eyebrow
import com.bissbilanz.android.ui.components.HeroFigure
import com.bissbilanz.android.ui.components.LedgerAlertDialog
import com.bissbilanz.android.ui.components.LedgerBar
import com.bissbilanz.android.ui.components.LedgerButtonDefaults
import com.bissbilanz.android.ui.components.LedgerDatePickerDialog
import com.bissbilanz.android.ui.components.LedgerDetailRow
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.LedgerSegmentedButton
import com.bissbilanz.android.ui.components.LedgerSlider
import com.bissbilanz.android.ui.components.LedgerTimePicker
import com.bissbilanz.android.ui.components.LinkAction
import com.bissbilanz.android.ui.components.PickerRow
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.ReviewSheetRequest
import com.bissbilanz.android.ui.components.SecondaryButton
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.openNotificationSettings
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.rememberHaptic
import com.bissbilanz.android.util.formatDayMonth
import com.bissbilanz.android.util.formatShortDate
import com.bissbilanz.android.util.isPermanentlyDenied
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.datetime.DateTimeUnit
import kotlinx.datetime.LocalDateTime
import kotlinx.datetime.LocalTime
import kotlinx.datetime.TimeZone
import kotlinx.datetime.minus
import kotlinx.datetime.number
import kotlinx.datetime.toInstant
import kotlinx.datetime.toLocalDateTime
import org.koin.compose.koinInject
import kotlin.math.roundToInt
import kotlin.time.Clock
import kotlin.time.Duration
import kotlin.time.Instant

/** The preset protocols offered on the start screen, mirroring iOS. */
private enum class FastingProtocol(
    val label: String,
    val hours: Int?,
) {
    SIXTEEN_EIGHT("16:8", 16),
    EIGHTEEN_SIX("18:6", 18),
    TWENTY_FOUR("20:4", 20),
    CUSTOM("", null),
}

private val TARGET_OPTIONS = listOf(14, 16, 18, 20, 24, 36)

/**
 * Fasting: while a fast runs, the elapsed time is the headline figure over a progress bar
 * to the target, with its start, target and end as ledger lines and End / Discard in the
 * bottom bar. Otherwise the chosen protocol's hours are the figure, with the protocols as a
 * segmented choice and Start in the bottom bar. The history follows as a ledger.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FastingScreen(
    navController: NavController,
    showBack: Boolean = false,
) {
    val fastingManager: FastingManager = koinInject()
    val session by fastingManager.session.collectAsStateWithLifecycle()
    val history by fastingManager.history.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    val haptic = rememberHaptic()
    val context = LocalContext.current

    var selectedProtocol by remember { mutableStateOf(FastingProtocol.SIXTEEN_EIGHT) }
    var customHours by remember { mutableIntStateOf(16) }
    var showEndConfirmation by remember { mutableStateOf(false) }
    var showDiscardConfirmation by remember { mutableStateOf(false) }
    // Null means "now" — the start line shows the live clock until the user picks a
    // time, so a fast started on time carries no stale instant.
    var startOverride by remember { mutableStateOf<Instant?>(null) }
    var showStartPicker by remember { mutableStateOf(false) }
    var showActiveStartPicker by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf<FastingSession?>(null) }

    // The notification's End Fast action can clear the session from outside the
    // UI, so reconcile whenever this screen comes back into view.
    LaunchedEffect(Unit) { fastingManager.refresh() }
    // Debug-only: the design review capture of the start time dialog.
    ReviewSheetRequest("fasting-start", ready = session != null) { showActiveStartPicker = true }

    // The ongoing notification is the only way to end a fast without opening the
    // app, and POST_NOTIFICATIONS is runtime-granted from API 33 — without asking,
    // FastingNotifier would silently post nothing. Re-posting on grant covers the
    // session started before the dialog was answered.
    val notificationPermissionLauncher =
        rememberLauncherForActivityResult(
            ActivityResultContracts.RequestPermission(),
        ) { granted -> if (granted) scope.launch { fastingManager.refresh() } }
    // The "Notifications are off" row asks first and only sends the user to the system
    // settings once Android stops showing the dialog.
    val activity = LocalActivity.current
    val allowNotificationsLauncher =
        rememberLauncherForActivityResult(
            ActivityResultContracts.RequestPermission(),
        ) { granted ->
            when {
                granted -> scope.launch { fastingManager.refresh() }
                activity.isPermanentlyDenied(Manifest.permission.POST_NOTIFICATIONS) -> openNotificationSettings(context)
            }
        }

    if (showEndConfirmation) {
        LedgerAlertDialog(
            onDismissRequest = { showEndConfirmation = false },
            title = stringResource(R.string.fasting_end_confirmation),
            confirmButton = {
                DialogAction(stringResource(R.string.fasting_end), onClick = {
                    showEndConfirmation = false
                    haptic(HapticFeedbackType.LongPress)
                    scope.launch { fastingManager.stop() }
                })
            },
            dismissButton = {
                DialogAction(
                    stringResource(R.string.dialog_cancel),
                    { showEndConfirmation = false },
                    tone = DialogActionTone.Dismiss,
                )
            },
        )
    }

    if (showDiscardConfirmation) {
        LedgerAlertDialog(
            onDismissRequest = { showDiscardConfirmation = false },
            title = stringResource(R.string.fasting_discard_confirmation),
            body = { Text(stringResource(R.string.fasting_discard_description)) },
            confirmButton = {
                DialogAction(stringResource(R.string.fasting_discard), tone = DialogActionTone.Destructive, onClick = {
                    showDiscardConfirmation = false
                    haptic(HapticFeedbackType.LongPress)
                    fastingManager.discard()
                })
            },
            dismissButton = {
                DialogAction(stringResource(R.string.dialog_cancel), { showDiscardConfirmation = false }, tone = DialogActionTone.Dismiss)
            },
        )
    }

    if (showStartPicker) {
        FastingInstantDialog(
            title = stringResource(R.string.fasting_started_at),
            initial = startOverride ?: Clock.System.now(),
            onDismiss = { showStartPicker = false },
            onConfirm = {
                startOverride = it
                showStartPicker = false
            },
        )
    }

    session?.let { active ->
        if (showActiveStartPicker) {
            FastingInstantDialog(
                title = stringResource(R.string.fasting_adjust_start),
                initial = active.startedAt,
                onDismiss = { showActiveStartPicker = false },
                onConfirm = {
                    fastingManager.changeStart(it)
                    showActiveStartPicker = false
                },
            )
        }
    }

    editing?.let { target ->
        FastingHistoryEditDialog(
            session = target,
            onDismiss = { editing = null },
            onSave = { updated ->
                editing = null
                scope.launch { fastingManager.updateHistory(updated) }
            },
            onDelete = {
                editing = null
                scope.launch { fastingManager.deleteHistory(target.id) }
            },
        )
    }

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()
    val current = session

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            AppTopBar(
                scrollBehavior = scrollBehavior,
                title = stringResource(R.string.fasting_title),
                onBack = if (showBack) ({ navController.popBackStack() }) else null,
            )
        },
        bottomBar = {
            // As a tab root the tab bar below already sits on the navigation bar.
            BottomActionBar(
                modifier = if (showBack) Modifier else Modifier.consumeWindowInsets(WindowInsets.navigationBars),
            ) {
                if (current != null) {
                    // Discard drops the fast entirely: no history row, no fasting-day mark.
                    // Kept quieter than End so the everyday action stays the obvious one.
                    SecondaryButton(
                        onClick = { showDiscardConfirmation = true },
                        large = true,
                        colors = LedgerButtonDefaults.destructiveColors(),
                        border = LedgerButtonDefaults.border(color = Ledger.colors.destructive),
                    ) {
                        Text(stringResource(R.string.fasting_discard), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    PrimaryButton(
                        text = stringResource(R.string.fasting_end),
                        onClick = { showEndConfirmation = true },
                        large = true,
                        modifier = Modifier.weight(1f),
                    )
                } else {
                    PrimaryButton(
                        text = stringResource(R.string.fasting_start),
                        large = true,
                        modifier = Modifier.weight(1f),
                        onClick = {
                            haptic(HapticFeedbackType.LongPress)
                            if (needsNotificationPermission(context)) {
                                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                            }
                            fastingManager.start(selectedProtocol.hours ?: customHours, startOverride ?: Clock.System.now())
                            startOverride = null
                        },
                    )
                }
            }
        },
    ) { padding ->
        Column(
            modifier =
                Modifier
                    .fillMaxSize()
                    .padding(padding)
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = Dimens.ScreenPadding)
                    .padding(top = 4.dp, bottom = Dimens.ScreenPadding),
        ) {
            if (current != null) {
                ActiveFastSection(
                    session = current,
                    onChangeTarget = { fastingManager.changeTarget(it) },
                    onAdjustStart = { showActiveStartPicker = true },
                )
            } else {
                StartSection(
                    selectedProtocol = selectedProtocol,
                    onSelectProtocol = { selectedProtocol = it },
                    customHours = customHours,
                    onCustomHoursChange = { customHours = it },
                    startOverride = startOverride,
                    onPickStart = { showStartPicker = true },
                    onResetStart = { startOverride = null },
                )
            }

            Spacer(Modifier.height(Dimens.CardGap + 8.dp))
            FastingNotificationSection(
                session = current,
                onEnabledChange = { enabled ->
                    if (enabled && needsNotificationPermission(context)) {
                        notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                    }
                    fastingManager.setNotificationEnabled(enabled)
                },
                onAccessChange = { fastingManager.reconcileLocal() },
                onAllowNotifications = {
                    if (needsNotificationPermission(it)) {
                        allowNotificationsLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                    } else {
                        openNotificationSettings(it)
                    }
                },
            )

            Spacer(Modifier.height(Dimens.CardGap + 8.dp))
            HistorySection(history, onEdit = { editing = it })
        }
    }
}

@Composable
private fun ActiveFastSection(
    session: FastingSession,
    onChangeTarget: (Int) -> Unit,
    onAdjustStart: () -> Unit,
) {
    // One-second tick drives both the bar and the elapsed readout.
    var now by remember { mutableStateOf(Clock.System.now()) }
    LaunchedEffect(session.id, session.startedAtEpochMs) {
        while (true) {
            now = Clock.System.now()
            delay(1000)
        }
    }

    val progress = session.progress(now)
    val elapsed = session.elapsed(now)
    val reached = progress >= 1f

    Column(modifier = Modifier.fillMaxWidth()) {
        Eyebrow(stringResource(R.string.fasting_target_hours, session.targetHours))
        Spacer(Modifier.height(4.dp))
        HeroFigure(value = formatElapsed(elapsed), unit = null, style = Ledger.type.display, color = Ledger.colors.ink)
        Spacer(Modifier.height(12.dp))
        LedgerBar(
            progress = progress,
            color = if (reached) Ledger.colors.positive else Ledger.colors.ink,
            height = Dimens.HeroBarHeight,
        )
        Spacer(Modifier.height(10.dp))
        Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(
                stringResource(R.string.fasting_of_target_hours, session.targetHours),
                style = Ledger.type.label,
                color = Ledger.colors.secondary,
                modifier = Modifier.weight(1f),
            )
            if (reached) {
                Icon(Icons.Default.Check, contentDescription = null, tint = Ledger.colors.positive, modifier = Modifier.size(14.dp))
                Spacer(Modifier.size(4.dp))
                Text(stringResource(R.string.fasting_target_reached), style = Ledger.type.labelStrong, color = Ledger.colors.positive)
            } else {
                Text(
                    stringResource(R.string.ledger_fasting_to_go, formatElapsed(session.targetEnd - now)),
                    style = Ledger.type.label,
                    color = Ledger.colors.secondary,
                )
            }
        }

        Spacer(Modifier.height(Dimens.CardGap + 8.dp))
        SectionHeader(stringResource(R.string.ledger_fasting_this_fast))
        PickerRow(
            label = stringResource(R.string.fasting_started),
            value = formatStartLabel(session.startedAt, now),
            onClick = onAdjustStart,
            icon = Icons.Default.Edit,
        )
        ChoiceRow(
            label = stringResource(R.string.fasting_target),
            selectedLabel = stringResource(R.string.ledger_hours_value, session.targetHours),
            options = TARGET_OPTIONS.map { stringResource(R.string.ledger_hours_value, it) to it },
            selected = session.targetHours,
            onSelect = onChangeTarget,
            valueMono = true,
        )
        LedgerRow(
            label = stringResource(R.string.fasting_ends),
            value = formatTime(session.targetEnd),
            valueStyle = Ledger.type.rowValueLarge,
            minHeight = Dimens.FieldHeight,
            divider = false,
        )
    }
}

@Composable
private fun StartSection(
    selectedProtocol: FastingProtocol,
    onSelectProtocol: (FastingProtocol) -> Unit,
    customHours: Int,
    onCustomHoursChange: (Int) -> Unit,
    startOverride: Instant?,
    onPickStart: () -> Unit,
    onResetStart: () -> Unit,
) {
    val customLabel = stringResource(R.string.fasting_protocol_custom)
    val hours = selectedProtocol.hours ?: customHours
    Column(modifier = Modifier.fillMaxWidth()) {
        Eyebrow(stringResource(R.string.fasting_not_running).trimEnd('.'))
        Spacer(Modifier.height(4.dp))
        HeroFigure(
            value = hours.toString(),
            unit = stringResource(R.string.insights_hours_unit),
            style = Ledger.type.display,
            color = Ledger.colors.ink,
        )
        Spacer(Modifier.height(6.dp))
        Text(
            if (selectedProtocol == FastingProtocol.CUSTOM) {
                stringResource(R.string.fasting_custom_description, customHours)
            } else {
                stringResource(R.string.fasting_protocol_description, hours, 24 - hours)
            },
            style = Ledger.type.label,
            color = Ledger.colors.secondary,
        )

        Spacer(Modifier.height(Dimens.CardGap + 8.dp))
        SectionHeader(stringResource(R.string.fasting_protocol))
        Spacer(Modifier.height(14.dp))
        SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
            FastingProtocol.entries.forEachIndexed { index, option ->
                LedgerSegmentedButton(
                    selected = selectedProtocol == option,
                    onClick = { onSelectProtocol(option) },
                    index = index,
                    count = FastingProtocol.entries.size,
                    numeric = option.hours != null,
                ) {
                    Text(option.hours?.let { option.label } ?: customLabel, maxLines = 1)
                }
            }
        }
        if (selectedProtocol == FastingProtocol.CUSTOM) {
            Spacer(Modifier.height(8.dp))
            LedgerSlider(
                value = customHours.toFloat(),
                onValueChange = { onCustomHoursChange(it.roundToInt()) },
                valueRange = 1f..48f,
                steps = 46,
                modifier = Modifier.fillMaxWidth(),
            )
        }
        Spacer(Modifier.height(10.dp))

        // Forgot to start the timer before bed? Back-date the start here; the bar, the
        // notification and the history all count from that instant.
        PickerRow(
            label = stringResource(R.string.fasting_started_at),
            value = startOverride?.let { formatDateTime(it) } ?: stringResource(R.string.fasting_start_now),
            onClick = onPickStart,
            icon = Icons.Default.Edit,
            divider = startOverride != null,
        )
        if (startOverride != null) {
            LinkAction(stringResource(R.string.fasting_start_now), onResetStart)
        }
    }
}

@Composable
private fun HistorySection(
    history: List<FastingSession>,
    onEdit: (FastingSession) -> Unit,
) {
    Column(modifier = Modifier.fillMaxWidth()) {
        SectionHeader(stringResource(R.string.fasting_history))
        if (history.isEmpty()) {
            LedgerRow(label = stringResource(R.string.fasting_no_history), labelColor = Ledger.colors.secondary, divider = false)
        } else {
            HistoryRows(history, onEdit)
        }
    }
}

@Composable
private fun HistoryRows(
    history: List<FastingSession>,
    onEdit: (FastingSession) -> Unit,
) {
    Column(modifier = Modifier.fillMaxWidth()) {
        val shown = history.take(15)
        shown.forEachIndexed { index, session ->
            val target = stringResource(R.string.fasting_target_hours, session.targetHours)
            LedgerDetailRow(
                title = formatDate(session.startedAt),
                titleStyle = Ledger.type.rowValueLarge,
                subtitle = session.endedAt?.let { "${formatTime(session.startedAt)} – ${formatTime(it)} · $target" } ?: target,
                value = formatElapsed(session.duration ?: Duration.ZERO),
                valueColor = if (session.reachedTarget) Ledger.colors.positive else Ledger.colors.ink,
                onClick = { onEdit(session) },
                onClickLabel = stringResource(R.string.fasting_edit_fast),
                divider = index != shown.lastIndex,
                trailing = {
                    if (session.reachedTarget) {
                        Icon(
                            Icons.Default.Check,
                            contentDescription = stringResource(R.string.fasting_target_reached),
                            tint = Ledger.colors.positive,
                            modifier = Modifier.size(16.dp),
                        )
                    } else {
                        Spacer(Modifier.size(16.dp))
                    }
                },
            )
        }
        Text(
            stringResource(R.string.fasting_history_hint),
            style = Ledger.type.label,
            color = Ledger.colors.secondary,
            modifier = Modifier.padding(top = 10.dp),
        )
    }
}

/**
 * Edits a finished fast: start, end and target. The dialog validates the range
 * itself so the manager only ever stores an end after its start.
 */
@Composable
private fun FastingHistoryEditDialog(
    session: FastingSession,
    onDismiss: () -> Unit,
    onSave: (FastingSession) -> Unit,
    onDelete: () -> Unit,
) {
    var startedAt by remember(session.id) { mutableStateOf(session.startedAt) }
    var endedAt by remember(session.id) { mutableStateOf(session.endedAt ?: Clock.System.now()) }
    var targetHours by remember(session.id) { mutableIntStateOf(session.targetHours) }
    var pickingStart by remember { mutableStateOf(false) }
    var pickingEnd by remember { mutableStateOf(false) }
    val valid = endedAt > startedAt

    if (pickingStart) {
        FastingInstantDialog(
            title = stringResource(R.string.fasting_started),
            initial = startedAt,
            onDismiss = { pickingStart = false },
            onConfirm = {
                startedAt = it
                pickingStart = false
            },
        )
    }
    if (pickingEnd) {
        FastingInstantDialog(
            title = stringResource(R.string.fasting_ended),
            initial = endedAt,
            onDismiss = { pickingEnd = false },
            onConfirm = {
                endedAt = it
                pickingEnd = false
            },
        )
    }

    LedgerAlertDialog(
        onDismissRequest = onDismiss,
        title = stringResource(R.string.fasting_edit_fast),
        body = {
            Column {
                PickerRow(
                    label = stringResource(R.string.fasting_started),
                    value = formatDateTime(startedAt),
                    onClick = { pickingStart = true },
                    icon = Icons.Default.Edit,
                )
                PickerRow(
                    label = stringResource(R.string.fasting_ended),
                    value = formatDateTime(endedAt),
                    onClick = { pickingEnd = true },
                    icon = Icons.Default.Edit,
                )
                ChoiceRow(
                    label = stringResource(R.string.fasting_target),
                    selectedLabel = stringResource(R.string.ledger_hours_value, targetHours),
                    options =
                        (TARGET_OPTIONS + targetHours).distinct().sorted().map {
                            stringResource(
                                R.string.ledger_hours_value,
                                it,
                            ) to it
                        },
                    selected = targetHours,
                    onSelect = { targetHours = it },
                    valueMono = true,
                )
                LedgerRow(
                    label = stringResource(R.string.ledger_fasting_duration),
                    value = formatElapsed(endedAt - startedAt),
                    valueStyle = Ledger.type.rowValueLarge,
                    valueColor = if (valid) Ledger.colors.secondary else Ledger.colors.destructive,
                    divider = false,
                )
                DialogAction(stringResource(R.string.action_delete), onDelete, tone = DialogActionTone.Destructive)
            }
        },
        confirmButton = {
            DialogAction(
                stringResource(R.string.fasting_save),
                enabled = valid,
                onClick = {
                    onSave(
                        session.copy(
                            startedAtEpochMs = startedAt.toEpochMilliseconds(),
                            endedAtEpochMs = endedAt.toEpochMilliseconds(),
                            targetHours = targetHours,
                        ),
                    )
                },
            )
        },
        dismissButton = { DialogAction(stringResource(R.string.dialog_cancel), onDismiss, tone = DialogActionTone.Dismiss) },
    )
}

/**
 * Picks a date and a time as one instant in the device zone. Both halves live in
 * a single dialog because a fast usually straddles midnight: "last night at 21:00"
 * is one decision, not two. Future instants are clamped to now on confirm.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun FastingInstantDialog(
    title: String,
    initial: Instant,
    onDismiss: () -> Unit,
    onConfirm: (Instant) -> Unit,
) {
    val tz = TimeZone.currentSystemDefault()
    val initialLocal = initial.toLocalDateTime(tz)
    var date by remember(initial) { mutableStateOf(initialLocal.date) }
    var showDatePicker by remember { mutableStateOf(false) }
    val timeState =
        rememberTimePickerState(
            initialHour = initialLocal.hour,
            initialMinute = initialLocal.minute,
            is24Hour = true,
        )

    if (showDatePicker) {
        LedgerDatePickerDialog(
            initialDate = date,
            onDismiss = { showDatePicker = false },
            onConfirm = { date = it },
        )
    }

    LedgerAlertDialog(
        onDismissRequest = onDismiss,
        title = title,
        body = {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                val today =
                    Clock.System
                        .now()
                        .toLocalDateTime(tz)
                        .date
                val yesterday = today.minus(1, DateTimeUnit.DAY)
                SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                    LedgerSegmentedButton(selected = date == today, onClick = { date = today }, index = 0, count = 3, numeric = false) {
                        Text(stringResource(R.string.fasting_today), maxLines = 1)
                    }
                    LedgerSegmentedButton(
                        selected = date == yesterday,
                        onClick = { date = yesterday },
                        index = 1,
                        count = 3,
                        numeric = false,
                    ) {
                        Text(stringResource(R.string.fasting_yesterday), maxLines = 1)
                    }
                    LedgerSegmentedButton(
                        selected = date != today && date != yesterday,
                        onClick = { showDatePicker = true },
                        index = 2,
                        count = 3,
                    ) {
                        Text(formatDayMonth(date), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
                LedgerTimePicker(state = timeState)
            }
        },
        confirmButton = {
            DialogAction(stringResource(R.string.dialog_ok), onClick = {
                val picked =
                    LocalDateTime(date, LocalTime(timeState.hour, timeState.minute))
                        .toInstant(tz)
                onConfirm(minOf(picked, Clock.System.now()))
            })
        },
        dismissButton = { DialogAction(stringResource(R.string.dialog_cancel), onDismiss, tone = DialogActionTone.Dismiss) },
    )
}

private fun needsNotificationPermission(context: Context): Boolean =
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
        ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED

/** "21:00" when the fast started today, otherwise "Thu 21:00"-style date + time. */
private fun formatStartLabel(
    startedAt: Instant,
    now: Instant,
): String {
    val tz = TimeZone.currentSystemDefault()
    return if (startedAt.toLocalDateTime(tz).date == now.toLocalDateTime(tz).date) {
        formatTime(startedAt)
    } else {
        formatDateTime(startedAt)
    }
}

private fun formatDateTime(instant: Instant): String {
    val local = instant.toLocalDateTime(TimeZone.currentSystemDefault())
    val day =
        local.date.day
            .toString()
            .padStart(2, '0')
    val month =
        local.date.month.number
            .toString()
            .padStart(2, '0')
    return "$day.$month. ${formatTime(instant)}"
}

/** hh:mm:ss, matching the iOS elapsed timer. */
internal fun formatElapsed(duration: Duration): String {
    val total = duration.inWholeSeconds.coerceAtLeast(0)
    val hours = total / 3600
    val minutes = (total % 3600) / 60
    val seconds = total % 60
    return "$hours:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}"
}

private fun formatTime(instant: Instant): String {
    val local = instant.toLocalDateTime(TimeZone.currentSystemDefault())
    return "${local.hour.toString().padStart(2, '0')}:${local.minute.toString().padStart(2, '0')}"
}

private fun formatDate(instant: Instant): String = formatShortDate(instant.toLocalDateTime(TimeZone.currentSystemDefault()).date)
