package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Bedtime
import androidx.compose.material.icons.filled.MonitorWeight
import androidx.compose.material.icons.filled.Restaurant
import androidx.compose.material3.*
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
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
import com.bissbilanz.android.ui.components.AppCard
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.ChoiceDropdown
import com.bissbilanz.android.ui.components.ExactAlarmPrompt
import com.bissbilanz.android.ui.components.LedgerFab
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.ReminderEditSheet
import com.bissbilanz.android.ui.components.mealTypeDisplayName
import com.bissbilanz.android.ui.components.rememberExactAlarmsAllowed
import com.bissbilanz.android.ui.components.weekdayLabels
import com.bissbilanz.android.ui.openNotificationSettings
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.viewmodels.RemindersViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.api.generated.model.Reminder
import com.bissbilanz.api.generated.model.ReminderUpdate
import com.bissbilanz.model.Supplement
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
            )
        },
        floatingActionButton = {
            LedgerFab(onClick = {
                editingReminderId = null
                showForm = true
            }) {
                Icon(Icons.Default.Add, stringResource(R.string.reminders_add))
            }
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
                        .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(Dimens.CardGap),
            ) {
                // Snooze duration + notification-permission nudge, moved here from Settings
                // since they now apply to every reminder kind, not just supplements.
                AppCard(modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(16.dp)) {
                        Text(
                            stringResource(R.string.settings_reminders_title),
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.SemiBold,
                        )
                        Spacer(modifier = Modifier.height(8.dp))
                        ChoiceDropdown(
                            selectedLabel = snoozeLabel(snoozeMinutes),
                            options = SupplementReminderPreferences.SNOOZE_PRESETS.map { snoozeLabel(it) to it },
                            onSelect = { minutes ->
                                snoozeMinutes = minutes
                                reminderPrefs.snoozeMinutes = minutes
                            },
                            label = stringResource(R.string.settings_snooze_duration),
                        )

                        if (!notificationsEnabled) {
                            Spacer(modifier = Modifier.height(8.dp))
                            Text(
                                stringResource(R.string.settings_reminders_permission_missing),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.error,
                            )
                            TextButton(onClick = { openNotificationSettings(context) }) {
                                Text(stringResource(R.string.settings_reminders_permission_grant))
                            }
                        }

                        ExactAlarmPrompt()

                        Spacer(modifier = Modifier.height(8.dp))
                        Text(
                            stringResource(
                                if (exactAlarmsAllowed) {
                                    R.string.settings_reminders_on_time_note
                                } else {
                                    R.string.settings_reminders_delay_note
                                },
                            ),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }

                if (reminders.isEmpty()) {
                    Text(
                        stringResource(R.string.reminders_empty),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(vertical = 8.dp),
                    )
                } else {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        reminders.forEach { reminder ->
                            ReminderRow(
                                reminder = reminder,
                                onClick = {
                                    editingReminderId = reminder.id
                                    showForm = true
                                },
                                onToggle = {
                                    viewModel.updateReminder(reminder.id, ReminderUpdate(enabled = !reminder.enabled))
                                },
                            )
                        }
                    }
                }

                AppCard(modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(16.dp)) {
                        Text(
                            stringResource(R.string.reminders_supplements_title),
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.SemiBold,
                        )
                        Text(
                            stringResource(R.string.reminders_supplements_desc),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Spacer(modifier = Modifier.height(8.dp))
                        if (supplementReminders.isEmpty()) {
                            Text(
                                stringResource(R.string.reminders_supplements_empty),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        } else {
                            supplementReminders.forEach { supplement ->
                                SupplementReminderRow(
                                    supplement = supplement,
                                    onClick = {
                                        navController.openDestination("supplements", barRoutes)
                                        navController.currentBackStackEntry
                                            ?.savedStateHandle
                                            ?.set(NAV_KEY_EDIT_SUPPLEMENT_ID, supplement.id)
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

@Composable
private fun ReminderRow(
    reminder: Reminder,
    onClick: () -> Unit,
    onToggle: () -> Unit,
) {
    val icon = reminderKindIcon(reminder.kind)
    val dayLabels = weekdayLabels()
    AppCard(modifier = Modifier.fillMaxWidth(), onClick = onClick) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(16.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(modifier = Modifier.width(16.dp))
            Text(reminderSummary(reminder, dayLabels), modifier = Modifier.weight(1f))
            Switch(checked = reminder.enabled, onCheckedChange = { onToggle() })
        }
    }
}

@Composable
private fun SupplementReminderRow(
    supplement: Supplement,
    onClick: () -> Unit,
) {
    Row(
        modifier =
            Modifier
                .fillMaxWidth()
                .clip(MaterialTheme.shapes.small)
                .clickable(onClick = onClick)
                .heightIn(min = 48.dp)
                .padding(vertical = 8.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(supplement.name, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
        Text(
            supplement.reminderTimes.orEmpty().joinToString(", "),
            modifier = Modifier.padding(start = 8.dp),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

private fun reminderKindIcon(kind: Reminder.Kind): ImageVector =
    when (kind) {
        Reminder.Kind.weight -> Icons.Default.MonitorWeight
        Reminder.Kind.meal -> Icons.Default.Restaurant
        Reminder.Kind.sleep -> Icons.Default.Bedtime
    }

/** e.g. "Lunch · 12:30 · Mon, Tue, Wed, Thu, Fri" or "08:00 · Every day". */
@Composable
private fun reminderSummary(
    reminder: Reminder,
    dayLabels: List<String>,
): String {
    val parts = mutableListOf<String>()
    if (reminder.kind == Reminder.Kind.meal) {
        reminder.mealType?.let { parts.add(mealTypeDisplayName(it)) }
    }
    parts.add(reminder.time)
    parts.add(
        if (reminder.weekdays.size == 7) {
            stringResource(R.string.reminders_every_day)
        } else {
            reminder.weekdays.sorted().joinToString(", ") { dayLabels[it] }
        },
    )
    return parts.joinToString(" · ")
}
