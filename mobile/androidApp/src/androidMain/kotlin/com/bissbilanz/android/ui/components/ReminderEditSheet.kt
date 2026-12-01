package com.bissbilanz.android.ui.components

import android.Manifest
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.outlined.NotificationsOff
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.app.NotificationManagerCompat
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.health.HealthSyncPreferences
import com.bissbilanz.android.reminders.ReminderNotifier
import com.bissbilanz.android.ui.openNotificationSettings
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.api.generated.model.Reminder
import com.bissbilanz.api.generated.model.ReminderCreate
import com.bissbilanz.api.generated.model.ReminderUpdate
import com.bissbilanz.repository.ReminderRepository
import com.bissbilanz.util.SupplementSchedule
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import org.koin.compose.koinInject

private val ALL_WEEKDAYS = (0..6).toList()

/**
 * Add/edit sheet for a general logging reminder (weight / meal / sleep). Mirrors
 * [SupplementEditSheet]'s shape — injects [ReminderRepository] directly rather than
 * going through a ViewModel, its own delete confirmation, and the same
 * request-notification-permission-on-first-use pattern.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ReminderEditSheet(
    reminderId: String?,
    mealTypeOptions: List<String>,
    hasExistingReminders: Boolean,
    onDismiss: () -> Unit,
    onSaved: () -> Unit,
) {
    val reminderRepo: ReminderRepository = koinInject()
    val healthPrefs: HealthSyncPreferences = koinInject()
    val errorReporter: ErrorReporter = koinInject()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var loaded by rememberSaveable { mutableStateOf(reminderId == null) }
    var isLoading by remember { mutableStateOf(!loaded) }
    var isSaving by remember { mutableStateOf(false) }
    var errorMessage by rememberSaveable { mutableStateOf<String?>(null) }
    var showDeleteDialog by rememberSaveable { mutableStateOf(false) }
    var showTimePicker by rememberSaveable { mutableStateOf(false) }
    val isEditing = reminderId != null

    var kind by rememberSaveable { mutableStateOf(Reminder.Kind.weight) }
    var mealType by rememberSaveable { mutableStateOf(mealTypeOptions.firstOrNull() ?: "Breakfast") }
    var time by rememberSaveable { mutableStateOf("08:00") }
    var weekdays by rememberSaveable { mutableStateOf(ALL_WEEKDAYS) }
    var enabled by rememberSaveable { mutableStateOf(true) }

    var notificationsEnabled by remember {
        mutableStateOf(NotificationManagerCompat.from(context).areNotificationsEnabled())
    }
    val permissionLauncher =
        rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            notificationsEnabled = granted
        }

    val loadFailedMessage = stringResource(R.string.reminders_load_failed)
    val saveFailedMessage = stringResource(R.string.reminders_save_failed)
    val deleteFailedMessage = stringResource(R.string.reminders_delete_failed)

    LaunchedEffect(reminderId) {
        if (reminderId != null && !loaded) {
            try {
                val found = reminderRepo.reminders().first().find { it.id == reminderId }
                if (found != null) {
                    kind = found.kind
                    mealType = found.mealType ?: mealTypeOptions.firstOrNull() ?: "Breakfast"
                    time = found.time
                    weekdays = found.weekdays
                    enabled = found.enabled
                    loaded = true
                }
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                errorMessage = loadFailedMessage
            }
            isLoading = false
        }
    }

    val isValid = weekdays.isNotEmpty() && (kind != Reminder.Kind.meal || mealType.isNotBlank())

    if (showDeleteDialog && reminderId != null) {
        LedgerAlertDialog(
            onDismissRequest = { showDeleteDialog = false },
            title = stringResource(R.string.reminders_delete_title),
            text = stringResource(R.string.reminders_delete_text),
            dismissButton = {
                DialogAction(stringResource(R.string.dialog_cancel), { showDeleteDialog = false }, tone = DialogActionTone.Dismiss)
            },
            confirmButton = {
                DialogAction(
                    stringResource(R.string.action_delete),
                    {
                        scope.launch {
                            try {
                                reminderRepo.deleteReminder(reminderId)
                                showDeleteDialog = false
                                sheetState.hide()
                                onSaved()
                            } catch (e: Exception) {
                                if (e is kotlinx.coroutines.CancellationException) throw e
                                errorReporter.captureException(e)
                                showDeleteDialog = false
                                errorMessage = deleteFailedMessage
                            }
                        }
                    },
                    tone = DialogActionTone.Destructive,
                )
            },
        )
    }

    val parsedTime = SupplementSchedule.parseReminderTime(time)
    if (showTimePicker) {
        LedgerTimePickerDialog(
            initialHour = parsedTime?.hour ?: 8,
            initialMinute = parsedTime?.minute ?: 0,
            onConfirm = { hour, minute ->
                time = "%02d:%02d".format(hour, minute)
                showTimePicker = false
            },
            onDismiss = { showTimePicker = false },
        )
    }

    fun save() {
        if (!isValid) return
        isSaving = true
        scope.launch {
            try {
                if (isEditing) {
                    val id = reminderId ?: return@launch
                    reminderRepo.updateReminder(
                        id,
                        ReminderUpdate(
                            kind = ReminderUpdate.Kind.valueOf(kind.name),
                            mealType = if (kind == Reminder.Kind.meal) mealType else null,
                            time = time,
                            weekdays = weekdays.sorted(),
                            enabled = enabled,
                        ),
                    )
                } else {
                    // Adding the first reminder is the moment of intent for
                    // POST_NOTIFICATIONS — asking at launch, before any
                    // expressed interest, is the surest way to a permanent
                    // deny. Reminder times save regardless of the
                    // permission; only this phone's delivery is gated.
                    if (!hasExistingReminders &&
                        Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                        !ReminderNotifier.hasPermission(context)
                    ) {
                        permissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                    }
                    reminderRepo.createReminder(
                        ReminderCreate(
                            kind = ReminderCreate.Kind.valueOf(kind.name),
                            time = time,
                            mealType = if (kind == Reminder.Kind.meal) mealType else null,
                            weekdays = weekdays.sorted(),
                            enabled = enabled,
                        ),
                    )
                }
                sheetState.hide()
                onSaved()
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                errorMessage = saveFailedMessage
            }
            isSaving = false
        }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        modifier = Modifier.sheetEdge(Ledger.colors.hairline),
        dragHandle = null,
        containerColor = Ledger.colors.ground,
    ) {
        Column(modifier = Modifier.padding(top = 20.dp)) {
            ScreenHeader(
                title = stringResource(if (isEditing) R.string.reminders_edit else R.string.reminders_add),
                eyebrow = stringResource(R.string.reminders_title),
                modifier = Modifier.padding(start = Dimens.ScreenPadding, end = Dimens.ScreenPadding - 12.dp),
            ) {
                if (isEditing) {
                    HeaderIconAction(
                        icon = Icons.Default.Delete,
                        contentDescription = stringResource(R.string.action_delete),
                        onClick = { showDeleteDialog = true },
                        tint = Ledger.colors.destructive,
                    )
                }
                HeaderTextAction(
                    stringResource(R.string.action_close),
                    { scope.launch { sheetState.hide() }.invokeOnCompletion { onDismiss() } },
                    dismiss = true,
                )
            }
            if (isLoading) {
                Box(
                    modifier = Modifier.fillMaxWidth().padding(48.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    CircularProgressIndicator(color = Ledger.colors.ink, strokeWidth = 2.dp)
                }
            } else {
                Column(
                    modifier =
                        Modifier
                            .weight(1f, fill = false)
                            .verticalScroll(rememberScrollState())
                            .padding(horizontal = Dimens.ScreenPadding)
                            .padding(top = Dimens.HeaderGap, bottom = 16.dp),
                ) {
                    HairlineRule()
                    val kindOptions =
                        listOf(
                            stringResource(R.string.reminders_kind_weight) to Reminder.Kind.weight,
                            stringResource(R.string.reminders_kind_meal) to Reminder.Kind.meal,
                            stringResource(R.string.reminders_kind_sleep) to Reminder.Kind.sleep,
                        )
                    val healthHint =
                        when {
                            kind == Reminder.Kind.weight && healthPrefs.readWeight -> stringResource(R.string.reminders_health_hint_weight)
                            kind == Reminder.Kind.sleep && healthPrefs.readSleep -> stringResource(R.string.reminders_health_hint_sleep)
                            else -> null
                        }
                    SettingChoiceRow(
                        label = stringResource(R.string.reminders_kind),
                        supportingText = healthHint,
                        selectedLabel = kindOptions.first { it.second == kind }.first,
                        options = kindOptions,
                        onSelect = { kind = it },
                    )

                    if (kind == Reminder.Kind.meal) {
                        SettingChoiceRow(
                            label = stringResource(R.string.reminders_meal_type),
                            selectedLabel = mealTypeDisplayName(mealType),
                            options = mealTypeOptions.map { mealTypeDisplayName(it) to it },
                            onSelect = { mealType = it },
                        )
                    }

                    SettingNavRow(
                        label = stringResource(R.string.reminders_time),
                        value = time,
                        onClick = { showTimePicker = true },
                        trailingIcon = Icons.Outlined.Schedule,
                    )

                    SettingSubheader(stringResource(R.string.reminders_weekdays))
                    LedgerWeekdayPicker(
                        labels = weekdayLabels(),
                        selected = weekdays,
                        onToggle = { day ->
                            weekdays = if (day in weekdays) weekdays - day else (weekdays + day).sorted()
                        },
                        modifier = Modifier.padding(top = 4.dp, bottom = 12.dp),
                    )
                    if (weekdays.isEmpty()) {
                        SettingCaption(
                            stringResource(R.string.reminders_days_required),
                            Modifier.padding(bottom = 10.dp),
                            color = Ledger.colors.destructive,
                        )
                    }
                    HairlineRule()

                    SettingToggleRow(
                        label = stringResource(R.string.reminders_enabled),
                        checked = enabled,
                        onCheckedChange = { enabled = it },
                    )

                    if (!notificationsEnabled) {
                        Spacer(modifier = Modifier.height(12.dp))
                        LedgerNotice(
                            text = stringResource(R.string.settings_reminders_permission_missing),
                            icon = Icons.Outlined.NotificationsOff,
                            tone = NoticeTone.Warning,
                        ) {
                            LinkAction(stringResource(R.string.settings_reminders_permission_grant), { openNotificationSettings(context) })
                        }
                    }

                    Spacer(modifier = Modifier.height(12.dp))
                    ExactAlarmPrompt()

                    errorMessage?.let {
                        SettingCaption(it, Modifier.padding(top = 12.dp), color = Ledger.colors.destructive)
                    }
                }
                HairlineRule()
                Box(modifier = Modifier.padding(horizontal = Dimens.ScreenPadding, vertical = 14.dp)) {
                    PrimaryButton(
                        onClick = { save() },
                        enabled = !isSaving && isValid,
                        large = true,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        if (isSaving) {
                            InlineSpinner()
                        } else {
                            Text(stringResource(R.string.reminders_save), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
        }
    }
}
