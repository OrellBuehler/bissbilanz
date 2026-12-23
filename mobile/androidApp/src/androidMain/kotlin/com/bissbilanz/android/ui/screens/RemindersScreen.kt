package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.outlined.NotificationsOff
import androidx.compose.material3.*
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.core.app.NotificationManagerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.android.R
import com.bissbilanz.android.navigation.LocalBarRoutes
import com.bissbilanz.android.navigation.NAV_KEY_EDIT_SUPPLEMENT_ID
import com.bissbilanz.android.navigation.openDestination
import com.bissbilanz.android.reminders.SupplementReminderPreferences
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.ChoiceRow
import com.bissbilanz.android.ui.components.ExactAlarmPrompt
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.HeaderIconAction
import com.bissbilanz.android.ui.components.LedgerNotice
import com.bissbilanz.android.ui.components.LinkAction
import com.bissbilanz.android.ui.components.NoticeTone
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.ReminderEditSheet
import com.bissbilanz.android.ui.components.SettingCaption
import com.bissbilanz.android.ui.components.SettingNavRow
import com.bissbilanz.android.ui.components.SettingsSection
import com.bissbilanz.android.ui.components.mealTypeDisplayName
import com.bissbilanz.android.ui.components.rememberExactAlarmsAllowed
import com.bissbilanz.android.ui.components.scheduleDisplayName
import com.bissbilanz.android.ui.components.weekdayLabels
import com.bissbilanz.android.ui.openNotificationSettings
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.RemindersViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.api.generated.model.Reminder
import com.bissbilanz.api.generated.model.ReminderUpdate
import com.bissbilanz.util.mealTypes
import org.koin.androidx.compose.koinViewModel
import org.koin.compose.koinInject

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RemindersScreen(navController: NavController) {
    val viewModel: RemindersViewModel = koinViewModel()
    val barRoutes = LocalBarRoutes.current
    val reminders by viewModel.reminders.collectAsStateWithLifecycle()
    val supplementReminders by viewModel.supplementReminders.collectAsStateWithLifecycle()
    val customMealTypes by viewModel.customMealTypes.collectAsStateWithLifecycle()
    val snackbarMessage by viewModel.snackbarMessage.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val snackbarHostState = remember { SnackbarHostState() }

    val reminderPrefs: SupplementReminderPreferences = koinInject()
    var snoozeMinutes by remember { mutableIntStateOf(reminderPrefs.snoozeMinutes) }
    var notificationsEnabled by remember {
        mutableStateOf(NotificationManagerCompat.from(context).areNotificationsEnabled())
    }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        notificationsEnabled = NotificationManagerCompat.from(context).areNotificationsEnabled()
    }
    val exactAlarmsAllowed = rememberExactAlarmsAllowed()

    var showForm by remember { mutableStateOf(false) }
    var editingReminderId by remember { mutableStateOf<String?>(null) }

    val mealTypeOptions = remember(customMealTypes) { mealTypes + customMealTypes.map { it.name } }

    LaunchedEffect(Unit) { viewModel.refresh() }

    UiMessageSnackbar(snackbarMessage, snackbarHostState, viewModel::clearSnackbar)

    @Composable
    fun snoozeLabel(minutes: Int) =
        if (minutes % 60 == 0 && minutes >= 60) {
            stringResource(R.string.settings_snooze_hours, minutes / 60)
        } else {
            stringResource(R.string.settings_snooze_minutes, minutes)
        }

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            AppTopBar(
                scrollBehavior = scrollBehavior,
                title = stringResource(R.string.reminders_title),
                onBack = { navController.popBackStack() },
                actions = {
                    // A header action rather than a floating button: the tab bar's "+" means
                    // "log food", and two round "+" buttons would compete.
                    HeaderIconAction(
                        icon = Icons.Default.Add,
                        contentDescription = stringResource(R.string.reminders_add),
                        onClick = {
                            editingReminderId = null
                            showForm = true
                        },
                        tint = Ledger.colors.accent,
                    )
                },
            )
        },
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
    ) { padding ->
        if (showForm) {
            ReminderEditSheet(
                reminderId = editingReminderId,
                mealTypeOptions = mealTypeOptions,
                hasExistingReminders = reminders.isNotEmpty(),
                onDismiss = {
                    showForm = false
                    editingReminderId = null
                },
                onSaved = {
                    showForm = false
                    editingReminderId = null
                    viewModel.refresh()
                },
            )
        }

        PullToRefreshWrapper(
            onRefresh = { viewModel.refresh() },
            modifier = Modifier.fillMaxSize().padding(padding),
        ) {
            Column(
                modifier =
                    Modifier
                        .fillMaxSize()
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = Dimens.ScreenPadding)
                        .padding(top = 8.dp, bottom = Dimens.ScreenPadding),
                verticalArrangement = Arrangement.spacedBy(Dimens.CardGap + 8.dp),
            ) {
                // Why reminders would not arrive comes first, where it cannot be missed.
                if (!notificationsEnabled || !exactAlarmsAllowed) {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        if (!notificationsEnabled) {
                            LedgerNotice(
                                text = stringResource(R.string.settings_reminders_permission_missing),
                                icon = Icons.Outlined.NotificationsOff,
                                tone = NoticeTone.Warning,
                            ) {
                                LinkAction(
                                    stringResource(R.string.settings_reminders_permission_grant),
                                    { openNotificationSettings(context) },
                                )
                            }
                        }
                        ExactAlarmPrompt()
                    }
                }

                SettingsSection(stringResource(R.string.reminders_list_title)) {
                    if (reminders.isEmpty()) {
                        SettingCaption(stringResource(R.string.reminders_empty), Modifier.padding(vertical = 12.dp))
                    } else {
                        reminders.forEachIndexed { index, reminder ->
                            ReminderRow(
                                reminder = reminder,
                                onClick = {
                                    editingReminderId = reminder.id
                                    showForm = true
                                },
                                onToggle = {
                                    viewModel.updateReminder(reminder.id, ReminderUpdate(enabled = !reminder.enabled))
                                },
                                divider = index != reminders.lastIndex,
                            )
                        }
                    }
                }

                SettingsSection(
                    title = stringResource(R.string.reminders_supplements_title),
                    description = stringResource(R.string.reminders_supplements_desc),
                ) {
                    if (supplementReminders.isEmpty()) {
                        SettingCaption(
                            stringResource(R.string.reminders_supplements_empty),
                            Modifier.padding(vertical = 12.dp),
                        )
                    } else {
                        supplementReminders.forEachIndexed { index, supplement ->
                            SettingNavRow(
                                label = supplement.name,
                                supportingText = scheduleDisplayName(supplement),
                                value = supplement.reminderTimes.orEmpty().joinToString(", "),
                                onClick = {
                                    navController.openDestination("supplements", barRoutes)
                                    navController.currentBackStackEntry
                                        ?.savedStateHandle
                                        ?.set(NAV_KEY_EDIT_SUPPLEMENT_ID, supplement.id)
                                },
                                divider = index != supplementReminders.lastIndex,
                            )
                        }
                    }
                }

                // Snooze duration + notification-permission nudge, moved here from Settings
                // since they now apply to every reminder kind, not just supplements.
                SettingsSection(stringResource(R.string.settings_reminders_title)) {
                    ChoiceRow(
                        label = stringResource(R.string.settings_snooze_duration),
                        selectedLabel = snoozeLabel(snoozeMinutes),
                        valueMono = true,
                        options = SupplementReminderPreferences.SNOOZE_PRESETS.map { snoozeLabel(it) to it },
                        onSelect = { minutes ->
                            snoozeMinutes = minutes
                            reminderPrefs.snoozeMinutes = minutes
                        },
                        divider = false,
                    )

                    SettingCaption(
                        stringResource(
                            if (exactAlarmsAllowed) {
                                R.string.settings_reminders_on_time_note
                            } else {
                                R.string.settings_reminders_delay_note
                            },
                        ),
                        Modifier.padding(top = 12.dp),
                    )
                }
            }
        }
    }
}

/**
 * A reminder as a ledger line: what it is for (and the meal), its days below, the time in mono
 * and its switch on the right. The row opens the reminder; the switch turns it on and off.
 */
@Composable
private fun ReminderRow(
    reminder: Reminder,
    onClick: () -> Unit,
    onToggle: () -> Unit,
    divider: Boolean,
) {
    val dayLabels = weekdayLabels()
    val days =
        if (reminder.weekdays.size == 7) {
            stringResource(R.string.reminders_every_day)
        } else {
            reminder.weekdays.sorted().joinToString(", ") { dayLabels[it] }
        }
    val kind =
        when (reminder.kind) {
            Reminder.Kind.weight -> stringResource(R.string.reminders_kind_weight)
            Reminder.Kind.meal -> stringResource(R.string.reminders_kind_meal)
            Reminder.Kind.sleep -> stringResource(R.string.reminders_kind_sleep)
        }
    val meal = if (reminder.kind == Reminder.Kind.meal) reminder.mealType?.let { mealTypeDisplayName(it) } else null
    Column(modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier.fillMaxWidth().heightIn(min = Dimens.PickerRowHeight),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(
                modifier =
                    Modifier
                        .weight(1f)
                        .clickable(role = Role.Button, onClickLabel = stringResource(R.string.reminders_edit), onClick = onClick)
                        .padding(vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(
                        listOfNotNull(kind, meal).joinToString(" · "),
                        style = Ledger.type.bodyDense,
                        color = if (reminder.enabled) Ledger.colors.ink else Ledger.colors.secondary,
                    )
                    Text(days, style = Ledger.type.label, color = Ledger.colors.secondary)
                }
                Text(
                    reminder.time,
                    style = Ledger.type.rowValueLarge,
                    color = if (reminder.enabled) Ledger.colors.ink else Ledger.colors.tertiary,
                    maxLines = 1,
                )
            }
            Switch(checked = reminder.enabled, onCheckedChange = { onToggle() })
        }
        if (divider) HairlineRule()
    }
}
