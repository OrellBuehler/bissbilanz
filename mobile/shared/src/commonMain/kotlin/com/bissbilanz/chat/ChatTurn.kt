package com.bissbilanz.chat

import com.bissbilanz.api.generated.model.ChatMessage
import com.bissbilanz.api.generated.model.ChatMessagePart

enum class ChatStepState { RUNNING, DONE, FAILED }

/** One tool call of an answer; [summary] is the error message of a failed one. */
data class ChatStep(
    val label: String?,
    val state: ChatStepState,
    val summary: String? = null,
)

/** Consecutive steps that read the same, shown as one line with how often they ran. */
data class ChatStepLine(
    val step: ChatStep,
    val count: Int,
)

/** What an answer shows, top to bottom; a [key] stays the same while the answer streams in and after a reload. */
sealed interface ChatTurnItem {
    val key: String

    data class Text(
        val text: String,
        override val key: String,
    ) : ChatTurnItem

    /** The tool calls between two pieces of text (or before the first), shown as one row. */
    data class Steps(
        val steps: List<ChatStep>,
        override val key: String,
    ) : ChatTurnItem {
        val state: ChatStepState =
            when {
                steps.any { it.state == ChatStepState.RUNNING } -> ChatStepState.RUNNING
                steps.any { it.state == ChatStepState.FAILED } -> ChatStepState.FAILED
                else -> ChatStepState.DONE
            }

        val failed: Int = steps.count { it.state == ChatStepState.FAILED }

        /** The step the collapsed row names: the one running, else the last that failed, else the last. */
        val headline: ChatStep =
            steps.lastOrNull { it.state == ChatStepState.RUNNING }
                ?: steps.lastOrNull { it.state == ChatStepState.FAILED }
                ?: steps.last()

        /** The error of the last step that failed, shown under the collapsed row. */
        val failure: String? = steps.lastOrNull { it.state == ChatStepState.FAILED }?.summary

        val lines: List<ChatStepLine> =
            steps.fold(mutableListOf<ChatStepLine>()) { lines, step ->
                val last = lines.lastOrNull()
                if (last?.step == step) lines[lines.lastIndex] = last.copy(count = last.count + 1) else lines += ChatStepLine(step, 1)
                lines
            }
    }

    data class Action(
        val part: ChatMessagePart,
        override val key: String,
    ) : ChatTurnItem

    data class Image(
        val url: String,
        override val key: String,
    ) : ChatTurnItem

    /** How the answer ended when that needs a word ("Stopped."), always after everything else. */
    data class Notice(
        val outcome: ChatRunOutcome,
    ) : ChatTurnItem {
        override val key: String = "notice"
    }
}

/**
 * An assistant message as the chat lays it out: every run of consecutive tool parts becomes one
 * [ChatTurnItem.Steps], text, confirmation and image parts stay where they are, and parts that
 * show nothing (blank text, gaps, unknown types) neither show nor split a group. It reads only
 * the parts, so a streamed answer and the same answer reloaded group the same way.
 */
object ChatTurn {
    fun items(message: ChatMessage): List<ChatTurnItem> {
        val inProgress = message.status == ChatStatus.IN_PROGRESS
        val items = mutableListOf<ChatTurnItem>()
        var group: Pair<String, MutableList<ChatStep>>? = null

        fun closeGroup() {
            group?.let { (key, steps) -> items += ChatTurnItem.Steps(steps, key) }
            group = null
        }

        message.parts.forEachIndexed { index, part ->
            when (part.type) {
                ChatPartType.TOOL -> {
                    val open = group ?: ("steps-$index" to mutableListOf<ChatStep>()).also { group = it }
                    open.second += step(part, inProgress)
                }
                ChatPartType.TEXT ->
                    part.text?.takeIf { it.isNotBlank() }?.let {
                        closeGroup()
                        items += ChatTurnItem.Text(it, "text-$index")
                    }
                ChatPartType.ACTION -> {
                    closeGroup()
                    items += ChatTurnItem.Action(part, "action-$index")
                }
                ChatPartType.IMAGE ->
                    part.url?.let {
                        closeGroup()
                        items += ChatTurnItem.Image(it, "image-$index")
                    }
            }
        }
        closeGroup()
        ChatProblems.runOutcome(message.status, message.reason)?.let { items += ChatTurnItem.Notice(it) }
        return items
    }

    /** A call the run stopped during can still read "running" in a finished message: it did not finish. */
    private fun step(
        part: ChatMessagePart,
        inProgress: Boolean,
    ): ChatStep {
        val state =
            when (part.status) {
                ChatStatus.TOOL_RUNNING -> if (inProgress) ChatStepState.RUNNING else ChatStepState.FAILED
                ChatStatus.TOOL_ERROR -> ChatStepState.FAILED
                else -> ChatStepState.DONE
            }
        val summary = part.summary?.takeIf { state == ChatStepState.FAILED && it.isNotBlank() }
        return ChatStep(part.label, state, summary)
    }
}
