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
    private val log = "Logging food"

    private fun nameOf(label: String?) =
        when (label) {
            usda -> "search_nutrient_database"
            log -> "log_food"
            else -> "search_foods"
        }

    private fun tool(
        label: String?,
        status: String = ChatStatus.TOOL_OK,
        summary: String? = null,
    ) = ChatMessagePart(type = ChatPartType.TOOL, name = nameOf(label), label = label, status = status, summary = summary)

    private fun text(value: String) = ChatMessagePart(type = ChatPartType.TEXT, text = value)

    private fun items(
        vararg parts: ChatMessagePart,
        status: String = ChatStatus.COMPLETED,
        reason: String? = null,
        working: Boolean = false,
    ) = ChatTurn.items(assistantMessage(parts.toList(), status, reason), working)

    private fun step(
        label: String,
        state: ChatStepState,
        summary: String? = null,
    ) = ChatStep(label, state, summary, nameOf(label))

    private fun done(label: String) = step(label, ChatStepState.DONE)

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
        val steps = assertIs<ChatTurnItem.Steps>(items(tool(foods), tool(usda), tool(usda), tool(foods)).single())

        assertEquals(
            listOf(ChatStepLine(done(foods), 1), ChatStepLine(done(usda), 2), ChatStepLine(done(foods), 1)),
            steps.lines,
        )
    }

    @Test
    fun aStepWithoutALabelShowsItsToolNameAndAnUnknownStatusCountsAsDone() {
        val steps =
            assertIs<ChatTurnItem.Steps>(
                items(ChatMessagePart(type = ChatPartType.TOOL, name = "new_tool", status = "skipped")).single(),
            )

        assertEquals(ChatStep("new_tool", ChatStepState.DONE, tool = "new_tool"), steps.headline)
        assertEquals(ChatStepState.DONE, steps.state)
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
    fun aRunningGroupNamesTheStepInProgressAndARunningStepJoinsItsLine() {
        val running = items(tool(foods), tool(usda), tool(usda, ChatStatus.TOOL_RUNNING), status = ChatStatus.IN_PROGRESS)

        val steps = assertIs<ChatTurnItem.Steps>(running.single())
        assertEquals(ChatStepState.RUNNING, steps.state)
        assertEquals(step(usda, ChatStepState.RUNNING), steps.headline)
        assertEquals(3, steps.steps.size)
        assertEquals(listOf(ChatStepLine(done(foods), 1), ChatStepLine(step(usda, ChatStepState.RUNNING), 2)), steps.lines)
    }

    @Test
    fun stepsAtTheEndOfAWorkingAnswerRunBetweenTwoCalls() {
        val between = assertIs<ChatTurnItem.Steps>(items(tool(foods), tool(usda), status = ChatStatus.IN_PROGRESS, working = true).single())

        assertEquals(ChatStepState.RUNNING, between.state)
        assertEquals(done(usda), between.headline)
        assertEquals(listOf(ChatStepLine(done(foods), 1), ChatStepLine(done(usda), 1)), between.lines)

        val failedLast =
            items(tool(foods), tool(log, ChatStatus.TOOL_ERROR, "Too much."), status = ChatStatus.IN_PROGRESS, working = true)
        val retrying = assertIs<ChatTurnItem.Steps>(failedLast.single())
        assertEquals(ChatStepState.RUNNING, retrying.state)
        assertEquals("Too much.", retrying.failure)
        assertEquals(1, retrying.failed)

        val waiting = items(tool(foods), tool(usda), status = ChatStatus.IN_PROGRESS)
        assertEquals(ChatStepState.DONE, assertIs<ChatTurnItem.Steps>(waiting.single()).state)
        val answered = items(tool(foods), text("Found it."), status = ChatStatus.IN_PROGRESS, working = true)
        assertEquals(ChatStepState.DONE, assertIs<ChatTurnItem.Steps>(answered[0]).state)
        val finished = items(tool(foods), working = true)
        assertEquals(ChatStepState.DONE, assertIs<ChatTurnItem.Steps>(finished.single()).state)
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
        assertEquals(step(usda, ChatStepState.FAILED), steps.headline)
        assertEquals(ChatTurnItem.Notice(ChatRunOutcome.STOPPED), stopped[1])
    }

    @Test
    fun aFailedStepStaysVisibleInItsGroup() {
        val failed = tool(usda, ChatStatus.TOOL_ERROR, summary = "No match for skyr.")

        val steps = assertIs<ChatTurnItem.Steps>(items(tool(usda), failed, tool(foods)).single())

        val failure = step(usda, ChatStepState.FAILED, "No match for skyr.")
        assertEquals(ChatStepState.FAILED, steps.state)
        assertEquals(1, steps.failed)
        assertEquals(failure, steps.headline)
        assertEquals("No match for skyr.", steps.failure)
        assertEquals(listOf(ChatStepLine(done(usda), 1), ChatStepLine(failure, 1), ChatStepLine(done(foods), 1)), steps.lines)
    }

    @Test
    fun aFailureALaterCallOfTheSameToolMadeGoodNoLongerMarksTheGroup() {
        val failed = tool(log, ChatStatus.TOOL_ERROR, summary = "The amount must be more than 0.")

        val recovered = assertIs<ChatTurnItem.Steps>(items(failed, tool(foods), tool(log)).single())

        assertEquals(ChatStepState.DONE, recovered.state)
        assertEquals(0, recovered.failed)
        assertEquals(null, recovered.failure)
        assertEquals(done(log), recovered.headline)
        assertEquals(step(log, ChatStepState.FAILED, "The amount must be more than 0."), recovered.lines.first().step)

        val stillFailed = assertIs<ChatTurnItem.Steps>(items(tool(log), failed, tool(foods)).single())
        assertEquals(ChatStepState.FAILED, stillFailed.state)
        assertEquals(1, stillFailed.failed)
    }

    @Test
    fun aSummaryOnlyCountsForAFailedStepAndTheLastOneThatSaysWhyIsShown() {
        val steps =
            assertIs<ChatTurnItem.Steps>(
                items(
                    tool(foods, summary = "ignored"),
                    tool(log, ChatStatus.TOOL_ERROR, "Too much."),
                    tool(usda, ChatStatus.TOOL_ERROR, "  "),
                ).single(),
            )

        assertEquals(listOf(done(foods), step(log, ChatStepState.FAILED, "Too much."), step(usda, ChatStepState.FAILED)), steps.steps)
        assertEquals(2, steps.failed)
        assertEquals(step(usda, ChatStepState.FAILED), steps.headline)
        assertEquals("Too much.", steps.failure)
    }

    @Test
    fun aPartTheStreamMissedKeepsTheGroupsKey() {
        val live =
            items(
                text("Let me check."),
                ChatMessagePart(type = ChatPartType.GAP),
                tool(usda, ChatStatus.TOOL_RUNNING),
                status = ChatStatus.IN_PROGRESS,
                working = true,
            )
        val stored = items(text("Let me check."), tool(foods), tool(usda))

        assertEquals(listOf("text-0", "steps-1"), live.map { it.key })
        assertEquals(listOf("text-0", "steps-1"), stored.map { it.key })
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
                event(11, ChatEventType.TOOL_STARTED, partIndex = 4, name = "log_food", label = log, toolUseId = "t4") +
                event(12, ChatEventType.TOOL_FINISHED, partIndex = 4, status = ChatStatus.TOOL_ERROR, toolUseId = "t4") +
                event(13, ChatEventType.RUN_FINISHED, status = ChatStatus.COMPLETED, run = run(ChatStatus.COMPLETED))
        val stored = { id: String, name: String, label: String, status: String ->
            ChatMessagePart(
                type = ChatPartType.TOOL,
                toolUseId = id,
                name = name,
                label = label,
                status = status,
                changed = emptyList(),
            )
        }
        val reloaded =
            assistantMessage(
                listOf(
                    stored("t0", "search_foods", foods, "ok"),
                    stored("t1", "search_foods", usda, "ok"),
                    stored("t2", "search_foods", usda, "ok"),
                    text("Oats have **389 kcal**."),
                    stored("t4", "log_food", log, "error"),
                ),
            )

        val live = ChatTurn.items(events.fold(ChatThread(CONVERSATION), ChatFolder::apply).messages.last())

        assertEquals(ChatTurn.items(reloaded), live)
        assertEquals(listOf("steps-0", "text-3", "steps-4"), live.map { it.key })
        val streamed = { count: Int ->
            val message =
                events
                    .take(count)
                    .fold(ChatThread(CONVERSATION), ChatFolder::apply)
                    .messages
                    .last()
            assertIs<ChatTurnItem.Steps>(ChatTurn.items(message, working = true).single())
        }
        val calling = streamed(5)
        assertEquals("steps-0", calling.key)
        assertEquals(ChatStepState.RUNNING, calling.state)
        assertEquals(ChatStep(usda, ChatStepState.RUNNING, tool = "search_foods"), calling.headline)
        val betweenCalls = streamed(6)
        assertEquals("steps-0", betweenCalls.key)
        assertEquals(ChatStepState.RUNNING, betweenCalls.state)
        assertEquals(ChatStep(usda, ChatStepState.DONE, tool = "search_foods"), betweenCalls.headline)
    }

    @Test
    fun aConfirmationCardKeepsItsPart() {
        val card =
            ChatMessagePart(type = ChatPartType.ACTION, actionId = action().id, label = action().label, status = ChatStatus.ACTION_PENDING)

        assertEquals(ChatTurnItem.Action(card, "action-0"), items(card, status = ChatStatus.IN_PROGRESS).single())
    }
}
