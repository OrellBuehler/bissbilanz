package com.bissbilanz.chat

import com.bissbilanz.api.generated.model.ChatEvent
import com.bissbilanz.api.generated.model.ChatMessagePart
import com.bissbilanz.chat.ChatFixtures.CONVERSATION
import com.bissbilanz.chat.ChatFixtures.action
import com.bissbilanz.chat.ChatFixtures.assistantMessage
import com.bissbilanz.chat.ChatFixtures.event
import com.bissbilanz.chat.ChatFixtures.run
import com.bissbilanz.chat.ChatFixtures.userMessage
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs

class ChatTurnTest {
    private val foods = "Searching your foods"
    private val usda = "Searching the USDA nutrient database"

    private fun tool(
        label: String?,
        status: String = ChatStatus.TOOL_OK,
        summary: String? = null,
    ) = ChatMessagePart(type = ChatPartType.TOOL, name = "search_foods", label = label, status = status, summary = summary)

    private fun text(value: String) = ChatMessagePart(type = ChatPartType.TEXT, text = value)

    private fun items(
        vararg parts: ChatMessagePart,
        status: String = ChatStatus.COMPLETED,
        reason: String? = null,
    ) = ChatTurn.items(assistantMessage(parts.toList(), status, reason))

    private fun done(label: String) = ChatStep(label, ChatStepState.DONE)

    @Test
    fun aSingleStepIsAGroupOfOne() {
        val items = items(tool(foods), text("You logged oats."))

        val steps = assertIs<ChatTurnItem.Steps>(items[0])
        assertEquals(listOf(done(foods)), steps.steps)
        assertEquals(done(foods), steps.headline)
        assertEquals(listOf(ChatStepLine(done(foods), 1)), steps.lines)
        assertEquals(ChatStepState.DONE, steps.state)
        assertEquals(ChatTurnItem.Text("You logged oats.", "text-1"), items[1])
    }

    @Test
    fun identicalStepsInARowBecomeOneLine() {
        val parts = List(3) { tool(foods) } + List(8) { tool(usda) }

        val steps = assertIs<ChatTurnItem.Steps>(items(*parts.toTypedArray()).single())

        assertEquals(11, steps.steps.size)
        assertEquals(listOf(ChatStepLine(done(foods), 3), ChatStepLine(done(usda), 8)), steps.lines)
        assertEquals(done(usda), steps.headline)
        assertEquals("steps-0", steps.key)
    }

    @Test
    fun onlyNeighboursMerge() {
        val steps = assertIs<ChatTurnItem.Steps>(items(tool(foods), tool(usda), tool(usda), tool(foods), tool(null)).single())

        assertEquals(
            listOf(
                ChatStepLine(done(foods), 1),
                ChatStepLine(done(usda), 2),
                ChatStepLine(done(foods), 1),
                ChatStepLine(ChatStep(null, ChatStepState.DONE), 1),
            ),
            steps.lines,
        )
    }

    @Test
    fun textAndConfirmationsSplitGroupsButNothingInvisibleDoes() {
        val items =
            items(
                tool(foods),
                ChatMessagePart(type = ChatPartType.GAP),
                text("  \n"),
                tool(usda),
                text("Found it."),
                tool(foods),
                ChatMessagePart(type = "chart"),
                ChatMessagePart(type = ChatPartType.ACTION, actionId = "a1", label = "Deleting an entry"),
                tool(usda),
                text("Done."),
            )

        assertEquals(
            listOf("steps-0", "text-4", "steps-5", "action-7", "steps-8", "text-9"),
            items.map { it.key },
        )
        assertEquals(listOf(done(foods), done(usda)), assertIs<ChatTurnItem.Steps>(items[0]).steps)
        assertEquals(listOf(done(foods)), assertIs<ChatTurnItem.Steps>(items[2]).steps)
    }

    @Test
    fun aRunningGroupNamesTheStepInProgress() {
        val running = items(tool(foods), tool(usda, ChatStatus.TOOL_RUNNING), status = ChatStatus.IN_PROGRESS)

        val steps = assertIs<ChatTurnItem.Steps>(running.single())
        assertEquals(ChatStepState.RUNNING, steps.state)
        assertEquals(ChatStep(usda, ChatStepState.RUNNING), steps.headline)
        assertEquals(2, steps.steps.size)
    }

    @Test
    fun aCallStillRunningInAFinishedAnswerFailed() {
        val stopped =
            items(
                tool(foods),
                tool(usda, ChatStatus.TOOL_RUNNING),
                status = ChatStatus.CANCELLED,
                reason = "user_cancelled",
            )

        val steps = assertIs<ChatTurnItem.Steps>(stopped[0])
        assertEquals(ChatStepState.FAILED, steps.state)
        assertEquals(ChatStep(usda, ChatStepState.FAILED), steps.headline)
        assertEquals(ChatTurnItem.Notice(ChatRunOutcome.STOPPED), stopped[1])
    }

    @Test
    fun aFailedStepStaysVisibleInItsGroup() {
        val failed = tool(foods, ChatStatus.TOOL_ERROR, summary = "Food not found.")

        val steps = assertIs<ChatTurnItem.Steps>(items(tool(foods), failed, tool(foods), tool(usda)).single())

        val failure = ChatStep(foods, ChatStepState.FAILED, "Food not found.")
        assertEquals(ChatStepState.FAILED, steps.state)
        assertEquals(1, steps.failed)
        assertEquals(failure, steps.headline)
        assertEquals("Food not found.", steps.failure)
        assertEquals(
            listOf(ChatStepLine(done(foods), 1), ChatStepLine(failure, 1), ChatStepLine(done(foods), 1), ChatStepLine(done(usda), 1)),
            steps.lines,
        )
    }

    @Test
    fun aSummaryOnlyCountsForAFailedStep() {
        val steps = assertIs<ChatTurnItem.Steps>(items(tool(foods, summary = "ignored"), tool(foods, ChatStatus.TOOL_ERROR, "  ")).single())

        assertEquals(listOf(done(foods), ChatStep(foods, ChatStepState.FAILED)), steps.steps)
        assertEquals(null, steps.failure)
    }

    @Test
    fun aPlainAnswerHasNoNoticeAndAnEndingThatNeedsAWordComesLast() {
        assertEquals(listOf<ChatTurnItem>(ChatTurnItem.Text("Hi", "text-0")), items(text("Hi")))
        assertEquals(
            listOf(ChatTurnItem.Text("Hi", "text-0"), ChatTurnItem.Notice(ChatRunOutcome.ERROR)),
            items(text("Hi"), status = ChatStatus.FAILED),
        )
        assertEquals(listOf("image-0"), items(ChatMessagePart(type = ChatPartType.IMAGE, url = "/uploads/a.webp")).map { it.key })
        assertEquals(emptyList(), items(ChatMessagePart(type = ChatPartType.IMAGE)))
    }

    @Test
    fun aStreamedAnswerGroupsLikeTheSameAnswerReloaded() {
        val search = { seq: Int, index: Int, label: String ->
            listOf(
                event(seq, ChatEventType.TOOL_STARTED, partIndex = index, name = "search_foods", label = label, toolUseId = "t$index"),
                event(seq + 1, ChatEventType.TOOL_FINISHED, partIndex = index, status = ChatStatus.TOOL_OK, toolUseId = "t$index"),
            )
        }
        val events: List<ChatEvent> =
            listOf(event(1, ChatEventType.MESSAGE_CREATED, message = userMessage()), event(2, ChatEventType.RUN_STARTED, run = run())) +
                search(3, 0, foods) +
                search(5, 1, usda) +
                search(7, 2, usda) +
                event(9, ChatEventType.TEXT_DELTA, partIndex = 3, text = "Oats have ") +
                event(10, ChatEventType.TEXT_DELTA, partIndex = 3, text = "**389 kcal**.") +
                event(11, ChatEventType.TOOL_STARTED, partIndex = 4, name = "log_food", label = "Logging food", toolUseId = "t4") +
                event(12, ChatEventType.TOOL_FINISHED, partIndex = 4, status = ChatStatus.TOOL_ERROR, toolUseId = "t4") +
                event(13, ChatEventType.RUN_FINISHED, status = ChatStatus.COMPLETED, run = run(ChatStatus.COMPLETED))
        val stored = { id: String, label: String, status: String ->
            ChatMessagePart(
                type = ChatPartType.TOOL,
                toolUseId = id,
                name = "search_foods",
                label = label,
                status = status,
                changed = emptyList(),
            )
        }
        val reloaded =
            assistantMessage(
                listOf(
                    stored("t0", foods, "ok"),
                    stored("t1", usda, "ok"),
                    stored("t2", usda, "ok"),
                    text("Oats have **389 kcal**."),
                    stored("t4", "Logging food", "error"),
                ),
            )

        val live = ChatTurn.items(events.fold(ChatThread(CONVERSATION), ChatFolder::apply).messages.last())

        assertEquals(ChatTurn.items(reloaded), live)
        assertEquals(listOf("steps-0", "text-3", "steps-4"), live.map { it.key })
        val streaming =
            ChatTurn.items(
                events
                    .take(5)
                    .fold(ChatThread(CONVERSATION), ChatFolder::apply)
                    .messages
                    .last(),
            )
        val partial = assertIs<ChatTurnItem.Steps>(streaming.single())
        assertEquals("steps-0", partial.key)
        assertEquals(ChatStepState.RUNNING, partial.state)
        assertEquals(listOf(done(foods), ChatStep(usda, ChatStepState.RUNNING)), partial.steps)
    }

    @Test
    fun aConfirmationCardKeepsItsPart() {
        val card =
            ChatMessagePart(type = ChatPartType.ACTION, actionId = action().id, label = action().label, status = ChatStatus.ACTION_PENDING)

        assertEquals(ChatTurnItem.Action(card, "action-0"), items(card, status = ChatStatus.IN_PROGRESS).single())
    }
}
