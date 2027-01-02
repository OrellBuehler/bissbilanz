package com.bissbilanz.android.ui.components

import android.app.Application
import android.content.ClipboardManager
import android.content.Context
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import androidx.compose.ui.unit.width
import androidx.test.core.app.ApplicationProvider
import com.bissbilanz.android.R
import com.bissbilanz.android.chat.OutgoingChatMessage
import com.bissbilanz.android.outbox.OutboxPhase
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.message
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.queued
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.run
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.text
import com.bissbilanz.api.generated.model.ChatMessage
import com.bissbilanz.api.generated.model.ChatMessageContext
import com.bissbilanz.api.generated.model.ChatMessagePart
import com.bissbilanz.api.generated.model.ChatQueuedMessage
import com.bissbilanz.api.generated.model.ChatRun
import com.bissbilanz.chat.ChatRetry
import com.bissbilanz.chat.ChatSendProblem
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * The answer's tool steps fold into one row that unfolds on a tap, and messages copy their
 * text: an answer through its button, any message through its long-press menu.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = ChatMessageListTest.TestApp::class)
class ChatMessageListTest {
    class TestApp : Application()

    @get:Rule
    val compose = createComposeRule()

    private val foods = "Searching your foods"
    private val usda = "Searching the USDA nutrient database"
    private var copiedFromMenu = 0
    private var retried = 0

    private fun tool(
        label: String,
        status: String = "ok",
        summary: String? = null,
    ) = ChatMessagePart(type = "tool", name = label.lowercase().replace(' ', '_'), label = label, status = status, summary = summary)

    private fun answer(
        vararg parts: ChatMessagePart,
        status: String = "completed",
    ) = message("a1", "c1", "assistant", parts.toList(), status)

    private val lookups = List(3) { tool(foods) } + List(8) { tool(usda) }

    private var shown by mutableStateOf(emptyList<ChatMessage>())
    private var shownRun by mutableStateOf<ChatRun?>(null)
    private var shownRetry by mutableStateOf<String?>(null)
    private var shownQueued by mutableStateOf(emptyList<ChatQueuedMessage>())
    private var shownOutbox by mutableStateOf(emptyList<OutgoingChatMessage>())
    private var resending by mutableStateOf(emptySet<String>())
    private val queueActions = mutableListOf<String>()

    private fun show(
        vararg messages: ChatMessage,
        activeRun: ChatRun? = null,
        restoration: StateRestorationTester? = null,
        retry: String? = null,
    ) {
        shown = messages.toList()
        shownRun = activeRun
        shownRetry = retry
        val content: @Composable () -> Unit = {
            BissbilanzTheme {
                ChatMessageList(
                    rows = chatRows(shown, shownOutbox, shownRun, queued = shownQueued),
                    listState = rememberLazyListState(),
                    activeRun = shownRun,
                    deciding = emptySet(),
                    onApprove = {},
                    onReject = {},
                    onRetry = {},
                    onDiscard = {},
                    onNewChatFromRun = {},
                    onNewChatWith = {},
                    onOpenPhoto = { _, _ -> },
                    onSuggestion = {},
                    onCopiedFromMenu = { copiedFromMenu++ },
                    retryMessageId = shownRetry,
                    onRetryTurn = { retried++ },
                    resending = resending,
                    onResendQueued = { queueActions += "resend $it" },
                    onRemoveQueued = { queueActions += "remove $it" },
                    onNewChatFromQueued = { queueActions += "new chat $it" },
                    onEditWaiting = { queueActions += "edit $it" },
                    onRemoveWaiting = { queueActions += "drop $it" },
                )
            }
        }
        if (restoration != null) restoration.setContent(content) else compose.setContent(content)
        compose.waitForIdle()
    }

    private fun clipboardText(): String? =
        ApplicationProvider
            .getApplicationContext<Context>()
            .getSystemService(ClipboardManager::class.java)
            .primaryClip
            ?.getItemAt(0)
            ?.text
            ?.toString()

    private fun stepRow(count: String) = compose.onNode(hasText(count) and hasClickAction())

    private fun hasState(state: String) = SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, state)

    @Test
    fun theStepsOfATurnAreOneRowThatUnfolds() {
        show(answer(*lookups.toTypedArray(), text("Oats have **389 kcal**.")))

        stepRow("11 steps").assert(hasText(usda)).assert(hasState("Collapsed, Done"))
        compose.onNodeWithText("×8").assertDoesNotExist()

        stepRow("11 steps").performClick()
        compose.waitForIdle()

        stepRow("11 steps").assert(hasState("Expanded, Done"))
        compose.onNodeWithText("×3").assertExists()
        compose.onNodeWithText("×8").assertExists()

        stepRow("11 steps").performClick()
        compose.waitForIdle()

        compose.onNodeWithText("×8").assertDoesNotExist()
    }

    @Test
    fun aStepRowKeepsItsHeightAsStepsArrive() {
        val running = run("running", "c1")
        show(answer(tool(foods, status = "running"), status = "in_progress"), activeRun = running)
        val single = compose.onNodeWithText(foods).getUnclippedBoundsInRoot().height

        shown = listOf(answer(tool(foods), tool(usda, status = "running"), status = "in_progress"))
        compose.waitForIdle()

        assertEquals(48.dp, single)
        assertEquals(single, stepRow("2 steps").assert(hasText(usda)).getUnclippedBoundsInRoot().height)
    }

    @Test
    fun aDoneStepAtTheEndKeepsRunningWhileTheRunWorks() {
        show(answer(status = "in_progress"), activeRun = run("running", "c1"))
        assertEquals(48.dp, compose.onNodeWithText("Thinking…").getUnclippedBoundsInRoot().height)

        shown = listOf(answer(tool(foods), status = "in_progress"))
        compose.waitForIdle()

        compose.onNodeWithText("Thinking…").assertDoesNotExist()
        val row = compose.onNode(hasText(foods) and hasState("In progress"))
        assertEquals(48.dp, row.getUnclippedBoundsInRoot().height)

        shown = listOf(answer(tool(foods), tool(usda), status = "in_progress"))
        compose.waitForIdle()

        compose.onNodeWithText("Thinking…").assertDoesNotExist()
        assertEquals(
            48.dp,
            stepRow("2 steps")
                .assert(hasText(usda))
                .assert(hasState("Collapsed, In progress"))
                .getUnclippedBoundsInRoot()
                .height,
        )

        shownRun = run("awaiting_confirmation", "c1")
        compose.waitForIdle()

        stepRow("2 steps").assert(hasState("Collapsed, Done"))
    }

    @Test
    fun anUnfoldedRunningGroupStaysUnfoldedAsItFinishes() {
        show(answer(tool(foods), tool(usda, status = "running"), status = "in_progress"), activeRun = run("running", "c1"))
        stepRow("2 steps").performClick()
        compose.waitForIdle()
        stepRow("2 steps").assert(hasState("Expanded, In progress"))

        shown = listOf(answer(tool(foods), tool(usda), tool(usda, status = "running"), status = "in_progress"))
        compose.waitForIdle()
        stepRow("3 steps").assert(hasState("Expanded, In progress"))
        compose.onNodeWithText("×2").assertExists()

        shown = listOf(answer(tool(foods), tool(usda), tool(usda), text("Done.")))
        shownRun = null
        compose.waitForIdle()

        stepRow("3 steps").assert(hasState("Expanded, Done"))
        compose.onNodeWithText("×2").assertExists()
    }

    @Test
    fun anUnfoldedGroupStaysUnfoldedWhenTheScreenIsRecreated() {
        val restoration = StateRestorationTester(compose)
        show(answer(*lookups.toTypedArray(), text("Done.")), restoration = restoration)
        stepRow("11 steps").performClick()
        compose.waitForIdle()

        restoration.emulateSavedInstanceStateRestore()
        compose.waitForIdle()

        compose.onNodeWithText("×8").assertExists()
    }

    @Test
    fun aSingleStepIsAPlainRow() {
        show(answer(tool(foods), text("Found it.")))

        compose.onNodeWithText(foods).assertExists()
        compose.onNode(hasText(foods) and hasClickAction()).assertDoesNotExist()
        compose.onNodeWithText("1 step").assertDoesNotExist()
    }

    @Test
    fun aRunningGroupNamesItsCurrentStepAndCountsSoFar() {
        show(
            message("u1", "c1", "user", listOf(text("What has more protein?"))),
            answer(tool(foods), tool(foods), tool(usda, status = "running"), status = "in_progress"),
            activeRun = run("running", "c1"),
        )

        stepRow("3 steps").assert(hasText(usda)).assert(hasState("Collapsed, In progress"))
        compose.onNodeWithText("Thinking…").assertDoesNotExist()
        compose.onNodeWithContentDescription("Copy message").assertDoesNotExist()
    }

    @Test
    fun aFailedStepShowsOnTheFoldedRow() {
        show(answer(tool(foods), tool("Logging food", status = "error", summary = "Food not found."), tool(foods), text("Sorry.")))

        stepRow("3 steps").assert(hasText("Logging food")).assert(hasState("Collapsed, 1 failed"))
        compose.onNodeWithText("Food not found.").assertExists()

        stepRow("3 steps").performClick()
        compose.waitForIdle()

        compose.onNode(hasText("Logging food") and hasState("Failed")).assertExists()
        compose.onNodeWithText("Food not found.").assertExists()
    }

    @Test
    fun theCopyButtonCopiesTheAnswerAsPlainText() {
        show(answer(tool(foods), text("**Oats** have 389 kcal:\n- 13 g protein")))

        compose.mainClock.autoAdvance = false
        compose.onNodeWithContentDescription("Copy message").performClick()
        compose.mainClock.advanceTimeByFrame()
        compose.waitForIdle()

        assertEquals("Oats have 389 kcal:\n\n• 13 g protein", clipboardText())
        compose.onNodeWithContentDescription("Copy message").assert(hasState("Copied"))
        assertEquals(0, copiedFromMenu)

        compose.mainClock.advanceTimeBy(2_000)
        compose.waitForIdle()

        compose.onNodeWithContentDescription("Copy message").assert(SemanticsMatcher.keyNotDefined(SemanticsProperties.StateDescription))
    }

    @Test
    fun aSecondTapStartsTheCheckAgain() {
        show(answer(text("Oats.")))
        val button = compose.onNodeWithContentDescription("Copy message")

        compose.mainClock.autoAdvance = false
        button.performClick()
        compose.waitForIdle()
        compose.mainClock.advanceTimeBy(1_000)
        button.performClick()
        compose.waitForIdle()
        compose.mainClock.advanceTimeBy(1_000)
        compose.waitForIdle()

        button.assert(hasState("Copied"))

        compose.mainClock.advanceTimeBy(1_000)
        compose.waitForIdle()

        button.assert(SemanticsMatcher.keyNotDefined(SemanticsProperties.StateDescription))
    }

    @Test
    fun anAnswerWaitingForAConfirmationCanBeCopied() {
        val card = ChatMessagePart(type = "action", actionId = "a1", label = "Deleting an entry", status = "pending")
        show(answer(text("I will delete the oats."), card, status = "in_progress"), activeRun = run("awaiting_confirmation", "c1"))

        compose.onNodeWithContentDescription("Copy message").performClick()
        compose.waitForIdle()

        assertEquals("I will delete the oats.", clipboardText())

        shownRun = run("running", "c1")
        compose.waitForIdle()

        compose.onNodeWithContentDescription("Copy message").assertDoesNotExist()
    }

    @Test
    fun anAnswerWithoutTextHasNoCopyButton() {
        show(answer(tool(foods), tool("Logging food", status = "error"), status = "failed"))

        compose.onNodeWithContentDescription("Copy message").assertDoesNotExist()
        compose.onNodeWithText("Something went wrong. Try again.").assertExists()
    }

    @Test
    fun aLongPressOnAQuestionCopiesIt() {
        show(message("u1", "c1", "user", listOf(text("Two **eggs**"))))

        compose.onNodeWithText("Two **eggs**").performTouchInput { longClick() }
        compose.waitForIdle()
        compose.onNodeWithText("Copy").performClick()
        compose.waitForIdle()

        assertEquals("Two **eggs**", clipboardText())
        assertEquals(1, copiedFromMenu)
    }

    @Test
    fun aLongPressOnAnAnswerCopiesAllOfItsText() {
        show(answer(text("Oats: *389* kcal."), tool(foods), text("Logged.")))

        compose.onNodeWithText("Logged.").performTouchInput { longClick() }
        compose.waitForIdle()
        compose.onNodeWithText("Copy").performClick()
        compose.waitForIdle()

        assertEquals("Oats: 389 kcal.\n\nLogged.", clipboardText())
    }

    @Test
    fun selectTextLeavesOnlyCopyInTheMenu() {
        show(message("u1", "c1", "user", listOf(text("Two eggs"))))

        compose.onNodeWithText("Two eggs").performSemanticsAction(SemanticsActions.OnLongClick)
        compose.waitForIdle()
        compose.onNodeWithText("Select text").performClick()
        compose.waitForIdle()

        compose.onNodeWithText("Two eggs").performSemanticsAction(SemanticsActions.OnLongClick)
        compose.waitForIdle()

        compose.onNodeWithText("Copy").assertExists()
        compose.onNodeWithText("Select text").assertDoesNotExist()
    }

    @Test
    fun aMessageStillStreamingHasNoMenu() {
        show(answer(text("Let me check"), status = "in_progress"), activeRun = run("running", "c1"))

        compose.onNodeWithText("Let me check").performTouchInput { longClick() }
        compose.waitForIdle()

        compose.onNodeWithText("Copy").assertDoesNotExist()
    }

    private val question = "Log 150 g yogurt"
    private val prompt = "Please try again."

    private fun failedAnswer(
        id: String = "a1",
        runId: String = "r1",
    ) = answer(tool("Logging food"), status = "failed").copy(id = id, runId = runId, reason = "api_error")

    private fun tryAgain() = compose.onNode(hasText("Try again") and hasClickAction())

    @Test
    fun theFailedAnswerOffersAnotherTry() {
        show(message("u1", "c1", "user", listOf(text(question))), failedAnswer(), retry = "a1")

        compose.onNodeWithText("Something went wrong.").assertExists()
        compose.onNodeWithText("Something went wrong. Try again.").assertDoesNotExist()
        tryAgain()
            .assert(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Button))
            .assert(
                SemanticsMatcher("labelled for TalkBack") {
                    it.config[SemanticsActions.OnClick].label == "Send a message asking to try again"
                },
            )
        val bounds = tryAgain().getUnclippedBoundsInRoot()
        assertTrue(bounds.height >= 48.dp && bounds.width >= 48.dp)

        tryAgain().performClick()

        assertEquals(1, retried)
    }

    @Test
    fun onlyTheTurnTheScreenNamesOffersARetry() {
        show(message("u1", "c1", "user", listOf(text(question))), failedAnswer())

        compose.onNodeWithText("Something went wrong. Try again.").assertExists()
        tryAgain().assertDoesNotExist()
    }

    @Test
    fun aRetryIsTheMessageItSentAndOnlyTheNewestFailureOffersAnother() {
        show(
            message("u1", "c1", "user", listOf(text(question))),
            failedAnswer(),
            message("u2", "c1", "user", listOf(text(prompt))).copy(runId = "r2"),
            failedAnswer("a2", "r2"),
            retry = "a2",
        )

        compose.onNodeWithText(question).assertExists()
        compose.onNodeWithText(prompt).assertExists()
        compose.onNodeWithText("Something went wrong. Try again.").assertExists()
        compose.onNodeWithText("Something went wrong.").assertExists()
        assertEquals(1, compose.onAllNodes(hasText("Try again") and hasClickAction()).fetchSemanticsNodes().size)
    }

    @Test
    fun theEnglishPromptIsOneTheChatRecognises() {
        assertTrue(ChatRetry.isPrompt(ApplicationProvider.getApplicationContext<Context>().getString(R.string.chat_retry_prompt)))
    }

    @Test
    @Config(qualifiers = "de")
    fun theGermanPromptIsOneTheChatRecognises() {
        val german = ApplicationProvider.getApplicationContext<Context>().getString(R.string.chat_retry_prompt)

        assertEquals("Bitte versuch es noch einmal.", german)
        assertTrue(ChatRetry.isPrompt(german))
    }

    private fun outgoing(
        id: String,
        problem: ChatSendProblem? = null,
        phase: OutboxPhase = if (problem == null) OutboxPhase.SENDING else OutboxPhase.REFUSED,
    ) = OutgoingChatMessage(
        id = id,
        conversationId = "c1",
        text = "And a tea",
        photos = emptyList(),
        context = ChatMessageContext(date = "2026-12-23", timezone = "Europe/Zurich"),
        createsConversation = false,
        phase = phase,
        problem = problem,
    )

    private fun showQueued(vararg messages: ChatQueuedMessage) {
        shownQueued = messages.toList()
        show(message("u1", "c1", "user", listOf(text("Log my lunch"))))
    }

    private fun button(label: String) = compose.onNode(hasText(label) and hasClickAction())

    private fun assertTouchTarget(label: String) {
        val bounds = button(label).getUnclippedBoundsInRoot()
        assertTrue(bounds.height >= 48.dp && bounds.width >= 48.dp, "$label is ${bounds.width} by ${bounds.height}")
    }

    @Test
    fun aWaitingMessageReadsItsTextWithQueuedAndCanOnlyBeRemoved() {
        showQueued(queued("q1", "c1"))

        compose.onNode(hasText("And a coffee") and hasText("Queued")).assertExists()
        button("Send again").assertDoesNotExist()
        assertTouchTarget("Remove")

        button("Remove").performClick()

        assertEquals(listOf("remove q1"), queueActions)
    }

    @Test
    fun aHeldMessageSaysWhyAndCanBeSentAgainOrRemoved() {
        showQueued(queued("q1", "c1", holdReason = "stopped"))

        compose.onNode(hasText("And a coffee") and hasText("Not sent, because you stopped the assistant.")).assertExists()
        compose.onNodeWithText("Queued").assertDoesNotExist()
        assertTouchTarget("Send again")
        assertTouchTarget("Remove")

        button("Send again").assertIsEnabled().performClick()
        resending = setOf("q1")
        compose.waitForIdle()

        button("Send again").assertIsNotEnabled()
        button("Remove").assertIsEnabled()
        assertEquals(listOf("resend q1"), queueActions)
    }

    @Test
    fun everyHoldReasonHasItsNotice() {
        showQueued(
            queued("q1", "c1", "One", holdReason = "chat_unavailable"),
            queued("q2", "c1", "Two", holdReason = "budget_exhausted"),
            queued("q3", "c1", "Three", holdReason = "something_new"),
        )

        compose.onNode(hasText("One") and hasText("The assistant is not available right now.")).assertExists()
        compose.onNode(hasText("Two") and hasText("This month's assistant budget is used up.")).assertExists()
        compose.onNode(hasText("Three") and hasText("Not sent")).assertExists()
    }

    @Test
    fun aMessageHeldByAFullChatOffersANewChatInsteadOfSendingAgain() {
        showQueued(queued("q1", "c1", holdReason = "conversation_too_long"))

        compose.onNodeWithText("This chat is full. Start a new one.").assertExists()
        button("Send again").assertDoesNotExist()
        assertTouchTarget("New chat")

        button("New chat").performClick()

        assertEquals(listOf("new chat q1"), queueActions)
    }

    @Test
    fun queuedMessagesComeAfterTheThinkingRowAndBeforeThoseStillBeingSent() {
        val asked = message("u1", "c1", "user", listOf(text("Log my lunch")))

        val rows =
            chatRows(
                listOf(asked),
                listOf(outgoing("s1"), outgoing("q1"), outgoing("u1")),
                run("running", "c1"),
                queued = listOf(queued("q1", "c1"), queued("u1", "c1")),
            )

        assertEquals(listOf("o-s1", "q-q1", "waiting", "m-u1"), rows.map { it.key })
    }

    @Test
    fun aChatWithOnlyWaitingMessagesShowsNoIntro() {
        assertEquals(listOf("q-q1"), chatRows(emptyList(), emptyList(), null, queued = listOf(queued("q1", "c1"))).map { it.key })
    }

    @Test
    fun aMessageWithoutTheServerSaysThatItWaitsAndCanBeEditedOrRemoved() {
        shownOutbox = listOf(outgoing("s1", phase = OutboxPhase.WAITING), outgoing("s2", phase = OutboxPhase.WAITING))
        show(message("u1", "c1", "user", listOf(text("Log my lunch"))))

        compose.onAllNodesWithText("Waiting to be sent").assertCountEquals(2)
        compose
            .onAllNodesWithText(ApplicationProvider.getApplicationContext<Context>().getString(R.string.outbox_waiting_hint))
            .assertCountEquals(1)
        compose.onAllNodes(hasText("Edit") and hasClickAction())[0].performClick()
        compose.onAllNodes(hasText("Remove") and hasClickAction())[0].performClick()

        assertEquals(listOf("edit s2", "drop s2"), queueActions)
    }
}
