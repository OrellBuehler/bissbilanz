package com.bissbilanz.android.screenshots

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.performClick
import com.bissbilanz.android.ui.components.ChatMessageList
import com.bissbilanz.android.ui.components.chatRows
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.message
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.queued
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.run
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.text
import com.bissbilanz.api.generated.model.ChatMessage
import com.bissbilanz.api.generated.model.ChatMessagePart
import com.bissbilanz.api.generated.model.ChatQueuedMessage
import com.bissbilanz.api.generated.model.ChatRun
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The chat's conversation on fixed messages: tool steps folded into one row per run of steps
 * (folded, unfolded and while the answer is still working), the copy button under each
 * finished answer, also right after a tap, "Try again" under the newest answer that failed, and
 * messages that wait on the server, one held and one queued. The running shot stops the clock so
 * its spinner holds still.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [31], application = ScreenshotApp::class, qualifiers = PHONE)
class ChatScreenshotTest {
    @get:Rule
    val compose = createComposeRule()

    private fun tool(
        label: String,
        status: String = "ok",
        summary: String? = null,
    ) = ChatMessagePart(type = "tool", label = label, status = status, summary = summary)

    private class Labels(
        val foods: String,
        val usda: String,
        val log: String,
        val question: String,
        val answer: String,
        val logQuestion: String,
        val failure: String,
        val reply: String,
        val retry: String,
    )

    private val english =
        Labels(
            foods = "Searching your foods",
            usda = "Searching the USDA nutrient database",
            log = "Logging food",
            question = "How much protein do oats have compared to rice?",
            answer = "**Oats** have almost five times the protein of rice:\n\n- Oats: 13.2 g per 100 g\n- Rice: 2.7 g per 100 g",
            logQuestion = "Log 60 g oats for breakfast",
            failure = "The amount must be more than 0.",
            reply = "I could not log it yet. Did you mean 60 g? That is 233 kcal and 7.9 g protein.",
            retry = "Please try again.",
        )

    private val german =
        Labels(
            foods = "Durchsuche deine Lebensmittel",
            usda = "Durchsuche die USDA-Nährwertdatenbank",
            log = "Trage Essen ein",
            question = "Wie viel Protein haben Haferflocken im Vergleich zu Reis?",
            answer =
                "**Haferflocken** haben fast fünfmal so viel Protein wie Reis:\n\n" +
                    "- Haferflocken: 13,2 g pro 100 g\n- Reis: 2,7 g pro 100 g",
            logQuestion = "Trage 60 g Haferflocken zum Frühstück ein",
            failure = "Die Menge muss grösser als 0 sein.",
            reply = "Ich konnte es noch nicht eintragen. Meintest du 60 g? Das sind 233 kcal und 7,9 g Protein.",
            retry = "Bitte versuch es noch einmal.",
        )

    private fun conversation(labels: Labels): List<ChatMessage> =
        listOf(
            message("u1", "c1", "user", listOf(text(labels.question))),
            message("a1", "c1", "assistant", List(3) { tool(labels.foods) } + List(8) { tool(labels.usda) } + text(labels.answer)),
            message("u2", "c1", "user", listOf(text(labels.logQuestion))),
            message(
                "a2",
                "c1",
                "assistant",
                listOf(
                    tool(labels.foods),
                    tool(labels.usda),
                    tool(labels.log, status = "error", summary = labels.failure),
                    text(labels.reply),
                ),
            ),
        )

    private fun shot(
        name: String,
        messages: List<ChatMessage>,
        vararg expect: String,
        activeRun: ChatRun? = null,
        open: String? = null,
        opened: List<String> = emptyList(),
        stoppedAt: Long? = null,
        copy: Boolean = false,
        retry: String? = null,
        queued: List<ChatQueuedMessage> = emptyList(),
    ) {
        if (stoppedAt != null) compose.mainClock.autoAdvance = false
        compose.setContent {
            BissbilanzTheme {
                Box(modifier = Modifier.fillMaxSize().background(Ledger.colors.ground)) {
                    ChatMessageList(
                        rows = chatRows(messages, emptyList(), activeRun, queued = queued),
                        listState = rememberLazyListState(),
                        activeRun = activeRun,
                        deciding = emptySet(),
                        onApprove = {},
                        onReject = {},
                        onRetry = {},
                        onDiscard = {},
                        onNewChatFromRun = {},
                        onNewChatWith = {},
                        onOpenPhoto = { _, _ -> },
                        onSuggestion = {},
                        retryMessageId = retry,
                    )
                }
            }
        }
        stoppedAt?.let { compose.mainClock.advanceTimeBy(it) }
        compose.settle(*expect)
        if (open != null) {
            compose.onNode(hasText(open) and hasClickAction()).performClick()
            compose.settle(*opened.toTypedArray())
        }
        if (copy) {
            compose.onAllNodesWithContentDescription("Copy message")[0].performClick()
            compose.settle()
        }
        captureScreen(name)
    }

    @Test
    fun folded() = shot("chat_light", conversation(english), "11 steps", "3 steps", english.failure)

    @Test
    @Config(qualifiers = "+night")
    fun foldedDark() = shot("chat_dark", conversation(english), "11 steps", "3 steps", english.failure)

    @Test
    @Config(qualifiers = "+de")
    fun foldedGerman() = shot("chat_de_light", conversation(german), "11 Schritte", "3 Schritte", german.failure)

    @Test
    fun unfolded() = shot("chat_steps_open_light", conversation(english), "11 steps", open = "11 steps", opened = listOf("×8", "×3"))

    @Test
    fun copied() = shot("chat_copied_light", conversation(english), "11 steps", copy = true)

    @Test
    fun running() =
        shot(
            "chat_running_light",
            listOf(
                message("u1", "c1", "user", listOf(text(english.question))),
                message(
                    "a1",
                    "c1",
                    "assistant",
                    List(2) { tool(english.foods) } + List(2) { tool(english.usda) } + tool(english.usda, status = "running"),
                    status = "in_progress",
                ),
            ),
            "5 steps",
            english.usda,
            activeRun = run("running", "c1"),
            stoppedAt = 400,
        )

    private fun failed(labels: Labels): List<ChatMessage> =
        listOf(
            message("u1", "c1", "user", listOf(text(labels.logQuestion))),
            message("a1", "c1", "assistant", List(2) { tool(labels.foods) } + tool(labels.log), status = "failed")
                .copy(reason = "api_error"),
            message("u2", "c1", "user", listOf(text(labels.retry))),
            message("a2", "c1", "assistant", listOf(tool(labels.foods)), status = "failed").copy(reason = "api_error"),
        )

    private fun queue(name: String) =
        shot(
            name,
            listOf(
                message("u1", "c1", "user", listOf(text(english.question))),
                message("a1", "c1", "assistant", listOf(text(english.answer))),
            ),
            "Remove",
            "Send again",
            queued =
                listOf(
                    queued("q1", "c1", english.logQuestion, holdReason = "stopped"),
                    queued("q2", "c1", "And a coffee with milk"),
                ),
        )

    @Test
    fun queuedMessages() = queue("chat_queue_light")

    @Test
    @Config(qualifiers = "+night")
    fun queuedMessagesDark() = queue("chat_queue_dark")

    @Test
    fun retry() = shot("chat_retry_light", failed(english), "3 steps", english.retry, "Try again", retry = "a2")

    @Test
    @Config(qualifiers = "+de")
    fun retryGerman() = shot("chat_retry_de_light", failed(german), "3 Schritte", german.retry, "Noch einmal versuchen", retry = "a2")
}
