package com.bissbilanz.android.ui.screens

import android.app.NotificationManager
import android.content.Context
import android.os.Build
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
import com.bissbilanz.android.R
import com.bissbilanz.android.fasting.FastingLiveUpdate
import com.bissbilanz.android.fasting.FastingNotificationPreferences
import com.bissbilanz.android.fasting.FastingNotifier
import com.bissbilanz.android.fasting.FastingSession
import com.bissbilanz.android.ui.components.SettingActionRow
import com.bissbilanz.android.ui.components.SettingNavRow
import com.bissbilanz.android.ui.components.SettingToggleRow
import com.bissbilanz.android.ui.components.SettingsSection
import com.bissbilanz.android.ui.openNotificationSettings
import com.bissbilanz.android.ui.openPromotedNotificationSettings
import com.bissbilanz.android.ui.util.rememberPreference

internal data class FastingNotificationAccess(
    val notificationsAllowed: Boolean,
    val promotionAllowed: Boolean,
)

internal fun readFastingNotificationAccess(context: Context): FastingNotificationAccess {
    val manager = NotificationManagerCompat.from(context)
    val channelBlocked = manager.getNotificationChannel(FastingNotifier.CHANNEL_ID)?.importance == NotificationManager.IMPORTANCE_NONE
    return FastingNotificationAccess(
        notificationsAllowed = manager.areNotificationsEnabled() && !channelBlocked,
        promotionAllowed = !FastingLiveUpdate.requestsPromotion(Build.VERSION.SDK_INT) || manager.canPostPromotedNotifications(),
    )
}

@Composable
internal fun FastingNotificationSection(
    session: FastingSession?,
    onEnabledChange: (Boolean) -> Unit,
    readAccess: (Context) -> FastingNotificationAccess = ::readFastingNotificationAccess,
) {
    val context = LocalContext.current
    val prefs = remember(context) { FastingNotificationPreferences(context) }
    val enabled by rememberPreference(prefs.prefs) { prefs.enabled }
    val dismissedId by rememberPreference(prefs.prefs) { prefs.dismissedSessionId }
    var access by remember { mutableStateOf(readAccess(context)) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { access = readAccess(context) }

    val blocked = enabled && !access.notificationsAllowed
    val dismissed = enabled && !blocked && session != null && dismissedId == session.id
    val promotionOff = enabled && !blocked && !access.promotionAllowed

    SettingsSection(stringResource(R.string.fasting_notification_section)) {
        SettingToggleRow(
            label = stringResource(R.string.fasting_notification_toggle),
            supportingText = stringResource(R.string.fasting_notification_toggle_desc),
            checked = enabled,
            onCheckedChange = onEnabledChange,
            divider = blocked || dismissed || promotionOff,
        )
        if (blocked) {
            SettingNavRow(
                label = stringResource(R.string.fasting_notification_blocked),
                supportingText = stringResource(R.string.fasting_notification_blocked_desc),
                onClick = { openNotificationSettings(context) },
                divider = false,
            )
        }
        if (dismissed) {
            SettingActionRow(
                label = stringResource(R.string.fasting_notification_show_again),
                supportingText = stringResource(R.string.fasting_notification_dismissed_desc),
                onClick = { onEnabledChange(true) },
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
