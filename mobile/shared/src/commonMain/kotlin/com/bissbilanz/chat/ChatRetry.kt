package com.bissbilanz.chat

import com.bissbilanz.api.generated.model.ChatMessage

object ChatRetry {
    const val MAX_USER_MESSAGES = 40

    val PROMPTS = setOf("Please try again.", "Bitte versuch es noch einmal.")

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
    ): String? {
        val last = messages.lastOrNull() ?: return null
        if (messages.count { it.role == ChatRole.USER } >= MAX_USER_MESSAGES) return null
        val end =
            if (last.role == ChatRole.USER) {
                last.runId?.let { unansweredRuns[it] } ?: return null
            } else {
                ChatRunEnd(last.status, last.reason)
            }
        return last.id.takeIf { retryable(end.status, end.reason) }
    }

    fun target(
        thread: ChatThread,
        pending: Boolean,
        blocked: Boolean,
    ): String? =
        if (thread.activeRun != null || thread.queued.isNotEmpty() || pending || blocked) {
            null
        } else {
            failedTurn(thread.messages, thread.unansweredRuns)
        }

    fun isPrompt(text: String): Boolean = text.trim() in PROMPTS

    fun newChatText(
        messages: List<ChatMessage>,
        runId: String?,
    ): String {
        val index = messages.indexOfLast { it.role == ChatRole.USER && it.runId == runId }
        if (index < 0) return ""
        return newChatText(textOf(messages[index]), messages.subList(0, index))
    }

    fun newChatText(
        text: String,
        before: List<ChatMessage>,
    ): String {
        if (!isPrompt(text)) return text
        return before
            .asReversed()
            .asSequence()
            .filter { it.role == ChatRole.USER }
            .map { textOf(it) }
            .firstOrNull { !isPrompt(it) }
            .orEmpty()
    }

    private fun textOf(message: ChatMessage): String =
        message.parts
            .filter { it.type == ChatPartType.TEXT }
            .mapNotNull { it.text }
            .joinToString("\n\n")

    private const val IMAGES_UNSUPPORTED = "images_unsupported"
}
