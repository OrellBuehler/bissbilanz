package com.bissbilanz.android.fasting

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.bissbilanz.android.MainActivity
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.AppLanguage
import com.bissbilanz.android.util.formatDayMonth
import kotlinx.datetime.TimeZone
import kotlinx.datetime.toLocalDateTime
import java.util.Locale
import kotlin.time.Clock
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Instant

/**
 * The ongoing "fast in progress" notification — Android's stand-in for the iOS
 * Live Activity, promoted to a Live Update on Android 16. The chronometer ticks the
 * elapsed time without the app; only the progress bar is re-posted, at the coarse steps
 * of [FastingLiveUpdate.nextRefresh]. End Fast is handled by [EndFastReceiver].
 */
object FastingNotifier {
    const val CHANNEL_ID = "fasting"
    const val NOTIFICATION_ID = 4201

    private const val REQUEST_OPEN = 0
    private const val REQUEST_END = 1
    private const val REQUEST_DISMISSED = 2
    private const val REQUEST_REFRESH = 3
    private val refreshWindow = 10.minutes

    // The POST_NOTIFICATIONS guard is the `hasPermission` check below;
    // lint cannot follow it through the helper, hence the suppression.
    @SuppressLint("MissingPermission")
    fun show(
        context: Context,
        session: FastingSession,
        now: Instant = Clock.System.now(),
    ) {
        val prefs = FastingNotificationPreferences(context)
        if (!prefs.enabled || prefs.dismissedSessionId == session.id || !hasPermission(context)) {
            clear(context)
            return
        }
        ensureChannel(context)
        NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, build(context, session, now))
        scheduleRefresh(context, FastingLiveUpdate.nextRefresh(session, now))
    }

    fun clear(context: Context) {
        NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID)
        scheduleRefresh(context, null)
    }

    fun restore(
        context: Context,
        store: FastingSessionStore,
    ) {
        val session = store.loadCurrent()
        if (session != null) show(context, session) else clear(context)
    }

    fun onDismissed(
        context: Context,
        sessionId: String?,
    ) {
        FastingNotificationPreferences(context).dismissedSessionId = sessionId
        scheduleRefresh(context, null)
    }

    internal fun build(
        context: Context,
        session: FastingSession,
        now: Instant,
        sdkInt: Int = Build.VERSION.SDK_INT,
    ): Notification {
        val localized = AppLanguage.localized(context)
        val reached = FastingLiveUpdate.reached(session, now)
        val endsAt = clockLabel(session.targetEnd, now, localized.resources.configuration.locales[0])
        val builder =
            NotificationCompat
                .Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_fasting)
                .setContentTitle(
                    localized.getString(if (reached) R.string.fasting_notification_title_reached else R.string.fasting_notification_title),
                ).setContentText(
                    localized.getString(
                        if (reached) R.string.fasting_notification_reached else R.string.fasting_notification_running,
                        session.targetHours,
                        endsAt,
                    ),
                ).setStyle(NotificationCompat.ProgressStyle().setProgress(FastingLiveUpdate.progress(session, now)))
                .setUsesChronometer(true)
                .setWhen(session.startedAtEpochMs)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setContentIntent(openApp(context))
                .setDeleteIntent(receiverIntent(context, FastingLiveUpdateReceiver.ACTION_DISMISSED, REQUEST_DISMISSED, session.id))
                .addAction(0, localized.getString(R.string.fasting_end), endFast(context))
                .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
        if (FastingLiveUpdate.requestsPromotion(sdkInt)) builder.setRequestPromotedOngoing(true)
        return builder.build()
    }

    internal fun clockLabel(
        at: Instant,
        now: Instant,
        locale: Locale,
        zone: TimeZone = TimeZone.currentSystemDefault(),
    ): String {
        val local = at.toLocalDateTime(zone)
        val time = "${local.hour.toString().padStart(2, '0')}:${local.minute.toString().padStart(2, '0')}"
        return if (local.date == now.toLocalDateTime(zone).date) time else "${formatDayMonth(local.date, locale)} $time"
    }

    private fun scheduleRefresh(
        context: Context,
        at: Instant?,
    ) {
        val alarmManager = context.getSystemService(AlarmManager::class.java) ?: return
        val operation = receiverIntent(context, FastingLiveUpdateReceiver.ACTION_REFRESH, REQUEST_REFRESH)
        if (at == null) {
            alarmManager.cancel(operation)
        } else {
            alarmManager.setWindow(AlarmManager.RTC, at.toEpochMilliseconds(), refreshWindow.inWholeMilliseconds, operation)
        }
    }

    // Every intent names its component and every PendingIntent is immutable, so none is
    // the implicit, mutable PendingIntent CodeQL's implicit-pendingintents query looks
    // for. It does not read Kotlin's `X::class.java` as an explicit target, so the target
    // is also spelled out through setClassName/setPackage on a plain local — inside
    // `apply {}` the query does not associate the calls with the intent.
    private fun openApp(context: Context): PendingIntent {
        val openIntent = Intent(context, MainActivity::class.java)
        openIntent.setClassName(context, MainActivity::class.java.name)
        openIntent.setPackage(context.packageName)
        openIntent.flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        openIntent.putExtra(MainActivity.EXTRA_NAVIGATE_TO, "fasting")
        return PendingIntent.getActivity(
            context,
            REQUEST_OPEN,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun endFast(context: Context): PendingIntent {
        val endIntent = Intent(context, EndFastReceiver::class.java)
        endIntent.setClassName(context, EndFastReceiver::class.java.name)
        endIntent.setPackage(context.packageName)
        return PendingIntent.getBroadcast(
            context,
            REQUEST_END,
            endIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun receiverIntent(
        context: Context,
        action: String,
        requestCode: Int,
        sessionId: String? = null,
    ): PendingIntent {
        val intent = Intent(context, FastingLiveUpdateReceiver::class.java)
        intent.setClassName(context, FastingLiveUpdateReceiver::class.java.name)
        intent.setPackage(context.packageName)
        intent.action = action
        if (sessionId != null) intent.putExtra(FastingLiveUpdateReceiver.EXTRA_SESSION_ID, sessionId)
        return PendingIntent.getBroadcast(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    /**
     * POST_NOTIFICATIONS is runtime-granted from API 33. Without it the fast still
     * runs — only the lock-screen surface is missing — so callers ignore the result.
     */
    private fun hasPermission(context: Context): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED

    private fun ensureChannel(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        manager.createNotificationChannel(
            NotificationChannel(
                CHANNEL_ID,
                AppLanguage.localized(context).getString(R.string.fasting_notification_channel),
                NotificationManager.IMPORTANCE_LOW,
            ).apply {
                description = AppLanguage.localized(context).getString(R.string.fasting_notification_channel_desc)
                setShowBadge(false)
            },
        )
    }
}
