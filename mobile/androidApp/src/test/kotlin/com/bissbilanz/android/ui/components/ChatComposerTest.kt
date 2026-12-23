package com.bissbilanz.android.ui.components

import android.app.Application
import androidx.compose.runtime.remember
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.text.input.TextFieldValue
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import io.mockk.mockk
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.koin.core.context.startKoin
import org.koin.core.context.stopKoin
import org.koin.dsl.module
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import kotlin.test.assertEquals

/** What the composer offers while the assistant answers, with and without the message queue. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = ChatComposerTest.TestApp::class)
class ChatComposerTest {
    class TestApp : Application()

    @get:Rule
    val compose = createComposeRule()

    private var sent = 0

    @Before
    fun setUp() {
        startKoin { modules(module { single<ErrorReporter> { mockk(relaxed = true) } }) }
    }

    @After
    fun tearDown() = stopKoin()

    private fun show(
        text: String,
        working: Boolean = true,
        queueable: Boolean = true,
        queueFull: Boolean = false,
    ) {
        compose.setContent {
            BissbilanzTheme {
                ChatComposer(
                    text = TextFieldValue(text),
                    onTextChange = {},
                    attachments = emptyList(),
                    photoRoom = 5,
                    onAttach = {},
                    onRemoveAttachment = {},
                    canSend = text.isNotBlank() && !queueFull,
                    working = working,
                    stopping = false,
                    enabled = true,
                    onSend = { sent++ },
                    onStop = {},
                    focusRequester = remember { FocusRequester() },
                    queueable = queueable,
                    queueFull = queueFull,
                )
            }
        }
        compose.waitForIdle()
    }

    private fun send() = compose.onNodeWithContentDescription("Send")

    private fun stop() = compose.onNodeWithContentDescription("Stop the answer")

    @Test
    fun sendStandsBesideStopOnceThereIsTextToQueue() {
        show("And a coffee")

        stop().assertExists()
        send().performClick()

        assertEquals(1, sent)
    }

    @Test
    fun withoutTextOnlyStopIsOfferedWhileTheAssistantAnswers() {
        show("  ")

        stop().assertExists()
        send().assertDoesNotExist()
    }

    @Test
    fun withoutTheQueueOnlyStopIsOfferedWhileTheAssistantAnswers() {
        show("And a coffee", queueable = false)

        stop().assertExists()
        send().assertDoesNotExist()
    }

    @Test
    fun sendIsBackWhenTheAnswerIsOver() {
        show("", working = false)

        send().assertExists()
        stop().assertDoesNotExist()
    }

    @Test
    fun aFullQueueSaysWhyNothingCanBeSent() {
        show("One more", queueFull = true)

        compose.onNodeWithText("10 messages are already waiting. Wait for the assistant first.").assertExists()
    }

    @Test
    @Config(qualifiers = "de")
    fun theFullQueueNoticeIsGerman() {
        show("", queueFull = true)

        compose.onNodeWithText("Es warten schon 10 Nachrichten. Warte zuerst auf den Assistenten.").assertExists()
    }
}
