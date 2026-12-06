package com.bissbilanz.android.ui.screens

import android.app.NotificationManager
import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.core.app.NotificationManagerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.fasting.FastingLiveUpdate
import com.bissbilanz.android.fasting.FastingNotificationPreferences
import com.bissbilanz.android.fasting.FastingNotifier
import com.bissbilanz.android.fasting.FastingSession
import com.bissbilanz.android.ui.components.SettingActionRow
import com.bissbilanz.android.ui.components.SettingNavRow
import com.bissbilanz.android.ui.components.SettingToggleRow
import com.bissbilanz.android.ui.components.SettingsSection
import com.bissbilanz.android.ui.openNotificationChannelSettings
import com.bissbilanz.android.ui.openNotificationSettings
import com.bissbilanz.android.ui.openPromotedNotificationSettings
import com.bissbilanz.android.ui.util.rememberPreference
import org.koin.java.KoinJavaComponent

internal data class FastingNotificationAccess(
    val notificationsAllowed: Boolean,
    val promotionAllowed: Boolean,
    val minimized: Boolean = false,
)

/**
 * A minimized channel cannot be promoted, and a failing promotion check counts as
 * allowed: the row it would show leads to a setting that may not exist.
 */
internal fun readFastingNotificationAccess(
    context: Context,
    promotes: Boolean = FastingLiveUpdate.requestsPromotion(),
    canPostPromoted: () -> Boolean = { NotificationManagerCompat.from(context).canPostPromotedNotifications() },
    reportError: (Throwable) -> Unit = { KoinJavaComponent.getKoin().get<ErrorReporter>().captureException(it) },
): FastingNotificationAccess {
    val importance = NotificationManagerCompat.from(context).getNotificationChannel(FastingNotifier.CHANNEL_ID)?.importance
    val promotionAllowed =
        !promotes ||
            try {
                canPostPromoted()
            } catch (e: Exception) {
                reportError(e)
                true
            }
    return FastingNotificationAccess(
        notificationsAllowed = FastingNotifier.canPost(context),
        promotionAllowed = promotionAllowed,
        minimized = promotes && importance == NotificationManager.IMPORTANCE_MIN,
    )
}

@Composable
internal fun FastingNotificationSection(
    session: FastingSession?,
    onEnabledChange: (Boolean) -> Unit,
    onAccessChange: () -> Unit,
    onAllowNotifications: (Context) -> Unit = ::openNotificationSettings,
    readAccess: (Context) -> FastingNotificationAccess = { readFastingNotificationAccess(it) },
) {
    val context = LocalContext.current
    val prefs = remember(context) { FastingNotificationPreferences(context) }
    val enabled by rememberPreference(prefs.prefs) { prefs.enabled }
    val dismissedId by rememberPreference(prefs.prefs) { prefs.dismissedSessionId }
    var access by remember { mutableStateOf(readAccess(context)) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        val fresh = readAccess(context)
        if (fresh != access) {
            access = fresh
            onAccessChange()
        }
    }

    val blocked = enabled && !access.notificationsAllowed
    val dismissed = enabled && !blocked && session != null && dismissedId == session.id
    val minimized = enabled && !blocked && access.minimized
    val promotionOff = enabled && !blocked && !access.promotionAllowed

    SettingsSection(stringResource(R.string.fasting_notification_section)) {
        SettingToggleRow(
            label = stringResource(R.string.fasting_notification_toggle),
            supportingText = stringResource(R.string.fasting_notification_toggle_desc),
            checked = enabled,
            onCheckedChange = onEnabledChange,
            divider = blocked || dismissed || minimized || promotionOff,
        )
        if (blocked) {
            SettingNavRow(
                label = stringResource(R.string.fasting_notification_blocked),
                supportingText = stringResource(R.string.fasting_notification_blocked_desc),
                onClick = { onAllowNotifications(context) },
                divider = false,
            )
        }
        if (dismissed) {
            SettingActionRow(
                label = stringResource(R.string.fasting_notification_show_again),
                supportingText = stringResource(R.string.fasting_notification_dismissed_desc),
                onClick = { onEnabledChange(true) },
                divider = minimized || promotionOff,
            )
        }
        if (minimized) {
            SettingNavRow(
                label = stringResource(R.string.fasting_notification_minimized),
                supportingText = stringResource(R.string.fasting_notification_minimized_desc),
                onClick = { openNotificationChannelSettings(context, FastingNotifier.CHANNEL_ID) },
                divider = promotionOff,
            )
        }
        if (promotionOff) {
            SettingNavRow(
                label = stringResource(R.string.fasting_live_updates_off),
                supportingText = stringResource(R.string.fasting_live_updates_desc),
                onClick = { openPromotedNotificationSettings(context) },
                divider = false,
            )
        }
    }
}
