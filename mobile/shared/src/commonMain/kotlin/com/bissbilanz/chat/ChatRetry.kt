package com.bissbilanz.chat

import com.bissbilanz.api.generated.model.ChatMessage

data class ChatRetryTarget(
    val messageId: String,
    val question: String,
)

object ChatRetry {
    fun retryable(
        status: String,
        reason: String?,
    ): Boolean =
        when (status) {
            ChatStatus.FAILED -> reason != IMAGES_UNSUPPORTED && ChatProblems.runOutcome(status, reason) == ChatRunOutcome.ERROR
            ChatStatus.INTERRUPTED -> true
            else -> false
        }

    fun failedTurn(
        messages: List<ChatMessage>,
        unansweredRuns: Map<String, ChatRunEnd>,
    ): ChatRetryTarget? {
        val last = messages.lastOrNull() ?: return null
        val runId = last.runId ?: return null
        val question =
            if (last.role == ChatRole.USER) {
                val end = unansweredRuns[runId] ?: return null
                last.takeIf { retryable(end.status, end.reason) }
            } else {
                messages.lastOrNull { it.role == ChatRole.USER && it.runId == runId }?.takeIf { retryable(last.status, last.reason) }
            } ?: return null
        val text = questionOf(question).takeIf { it.isNotBlank() } ?: return null
        return ChatRetryTarget(last.id, text)
    }

    fun target(
        thread: ChatThread,
        pending: Boolean,
        blocked: Boolean,
    ): ChatRetryTarget? = if (thread.activeRun != null || pending || blocked) null else failedTurn(thread.messages, thread.unansweredRuns)

    fun isRetry(
        text: String,
        hasPhotos: Boolean,
        before: List<ChatMessage>,
        unansweredRuns: Map<String, ChatRunEnd>,
    ): Boolean = !hasPhotos && failedTurn(before, unansweredRuns)?.question?.trim() == text.trim()

    fun isRetry(
        message: ChatMessage,
        before: List<ChatMessage>,
        unansweredRuns: Map<String, ChatRunEnd>,
    ): Boolean =
        message.role == ChatRole.USER &&
            isRetry(questionOf(message), message.parts.any { it.type == ChatPartType.IMAGE }, before, unansweredRuns)

    private fun questionOf(message: ChatMessage): String =
        message.parts
            .filter { it.type == ChatPartType.TEXT }
            .mapNotNull { it.text }
            .joinToString("\n\n")

    private const val IMAGES_UNSUPPORTED = "images_unsupported"
}
