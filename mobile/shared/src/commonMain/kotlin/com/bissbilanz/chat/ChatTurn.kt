package com.bissbilanz.chat

import com.bissbilanz.api.generated.model.ChatMessage
import com.bissbilanz.api.generated.model.ChatMessagePart

enum class ChatStepState { RUNNING, DONE, FAILED }

/** One tool call of an answer; [summary] is the error message of a failed one, [tool] the tool's name. */
data class ChatStep(
    val label: String?,
    val state: ChatStepState,
    val summary: String? = null,
    val tool: String? = null,
)

/**
 * Consecutive steps that read the same (label, failed or not, error message), shown as one line
 * with how often they ran; a running one joins the finished ones before it and the line runs.
 */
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

    /**
     * The tool calls between two pieces of text (or before the first), shown as one row. [working]
     * marks the steps at the end of an answer the run is still working on: between two calls no
     * step runs, but the row goes on running instead of flashing done.
     */
    data class Steps(
        val steps: List<ChatStep>,
        override val key: String,
        val working: Boolean = false,
    ) : ChatTurnItem {
        /** Failed steps that no later successful call of the same tool made good. */
        private val unrecovered: List<ChatStep> =
            steps.filterIndexed { index, step ->
                step.state == ChatStepState.FAILED &&
                    steps.drop(index + 1).none { it.state == ChatStepState.DONE && it.tool == step.tool }
            }

        val state: ChatStepState =
            when {
                working || steps.any { it.state == ChatStepState.RUNNING } -> ChatStepState.RUNNING
                unrecovered.isNotEmpty() -> ChatStepState.FAILED
                else -> ChatStepState.DONE
            }

        val failed: Int = unrecovered.size

        /**
         * The step the collapsed row names: the one running, else (while [working]) the last, else
         * the last that failed for good, else the last.
         */
        val headline: ChatStep =
            steps.lastOrNull { it.state == ChatStepState.RUNNING }
                ?: steps.last().takeIf { working }
                ?: unrecovered.lastOrNull()
                ?: steps.last()

        /** The error of the last step that failed for good and said why, shown under the collapsed row. */
        val failure: String? = unrecovered.lastOrNull { it.summary != null }?.summary

        val lines: List<ChatStepLine> =
            steps.fold(mutableListOf<ChatStepLine>()) { lines, step ->
                val last = lines.lastOrNull()
                if (last != null && last.step.reads(step)) {
                    val state = if (step.state == ChatStepState.RUNNING) step.state else last.step.state
                    lines[lines.lastIndex] = ChatStepLine(last.step.copy(state = state), last.count + 1)
                } else {
                    lines += ChatStepLine(step, 1)
                }
                lines
            }

        private fun ChatStep.reads(other: ChatStep) =
            label == other.label && (state == ChatStepState.FAILED) == (other.state == ChatStepState.FAILED) && summary == other.summary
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
 * the parts, so a streamed answer and the same answer reloaded group the same way; a group's key
 * is the first part after the item before it, so a part the stream missed (a gap where the
 * stored answer has a tool) keeps the key. [working] is whether the answer's run is working
 * right now (not waiting for a confirmation): the steps at the end of an answer still in
 * progress then run between two calls too (tests/fixtures/shared/chat-steps.json).
 */
object ChatTurn {
    fun items(
        message: ChatMessage,
        working: Boolean = false,
    ): List<ChatTurnItem> {
        val inProgress = message.status == ChatStatus.IN_PROGRESS
        val items = mutableListOf<ChatTurnItem>()
        var group: MutableList<ChatStep>? = null
        var start = 0

        fun add(
            item: ChatTurnItem,
            index: Int,
        ) {
            group?.let { items += ChatTurnItem.Steps(it, "steps-$start") }
            group = null
            items += item
            start = index + 1
        }

        message.parts.forEachIndexed { index, part ->
            when (part.type) {
                ChatPartType.TOOL -> (group ?: mutableListOf<ChatStep>().also { group = it }).add(step(part, inProgress))
                ChatPartType.TEXT -> part.text?.takeIf { it.isNotBlank() }?.let { add(ChatTurnItem.Text(it, "text-$index"), index) }
                ChatPartType.ACTION -> add(ChatTurnItem.Action(part, "action-$index"), index)
                ChatPartType.IMAGE -> part.url?.let { add(ChatTurnItem.Image(it, "image-$index"), index) }
            }
        }
        group?.let { items += ChatTurnItem.Steps(it, "steps-$start", working = inProgress && working) }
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
        return ChatStep(part.label ?: part.name, state, summary, part.name ?: part.label)
    }
}
