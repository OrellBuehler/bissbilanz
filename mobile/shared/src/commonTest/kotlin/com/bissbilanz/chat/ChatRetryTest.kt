package com.bissbilanz.chat

import com.bissbilanz.api.generated.model.ChatMessage
import com.bissbilanz.api.generated.model.ChatMessagePart
import com.bissbilanz.chat.ChatFixtures.CONVERSATION
import com.bissbilanz.chat.ChatFixtures.assistantMessage
import com.bissbilanz.chat.ChatFixtures.queued
import com.bissbilanz.chat.ChatFixtures.run
import com.bissbilanz.chat.ChatFixtures.userMessage
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ChatRetryTest {
    private val question = "Log 150 g yogurt"
    private val prompt = "Please try again."
    private val logged = ChatMessagePart(type = ChatPartType.TOOL, name = "log_food", label = "Logging food", status = ChatStatus.TOOL_OK)
    private val photo = ChatMessagePart(type = ChatPartType.IMAGE, url = "/uploads/p1.webp")

    private fun ask(
        id: String,
        runId: String,
        text: String = question,
        photos: Boolean = false,
    ): ChatMessage {
        val parts =
            listOfNotNull(photo.takeIf { photos }, ChatMessagePart(type = ChatPartType.TEXT, text = text).takeIf { text.isNotEmpty() })
        return userMessage(text, id).copy(runId = runId, parts = parts)
    }

    private fun answer(
        id: String,
        runId: String,
        status: String = ChatStatus.FAILED,
        reason: String? = "api_error",
    ): ChatMessage = assistantMessage(listOf(logged), status, reason).copy(id = id, runId = runId)

    private val failed = listOf(ask("u1", "r1"), answer("a1", "r1"))

    private fun thread(
        messages: List<ChatMessage> = failed,
        unanswered: Map<String, ChatRunEnd> = emptyMap(),
        activeRun: Boolean = false,
    ) = ChatThread(
        CONVERSATION,
        messages,
        activeRun = run(ChatStatus.RUNNING, id = "r2").takeIf { activeRun },
        unansweredRuns = unanswered,
    )

    private fun chatOf(userMessages: Int): List<ChatMessage> =
        (1 until userMessages).flatMap { listOf(ask("u$it", "r$it"), answer("a$it", "r$it", ChatStatus.COMPLETED, null)) } +
            listOf(ask("u$userMessages", "r$userMessages"), answer("a$userMessages", "r$userMessages"))

    @Test
    fun theFailedAnswerThatEndsTheChatOffersARetry() {
        assertEquals("a1", ChatRetry.target(thread(), pending = false, blocked = false))
    }

    @Test
    fun errorsAndInterruptionsCanBeRetriedButNotWhatAnotherTryCannotFix() {
        assertTrue(ChatRetry.retryable(ChatStatus.FAILED, "api_error"))
        assertTrue(ChatRetry.retryable(ChatStatus.FAILED, "internal_error"))
        assertTrue(ChatRetry.retryable(ChatStatus.FAILED, null))
        assertTrue(ChatRetry.retryable(ChatStatus.FAILED, "something_new"))
        assertTrue(ChatRetry.retryable(ChatStatus.INTERRUPTED, "server_restart"))

        assertFalse(ChatRetry.retryable(ChatStatus.FAILED, "images_unsupported"))
        assertFalse(ChatRetry.retryable(ChatStatus.FAILED, "refusal"))
        assertFalse(ChatRetry.retryable(ChatStatus.FAILED, "conversation_too_long"))
        assertFalse(ChatRetry.retryable(ChatStatus.FAILED, "user_budget_exhausted"))
        assertFalse(ChatRetry.retryable(ChatStatus.FAILED, "global_budget_exhausted"))
        assertFalse(ChatRetry.retryable(ChatStatus.FAILED, "disabled"))
        assertFalse(ChatRetry.retryable(ChatStatus.FAILED, "not_configured"))
        assertFalse(ChatRetry.retryable(ChatStatus.FAILED, "no_access"))
        assertFalse(ChatRetry.retryable(ChatStatus.COMPLETED, null))
        assertFalse(ChatRetry.retryable(ChatStatus.COMPLETED, "output_limit"))
        assertFalse(ChatRetry.retryable(ChatStatus.CANCELLED, "user_cancelled"))
        assertFalse(ChatRetry.retryable(ChatStatus.CANCELLED, "action_expired"))
        assertFalse(ChatRetry.retryable("something_new", null))
    }

    @Test
    fun anAnswerThatAnotherTryCannotFixOffersNothing() {
        val refused = listOf(ask("u1", "r1"), answer("a1", "r1", reason = "refusal"))
        val full = listOf(ask("u1", "r1"), answer("a1", "r1", reason = "conversation_too_long"))
        val done = listOf(ask("u1", "r1"), answer("a1", "r1", ChatStatus.COMPLETED, null))

        assertNull(ChatRetry.target(thread(refused), pending = false, blocked = false))
        assertNull(ChatRetry.target(thread(full), pending = false, blocked = false))
        assertNull(ChatRetry.target(thread(done), pending = false, blocked = false))
    }

    @Test
    fun onlyTheMostRecentTurnOffersARetry() {
        val answeredSince = failed + ask("u2", "r2", "Thanks") + answer("a2", "r2", ChatStatus.COMPLETED, null)

        assertNull(ChatRetry.target(thread(answeredSince), pending = false, blocked = false))
        assertEquals("a2", ChatRetry.target(thread(answeredSince.dropLast(1) + answer("a2", "r2")), false, false))
    }

    @Test
    fun nothingIsOfferedWhileARunIsActiveAMessageIsPendingOrChatIsClosed() {
        assertNull(ChatRetry.target(thread(activeRun = true), pending = false, blocked = false))
        assertNull(ChatRetry.target(thread(), pending = true, blocked = false))
        assertNull(ChatRetry.target(thread(), pending = false, blocked = true))
    }

    @Test
    fun nothingIsOfferedWhileAMessageWaitsOrIsHeld() {
        assertNull(ChatRetry.target(thread().copy(queued = listOf(queued())), pending = false, blocked = false))
        assertNull(ChatRetry.target(thread().copy(queued = listOf(queued(holdReason = "stopped"))), pending = false, blocked = false))
    }

    @Test
    fun aChatAtItsMessageLimitOffersNothing() {
        assertEquals("a39", ChatRetry.target(thread(chatOf(39)), false, false))
        assertNull(ChatRetry.target(thread(chatOf(ChatRetry.MAX_USER_MESSAGES)), false, false))
        assertNull(ChatRetry.target(thread(chatOf(ChatRetry.MAX_USER_MESSAGES + 1)), false, false))
    }

    @Test
    fun aQuestionWhoseRunFailedBeforeAnyAnswerOffersItself() {
        val asked = listOf(ask("u1", "r1"))

        assertEquals("u1", ChatRetry.target(thread(asked, mapOf("r1" to ChatRunEnd(ChatStatus.FAILED, "internal_error"))), false, false))
        assertNull(ChatRetry.target(thread(asked, mapOf("r1" to ChatRunEnd(ChatStatus.CANCELLED, "user_cancelled"))), false, false))
        assertNull(ChatRetry.target(thread(asked), pending = false, blocked = false))
    }

    @Test
    fun aQuestionWithOnlyPhotosCanBeRetried() {
        assertEquals("a1", ChatRetry.target(thread(listOf(ask("u1", "r1", text = "", photos = true), answer("a1", "r1"))), false, false))
    }

    @Test
    fun aRetryThatFailedAgainOffersAnotherOne() {
        val again = failed + ask("u2", "r2", prompt) + answer("a2", "r2", ChatStatus.INTERRUPTED, "server_restart")

        assertEquals("a2", ChatRetry.target(thread(again), false, false))
        assertNull(ChatRetry.target(thread(again.dropLast(1)), false, false))
    }

    @Test
    fun bothLanguagesOfThePromptAreKnown() {
        assertTrue(ChatRetry.isPrompt("Please try again."))
        assertTrue(ChatRetry.isPrompt(" Bitte versuch es noch einmal.\n"))
        assertFalse(ChatRetry.isPrompt("Please try again with 200 g"))
        assertFalse(ChatRetry.isPrompt(question))
    }

    @Test
    fun aNewChatFromARunCarriesItsQuestion() {
        assertEquals(question, ChatRetry.newChatText(failed, "r1"))
        assertEquals("", ChatRetry.newChatText(failed, "r9"))
        assertEquals("", ChatRetry.newChatText(failed, null))
    }

    @Test
    fun aNewChatFromARetryCarriesTheQuestionItRetriedNotThePrompt() {
        val retried =
            failed + ask("u2", "r2", prompt) + answer("a2", "r2") +
                ask("u3", "r3", "Bitte versuch es noch einmal.") + answer("a3", "r3", reason = "conversation_too_long")

        assertEquals(question, ChatRetry.newChatText(retried, "r3"))
        assertEquals(question, ChatRetry.newChatText(retried, "r2"))
        assertEquals(question, ChatRetry.newChatText(prompt, retried))
        assertEquals("Log 200 g yogurt", ChatRetry.newChatText("Log 200 g yogurt", retried))
    }

    @Test
    fun aRetryOfAQuestionWithoutTextCarriesNothingRatherThanThePromptOrAnEarlierQuestion() {
        val photoOnly =
            listOf(
                ask("u0", "r0", "Log 2 eggs"),
                answer("a0", "r0", ChatStatus.COMPLETED, null),
                ask("u1", "r1", text = "", photos = true),
                answer("a1", "r1"),
                ask("u2", "r2", prompt),
                answer("a2", "r2", reason = "conversation_too_long"),
            )

        assertEquals("", ChatRetry.newChatText(photoOnly, "r2"))
        assertEquals("", ChatRetry.newChatText(prompt, photoOnly))
    }
}
