package com.bissbilanz.chat

import com.bissbilanz.api.generated.model.ChatMessage
import com.bissbilanz.api.generated.model.ChatMessagePart
import com.bissbilanz.chat.ChatFixtures.CONVERSATION
import com.bissbilanz.chat.ChatFixtures.assistantMessage
import com.bissbilanz.chat.ChatFixtures.run
import com.bissbilanz.chat.ChatFixtures.userMessage
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ChatRetryTest {
    private val question = "Log 150 g yogurt"
    private val logged = ChatMessagePart(type = ChatPartType.TOOL, name = "log_food", label = "Logging food", status = ChatStatus.TOOL_OK)
    private val photo = ChatMessagePart(type = ChatPartType.IMAGE, url = "/uploads/p1.webp")

    private fun ask(
        id: String,
        runId: String,
        text: String = question,
        photos: Boolean = false,
    ): ChatMessage {
        val parts = listOfNotNull(photo.takeIf { photos }, ChatMessagePart(type = ChatPartType.TEXT, text = text))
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

    @Test
    fun theFailedAnswerThatEndsTheChatOffersItsQuestionAgain() {
        assertEquals(ChatRetryTarget("a1", question), ChatRetry.target(thread(), pending = false, blocked = false))
    }

    @Test
    fun errorsAndInterruptionsCanBeRetriedButNotWhatAResendCannotFix() {
        assertTrue(ChatRetry.retryable(ChatStatus.FAILED, "api_error"))
        assertTrue(ChatRetry.retryable(ChatStatus.FAILED, "internal_error"))
        assertTrue(ChatRetry.retryable(ChatStatus.FAILED, null))
        assertTrue(ChatRetry.retryable(ChatStatus.FAILED, "something_new"))
        assertTrue(ChatRetry.retryable(ChatStatus.INTERRUPTED, "server_restart"))

        assertFalse(ChatRetry.retryable(ChatStatus.FAILED, "images_unsupported"))
        assertFalse(ChatRetry.retryable(ChatStatus.FAILED, "refusal"))
        assertFalse(ChatRetry.retryable(ChatStatus.FAILED, "conversation_too_long"))
        assertFalse(ChatRetry.retryable(ChatStatus.FAILED, "user_budget_exhausted"))
        assertFalse(ChatRetry.retryable(ChatStatus.FAILED, "disabled"))
        assertFalse(ChatRetry.retryable(ChatStatus.COMPLETED, null))
        assertFalse(ChatRetry.retryable(ChatStatus.COMPLETED, "output_limit"))
        assertFalse(ChatRetry.retryable(ChatStatus.CANCELLED, "user_cancelled"))
        assertFalse(ChatRetry.retryable(ChatStatus.CANCELLED, "action_expired"))
        assertFalse(ChatRetry.retryable("something_new", null))
    }

    @Test
    fun anAnswerThatCannotBeFixedByAResendOffersNothing() {
        val refused = listOf(ask("u1", "r1"), answer("a1", "r1", reason = "refusal"))
        val done = listOf(ask("u1", "r1"), answer("a1", "r1", ChatStatus.COMPLETED, null))

        assertNull(ChatRetry.target(thread(refused), pending = false, blocked = false))
        assertNull(ChatRetry.target(thread(done), pending = false, blocked = false))
    }

    @Test
    fun onlyTheMostRecentTurnOffersARetry() {
        val answeredSince = failed + ask("u2", "r2", "Thanks") + answer("a2", "r2", ChatStatus.COMPLETED, null)

        assertNull(ChatRetry.target(thread(answeredSince), pending = false, blocked = false))
        assertEquals("a2", ChatRetry.target(thread(answeredSince.dropLast(1) + answer("a2", "r2")), false, false)?.messageId)
    }

    @Test
    fun nothingIsOfferedWhileARunIsActiveAMessageIsPendingOrChatIsClosed() {
        assertNull(ChatRetry.target(thread(activeRun = true), pending = false, blocked = false))
        assertNull(ChatRetry.target(thread(), pending = true, blocked = false))
        assertNull(ChatRetry.target(thread(), pending = false, blocked = true))
    }

    @Test
    fun aQuestionWhoseRunFailedBeforeAnyAnswerOffersItself() {
        val asked = listOf(ask("u1", "r1"))

        assertEquals(
            ChatRetryTarget("u1", question),
            ChatRetry.target(thread(asked, mapOf("r1" to ChatRunEnd(ChatStatus.FAILED, "internal_error"))), false, false),
        )
        assertNull(ChatRetry.target(thread(asked, mapOf("r1" to ChatRunEnd(ChatStatus.CANCELLED, "user_cancelled"))), false, false))
        assertNull(ChatRetry.target(thread(asked), pending = false, blocked = false))
    }

    @Test
    fun aQuestionWithPhotosIsRetriedWithItsTextOnly() {
        val withPhotos = listOf(ask("u1", "r1", photos = true), answer("a1", "r1"))

        assertEquals(ChatRetryTarget("a1", question), ChatRetry.target(thread(withPhotos), false, false))
        assertTrue(ChatRetry.isRetry(question, hasPhotos = false, before = withPhotos, unansweredRuns = emptyMap()))
    }

    @Test
    fun anAnswerWithoutItsQuestionOffersNothing() {
        assertNull(ChatRetry.target(thread(listOf(answer("a1", "r1"))), false, false))
        assertNull(ChatRetry.target(thread(emptyList()), false, false))
    }

    @Test
    fun theSameQuestionRightAfterItsFailedTurnIsTheRetry() {
        assertTrue(ChatRetry.isRetry(ask("u2", "r2"), failed, emptyMap()))
        assertTrue(ChatRetry.isRetry("  $question\n", hasPhotos = false, before = failed, unansweredRuns = emptyMap()))

        assertFalse(ChatRetry.isRetry(ask("u2", "r2", "Log 200 g yogurt"), failed, emptyMap()))
        assertFalse(ChatRetry.isRetry(ask("u2", "r2", photos = true), failed, emptyMap()))
        assertFalse(ChatRetry.isRetry(answer("a2", "r2"), failed, emptyMap()))
        assertFalse(ChatRetry.isRetry(ask("u1", "r1"), emptyList(), emptyMap()))
        assertFalse(ChatRetry.isRetry(ask("u2", "r2"), listOf(ask("u1", "r1"), answer("a1", "r1", ChatStatus.COMPLETED, null)), emptyMap()))
    }

    @Test
    fun aRetryThatFailedAgainOffersTheSameQuestion() {
        val again = failed + ask("u2", "r2") + answer("a2", "r2", ChatStatus.INTERRUPTED, "server_restart")

        assertEquals(ChatRetryTarget("a2", question), ChatRetry.target(thread(again), false, false))
        assertTrue(ChatRetry.isRetry(ask("u3", "r3"), again, emptyMap()))
    }

    @Test
    fun aRetryWhoseRunFailedBeforeAnyAnswerIsStillTheRetryAndOffersItself() {
        val unanswered = mapOf("r2" to ChatRunEnd(ChatStatus.FAILED, "api_error"))
        val retried = failed + ask("u2", "r2")

        assertTrue(ChatRetry.isRetry(retried.last(), failed, unanswered))
        assertEquals(ChatRetryTarget("u2", question), ChatRetry.target(thread(retried, unanswered), false, false))
    }
}
