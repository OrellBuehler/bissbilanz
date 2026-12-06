package com.bissbilanz.android.fasting

import android.content.Context
import android.content.SharedPreferences

class FastingNotificationPreferences(
    context: Context,
) {
    val prefs: SharedPreferences = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    var enabled: Boolean
        get() = prefs.getBoolean(KEY_ENABLED, true)
        set(value) = prefs.edit().putBoolean(KEY_ENABLED, value).apply()

    var dismissedSessionId: String?
        get() = prefs.getString(KEY_DISMISSED, null)
        set(value) = prefs.edit().putString(KEY_DISMISSED, value).apply()

    companion object {
        private const val PREFS_NAME = "fasting_notification"
        private const val KEY_ENABLED = "enabled"
        private const val KEY_DISMISSED = "dismissed_session_id"
    }
}
