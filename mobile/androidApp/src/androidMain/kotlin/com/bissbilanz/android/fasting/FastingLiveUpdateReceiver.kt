package com.bissbilanz.android.fasting

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.bissbilanz.ErrorReporter
import org.koin.java.KoinJavaComponent

class FastingLiveUpdateReceiver : BroadcastReceiver() {
    override fun onReceive(
        context: Context,
        intent: Intent,
    ) {
        val koin = KoinJavaComponent.getKoin()
        try {
            when (intent.action) {
                ACTION_REFRESH -> FastingNotifier.restore(context, koin.get<FastingSessionStore>())
                ACTION_DISMISSED -> FastingNotifier.onDismissed(context, intent.getStringExtra(EXTRA_SESSION_ID))
            }
        } catch (e: Exception) {
            koin.get<ErrorReporter>().captureException(e)
        }
    }

    companion object {
        const val ACTION_REFRESH = "com.bissbilanz.android.fasting.REFRESH"
        const val ACTION_DISMISSED = "com.bissbilanz.android.fasting.DISMISSED"
        const val EXTRA_SESSION_ID = "session_id"
    }
}
