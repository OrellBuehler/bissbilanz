package com.bissbilanz.android.ui

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import android.util.Log

/**
 * Opens this app's notification settings. The only route left once POST_NOTIFICATIONS has
 * been denied twice — the system stops showing the runtime dialog at that point.
 */
fun openNotificationSettings(context: Context) {
    val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
    intent.putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    context.startActivity(intent)
}

fun openNotificationChannelSettings(
    context: Context,
    channelId: String,
) {
    val intent = Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
    intent.putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
    intent.putExtra(Settings.EXTRA_CHANNEL_ID, channelId)
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    context.startActivity(intent)
}

/**
 * The per-app Live Updates switch (API 36). Google warns the page may be missing on some
 * devices, so the app's notification settings stand in for it. Lint cannot follow the
 * `sdkInt` guard through the parameter, hence the InlinedApi suppression.
 */
@SuppressLint("InlinedApi")
fun openPromotedNotificationSettings(
    context: Context,
    sdkInt: Int = Build.VERSION.SDK_INT,
) {
    if (sdkInt < Build.VERSION_CODES.BAKLAVA) {
        openNotificationSettings(context)
        return
    }
    val intent = Intent(Settings.ACTION_APP_NOTIFICATION_PROMOTION_SETTINGS)
    intent.putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    try {
        context.startActivity(intent)
    } catch (e: ActivityNotFoundException) {
        Log.w("NotificationSettings", "No Live Updates settings page, opening notification settings", e)
        openNotificationSettings(context)
    }
}
