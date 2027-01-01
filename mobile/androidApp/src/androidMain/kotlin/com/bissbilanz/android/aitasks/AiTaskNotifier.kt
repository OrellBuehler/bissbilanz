package com.bissbilanz.android.aitasks

import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.bissbilanz.android.MainActivity
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.AppLanguage
import com.bissbilanz.api.generated.model.AiTask
import com.bissbilanz.util.TaskReply

/**
 * Tells the user the assistant gave up on a meal they sent it, or that Claude answered a
 * reply they sent about one.
 *
 * Those are the AI task outcomes worth interrupting for: a completion speaks for itself as
 * new diary entries, whereas a dismissal means the meal was never logged and an answer is
 * what the user asked for. Its own low-key channel so it can be muted without losing
 * supplement reminders.
 */
object AiTaskNotifier {
    const val CHANNEL_ID = "ai_tasks"
    const val GROUP_KEY = "com.bissbilanz.android.AI_TASKS"

    /** Clear of FastingNotifier's 4201 and the supplement summary's 4300; OutboxNotifier has 4401 and 4403 to 4405. */
    private const val SUMMARY_NOTIFICATION_ID = 4400
    const val REPLIES_SUMMARY_NOTIFICATION_ID = 4402
    const val REPLIES_GROUP_KEY = "com.bissbilanz.android.AI_TASK_REPLIES"

    /**
     * Returns whether the notifications were actually posted. Callers must not record
     * these tasks as announced when it returns false: without POST_NOTIFICATIONS
     * nothing was shown, and marking them would mean the user is never told once they
     * grant the permission.
     *
     * The POST_NOTIFICATIONS guard is the `hasPermission` early return below; lint
     * cannot follow it through the helper, hence the suppression.
     */
    @SuppressLint("MissingPermission")
    fun showDismissed(
        context: Context,
        tasks: List<AiTask>,
    ): Boolean {
        if (tasks.isEmpty() || !hasPermission(context)) return false
        ensureChannel(context)

        val manager = NotificationManagerCompat.from(context)
        for (task in tasks) {
            val body =
                task.resultSummary?.takeIf { it.isNotBlank() }
                    ?: AppLanguage.localized(context).getString(R.string.ai_tasks_notification_body_fallback)
            val notification =
                NotificationCompat
                    .Builder(context, CHANNEL_ID)
                    .setSmallIcon(R.drawable.ic_stat_ai_task)
                    .setContentTitle(AppLanguage.localized(context).getString(R.string.ai_tasks_notification_title))
                    .setContentText(body)
                    // The assistant's reason is prose and routinely longer than one line.
                    .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                    .setAutoCancel(true)
                    .setCategory(NotificationCompat.CATEGORY_STATUS)
                    .setGroup(GROUP_KEY)
                    .setContentIntent(openAiTasksIntent(context, notificationId(task.id)))
                    .build()
            manager.notify(notificationId(task.id), notification)
        }
        // Several tasks can be dismissed in one assistant session; the summary keeps
        // them collapsed into one row instead of flooding the shade.
        manager.notify(SUMMARY_NOTIFICATION_ID, summaryNotification(context))
        return true
    }

    fun notificationId(taskId: String): Int = taskId.hashCode() and 0x0FFF_FFFF

    @SuppressLint("MissingPermission")
    fun showReplies(
        context: Context,
        replies: List<TaskReply>,
    ): Boolean {
        if (replies.isEmpty() || !hasPermission(context)) return false
        ensureChannel(context)
        val strings = AppLanguage.localized(context)
        val manager = NotificationManagerCompat.from(context)
        for (reply in replies) {
            val id = notificationId(reply.message.id)
            val notification =
                NotificationCompat
                    .Builder(context, CHANNEL_ID)
                    .setSmallIcon(R.drawable.ic_stat_ai_task)
                    .setContentTitle(strings.getString(R.string.ai_tasks_reply_notification_title))
                    .setContentText(reply.message.text)
                    .setStyle(NotificationCompat.BigTextStyle().bigText(reply.message.text))
                    .setAutoCancel(true)
                    .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                    .setOnlyAlertOnce(true)
                    .setGroup(REPLIES_GROUP_KEY)
                    .setContentIntent(openAiTasksIntent(context, id))
                    .build()
            manager.notify(id, notification)
        }
        manager.notify(
            REPLIES_SUMMARY_NOTIFICATION_ID,
            NotificationCompat
                .Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_ai_task)
                .setContentTitle(strings.getString(R.string.ai_tasks_reply_notification_summary))
                .setGroup(REPLIES_GROUP_KEY)
                .setGroupSummary(true)
                .setOnlyAlertOnce(true)
                .setAutoCancel(true)
                .setContentIntent(openAiTasksIntent(context, REPLIES_SUMMARY_NOTIFICATION_ID))
                .build(),
        )
        return true
    }

    fun cancelReplies(
        context: Context,
        messageIds: Collection<String>,
    ) {
        if (messageIds.isEmpty()) return
        val manager = NotificationManagerCompat.from(context)
        val cancelled = messageIds.mapTo(mutableSetOf()) { notificationId(it) }
        cancelled.forEach { manager.cancel(it) }
        val active =
            context
                .getSystemService(NotificationManager::class.java)
                ?.activeNotifications
                .orEmpty()
                .map { it.id to it.notification.group }
        if (!replyStillShown(active, cancelled)) manager.cancel(REPLIES_SUMMARY_NOTIFICATION_ID)
    }

    fun replyStillShown(
        active: List<Pair<Int, String?>>,
        cancelled: Set<Int>,
    ): Boolean =
        active.any { (id, group) ->
            id != REPLIES_SUMMARY_NOTIFICATION_ID && id !in cancelled && group == REPLIES_GROUP_KEY
        }

    fun repliesEnabled(context: Context): Boolean {
        if (!hasPermission(context) || !NotificationManagerCompat.from(context).areNotificationsEnabled()) return false
        val channel = context.getSystemService(NotificationManager::class.java)?.getNotificationChannel(CHANNEL_ID)
        return channel == null || channel.importance != NotificationManager.IMPORTANCE_NONE
    }

    /** The server refused something the user had sent; [route] is where it can be changed or sent again. */
    @SuppressLint("MissingPermission")
    fun showNotSent(
        context: Context,
        id: Int,
        title: String,
        text: String,
        route: String,
    ): Boolean {
        if (!hasPermission(context)) return false
        ensureChannel(context)
        val notification =
            NotificationCompat
                .Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_ai_task)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(NotificationCompat.BigTextStyle().bigText(text))
                .setAutoCancel(true)
                .setCategory(NotificationCompat.CATEGORY_ERROR)
                .setContentIntent(openIntent(context, id, route))
                .build()
        NotificationManagerCompat.from(context).notify(id, notification)
        return true
    }

    private fun summaryNotification(context: Context) =
        NotificationCompat
            .Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_ai_task)
            .setContentTitle(AppLanguage.localized(context).getString(R.string.ai_tasks_notification_summary))
            .setGroup(GROUP_KEY)
            .setGroupSummary(true)
            .setAutoCancel(true)
            .setContentIntent(openAiTasksIntent(context, SUMMARY_NOTIFICATION_ID))
            .build()

    private fun openAiTasksIntent(
        context: Context,
        requestCode: Int,
    ): PendingIntent = openIntent(context, requestCode, "ai-tasks")

    // Named component plus an immutable PendingIntent, so this is not the implicit,
    // mutable PendingIntent CodeQL's implicit-pendingintents query looks for. It does
    // not read Kotlin's `X::class.java` as an explicit target, so the target is also
    // spelled out through setClassName/setPackage on a plain local.
    private fun openIntent(
        context: Context,
        requestCode: Int,
        route: String,
    ): PendingIntent {
        val openIntent = Intent(context, MainActivity::class.java)
        openIntent.setClassName(context, MainActivity::class.java.name)
        openIntent.setPackage(context.packageName)
        openIntent.flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        openIntent.putExtra(MainActivity.EXTRA_NAVIGATE_TO, route)
        return PendingIntent.getActivity(
            context,
            requestCode,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    /**
     * POST_NOTIFICATIONS is runtime-granted from API 33. Without it the unread state
     * still shows in the AI Tasks list — only the notification is missing — so callers
     * ignore the result.
     */
    fun hasPermission(context: Context): Boolean =
        android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED

    private fun ensureChannel(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        manager.createNotificationChannel(
            NotificationChannel(
                CHANNEL_ID,
                AppLanguage.localized(context).getString(R.string.ai_tasks_notification_channel),
                // Worth a sound — the meal did not get logged — but not worth taking
                // over the screen, which IMPORTANCE_HIGH would do.
                NotificationManager.IMPORTANCE_DEFAULT,
            ).apply {
                description = AppLanguage.localized(context).getString(R.string.ai_tasks_notification_channel_desc)
                setShowBadge(true)
            },
        )
    }
}
