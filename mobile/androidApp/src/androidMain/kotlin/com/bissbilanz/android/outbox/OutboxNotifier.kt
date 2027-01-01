package com.bissbilanz.android.outbox

import android.content.Context
import androidx.annotation.StringRes
import com.bissbilanz.android.R
import com.bissbilanz.android.aitasks.AiTaskNotifier
import com.bissbilanz.android.aitasks.AiTaskReplyAlerts
import com.bissbilanz.android.ui.AppLanguage

/** [OutboxAlerts] as notifications that open the place where the item can be changed or sent again. */
class OutboxNotifier(
    private val context: Context,
    private val replyAlerts: AiTaskReplyAlerts,
) : OutboxAlerts {
    override fun mealRefused(description: String?) {
        if (replyAlerts.isListVisible) return
        show(4401, R.string.ai_tasks_upload_failed_title, description, R.string.ai_task_refused_hint, AI_TASKS)
    }

    override fun replyRefused(text: String) {
        if (replyAlerts.isListVisible) return
        show(4403, R.string.ai_tasks_reply_refused, text, R.string.ai_tasks_reply_error, AI_TASKS)
    }

    override fun chatMessageRefused(text: String) = show(4404, R.string.chat_message_refused, text, R.string.chat_problem_unknown, "chat")

    override fun taskChangeRefused() = show(4405, R.string.ai_task_change_refused, null, R.string.ai_task_change_conflict, AI_TASKS)

    private fun show(
        id: Int,
        @StringRes title: Int,
        text: String?,
        @StringRes fallback: Int,
        route: String,
    ) {
        val strings = AppLanguage.localized(context)
        AiTaskNotifier.showNotSent(
            context,
            id,
            strings.getString(title),
            text?.takeIf { it.isNotBlank() } ?: strings.getString(fallback),
            route,
        )
    }

    private companion object {
        const val AI_TASKS = "ai-tasks"
    }
}
