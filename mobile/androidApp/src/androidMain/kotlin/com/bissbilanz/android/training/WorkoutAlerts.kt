package com.bissbilanz.android.training

import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.edit
import com.bissbilanz.android.MainActivity
import com.bissbilanz.android.R
import com.bissbilanz.android.reminders.ReminderAlarms
import com.bissbilanz.android.ui.AppLanguage
import com.bissbilanz.api.generated.model.TrainingItem
import com.bissbilanz.api.generated.model.TrainingSet
import com.bissbilanz.training.SetKind
import com.bissbilanz.training.WorkoutPhase
import com.bissbilanz.training.WorkoutState
import com.bissbilanz.training.findSet
import com.bissbilanz.training.nextSetId
import com.bissbilanz.training.phaseAt
import kotlin.time.Clock
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Instant

/**
 * Tells the user that a rest or a timed set is over while the workout is not on the screen: an
 * alarm at its end and, when that goes off, a notification with the set that comes next.
 */
class WorkoutAlerts(
    private val context: Context,
) {
    /** What keeps the end of a rest from being announced, or from being on time. */
    enum class Gap { NOTIFICATIONS, EXACT_ALARMS }

    private val prefs = context.getSharedPreferences("workout_alerts", Context.MODE_PRIVATE)
    private var armedFor: Long? = null

    /** The workout is on the screen, which counts down, sounds and vibrates itself. */
    @Volatile
    var watched = false
        set(value) {
            field = value
            if (value) clear()
        }

    /** The user does not want to be asked about [gap] during a workout again. */
    var gapDismissed: Boolean
        get() = prefs.getBoolean(KEY_GAP_DISMISSED, false)
        set(value) = prefs.edit { putBoolean(KEY_GAP_DISMISSED, value) }

    fun gap(): Gap? =
        when {
            !canPost() -> Gap.NOTIFICATIONS
            !ReminderAlarms.canScheduleExact(context) -> Gap.EXACT_ALARMS
            else -> null
        }

    /** Keeps the alarm on the end of what is running now; null when no workout runs. */
    @Synchronized
    fun follow(workout: WorkoutState?) {
        if (workout == null) clear()
        val end = workout?.runningUntil(Clock.System.now().toEpochMilliseconds())
        if (end == armedFor) return
        armedFor = end
        val alarmManager = context.getSystemService(AlarmManager::class.java) ?: return
        if (end == null) {
            alarmIntent(PendingIntent.FLAG_NO_CREATE)?.let {
                alarmManager.cancel(it)
                it.cancel()
            }
        } else {
            ReminderAlarms.set(alarmManager, end, checkNotNull(alarmIntent(PendingIntent.FLAG_UPDATE_CURRENT)))
        }
    }

    /** The alarm went off: closes what is over in [store] and says so. */
    suspend fun announce(store: WorkoutStore) {
        store.load()
        if (watched) return
        val before = store.workout.value ?: return
        store.settle()
        val after = store.workout.value ?: return
        val hold = before.hold
        if (hold != null && after.hold == null) {
            before.findSet(hold.setId)?.let { post(R.string.training_time_up, it) }
        } else if (before.rest != null && after.rest == null) {
            after.nextSetId()?.let(after::findSet)?.let { post(R.string.training_rest_over, it) }
        }
    }

    fun clear() = NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID)

    private fun WorkoutState.runningUntil(now: Long): Long? =
        when (phaseAt(now)) {
            WorkoutPhase.HOLDING -> hold?.endsAt
            WorkoutPhase.RESTING -> rest?.endsAt
            else -> null
        }?.let { Instant.parse(it).toEpochMilliseconds() }

    private fun canPost(): Boolean {
        val manager = NotificationManagerCompat.from(context)
        return manager.areNotificationsEnabled() &&
            manager.getNotificationChannel(CHANNEL_ID)?.importance != NotificationManager.IMPORTANCE_NONE
    }

    // The POST_NOTIFICATIONS guard is `canPost`; lint cannot follow it through the helper.
    @SuppressLint("MissingPermission")
    private fun post(
        title: Int,
        next: Pair<TrainingItem, TrainingSet>,
    ) {
        if (!canPost()) return
        val localized = AppLanguage.localized(context)
        ensureChannel(localized)
        val (item, set) = next
        val sameKind = item.sets.filter { it.kind == set.kind }
        val position = if (set.kind == SetKind.WARMUP) R.string.training_warmup_of else R.string.training_set_of
        val notification =
            NotificationCompat
                .Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_fasting)
                .setContentTitle(localized.getString(title))
                .setContentText("${item.name} · ${localized.getString(position, sameKind.indexOf(set) + 1, sameKind.size)}")
                .setContentIntent(openWorkout())
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setAutoCancel(true)
                .setTimeoutAfter(STALE_AFTER.inWholeMilliseconds)
                .build()
        NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, notification)
    }

    private fun ensureChannel(localized: Context) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        val channel =
            NotificationChannel(CHANNEL_ID, localized.getString(R.string.training_workout), NotificationManager.IMPORTANCE_HIGH)
        channel.description = localized.getString(R.string.training_alert_channel_desc)
        channel.enableVibration(true)
        channel.setShowBadge(false)
        manager.createNotificationChannel(channel)
    }

    // Both intents name their component and both PendingIntents are immutable, spelled out for
    // CodeQL as in FastingNotifier.
    private fun openWorkout(): PendingIntent {
        val openIntent = Intent(context, MainActivity::class.java)
        openIntent.setClassName(context, MainActivity::class.java.name)
        openIntent.setPackage(context.packageName)
        openIntent.flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        openIntent.putExtra(MainActivity.EXTRA_NAVIGATE_TO, "training/workout")
        return PendingIntent.getActivity(
            context,
            NOTIFICATION_ID,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun alarmIntent(flag: Int): PendingIntent? {
        val intent = Intent(context, WorkoutAlertReceiver::class.java)
        intent.setClassName(context, WorkoutAlertReceiver::class.java.name)
        intent.setPackage(context.packageName)
        return PendingIntent.getBroadcast(context, NOTIFICATION_ID, intent, flag or PendingIntent.FLAG_IMMUTABLE)
    }

    companion object {
        const val CHANNEL_ID = "workout"
        const val NOTIFICATION_ID = 4501
        private const val KEY_GAP_DISMISSED = "gap_dismissed"

        /** Longer after its end nobody waits for the news any more. */
        private val STALE_AFTER = 10.minutes
    }
}
