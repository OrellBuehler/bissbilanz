package com.bissbilanz.android.ui.components.training

import android.Manifest
import android.os.Build
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Alarm
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.bissbilanz.android.R
import com.bissbilanz.android.training.WorkoutAlerts
import com.bissbilanz.android.ui.components.LedgerNotice
import com.bissbilanz.android.ui.components.LinkAction
import com.bissbilanz.android.ui.components.SettingNavRow
import com.bissbilanz.android.ui.components.openExactAlarmSettings
import com.bissbilanz.android.ui.openNotificationSettings
import com.bissbilanz.android.util.isPermanentlyDenied
import org.koin.compose.koinInject

/** What is missing for the news that a rest is over, and the way to allow it. */
private class AlertAccess(
    val gap: WorkoutAlerts.Gap,
    val allow: () -> Unit,
)

@Composable
private fun rememberAlertAccess(alerts: WorkoutAlerts): AlertAccess? {
    val context = LocalContext.current
    val activity = LocalActivity.current
    var gap by remember { mutableStateOf(alerts.gap()) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { gap = alerts.gap() }
    val launcher =
        rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            gap = alerts.gap()
            if (!granted && activity.isPermanentlyDenied(Manifest.permission.POST_NOTIFICATIONS)) openNotificationSettings(context)
        }
    return gap?.let {
        AlertAccess(it) {
            when {
                it == WorkoutAlerts.Gap.EXACT_ALARMS -> openExactAlarmSettings(context)
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU -> launcher.launch(Manifest.permission.POST_NOTIFICATIONS)
                else -> openNotificationSettings(context)
            }
        }
    }
}

private val WorkoutAlerts.Gap.text
    get() =
        when (this) {
            WorkoutAlerts.Gap.NOTIFICATIONS -> R.string.training_alert_notifications
            WorkoutAlerts.Gap.EXACT_ALARMS -> R.string.training_alert_exact
        }

/** Asks during a rest, the moment it is about, until it is allowed or put away. */
@Composable
fun WorkoutAlertNotice(modifier: Modifier = Modifier) {
    val alerts: WorkoutAlerts = koinInject()
    var dismissed by remember { mutableStateOf(alerts.gapDismissed) }
    val access = rememberAlertAccess(alerts)
    if (access == null || dismissed) return
    LedgerNotice(
        text = stringResource(access.gap.text),
        modifier = modifier.padding(bottom = 14.dp),
        icon = Icons.Outlined.Alarm,
        onDismiss = {
            alerts.gapDismissed = true
            dismissed = true
        },
        dismissDescription = stringResource(R.string.training_alert_dismiss),
    ) {
        LinkAction(stringResource(R.string.training_alert_allow), access.allow)
    }
}

/** The same in the settings, where it stays until it is allowed. */
@Composable
fun WorkoutAlertRow() {
    val access = rememberAlertAccess(koinInject()) ?: return
    SettingNavRow(
        label = stringResource(R.string.training_alert),
        supportingText = stringResource(access.gap.text),
        onClick = access.allow,
    )
}
