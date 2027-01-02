package com.bissbilanz.android.screenshots

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.aitasks.WaitingMeal
import com.bissbilanz.android.aitasks.WaitingReply
import com.bissbilanz.android.chat.OutgoingChatMessage
import com.bissbilanz.android.outbox.DevicePhoto
import com.bissbilanz.android.outbox.OutboxPhase
import com.bissbilanz.android.ui.components.AiTaskThread
import com.bissbilanz.android.ui.components.ChatMessageList
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.chatRows
import com.bissbilanz.android.ui.screens.WaitingMealRow
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.message
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.text
import com.bissbilanz.android.ui.viewmodels.ReplyDraft
import com.bissbilanz.api.generated.model.AiTaskClaudeThread
import com.bissbilanz.api.generated.model.AiTaskThreadMessage
import com.bissbilanz.api.generated.model.ChatMessageContext
import com.bissbilanz.chat.ChatSendProblem
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.ByteArrayOutputStream

/** What the user sent while the server could not be reached, in the chat and in the list of AI tasks. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [31], application = ScreenshotApp::class, qualifiers = PHONE)
class OutboxScreenshotTest {
    @get:Rule
    val compose = createComposeRule()

    private fun photo(): DevicePhoto {
        val bitmap = Bitmap.createBitmap(8, 8, Bitmap.Config.ARGB_8888)
        Canvas(bitmap).drawRGB(214, 168, 96)
        val jpeg = ByteArrayOutputStream().also { bitmap.compress(Bitmap.CompressFormat.JPEG, 90, it) }
        return DevicePhoto("p1", jpeg.toByteArray())
    }

    private fun outgoing(
        id: String,
        text: String,
        phase: OutboxPhase,
        problem: ChatSendProblem? = null,
        photos: List<DevicePhoto> = emptyList(),
    ) = OutgoingChatMessage(id, "c1", text, photos, ChatMessageContext(), createsConversation = false, phase = phase, problem = problem)

    private fun chat(
        name: String,
        question: String,
        answer: String,
        waiting: List<OutgoingChatMessage>,
        vararg expect: String,
    ) {
        compose.setContent {
            BissbilanzTheme {
                Box(modifier = Modifier.fillMaxSize().background(Ledger.colors.ground)) {
                    ChatMessageList(
                        rows =
                            chatRows(
                                listOf(
                                    message("u1", "c1", "user", listOf(text(question))),
                                    message("a1", "c1", "assistant", listOf(text(answer))),
                                ),
                                waiting,
                                activeRun = null,
                            ),
                        listState = rememberLazyListState(),
                        activeRun = null,
                        deciding = emptySet(),
                        onApprove = {},
                        onReject = {},
                        onRetry = {},
                        onDiscard = {},
                        onNewChatFromRun = {},
                        onNewChatWith = {},
                        onOpenPhoto = { _, _ -> },
                        onSuggestion = {},
                    )
                }
            }
        }
        compose.settle(*expect)
        captureScreen(name)
    }

    @Test
    fun messagesThatWait() =
        chat(
            "chat_waiting_light",
            "Log 60 g oats for breakfast",
            "Logged: 60 g oats, 233 kcal.",
            listOf(
                outgoing("o1", "And this coffee", OutboxPhase.WAITING, photos = listOf(photo())),
                outgoing("o2", "How much protein is left for today?", OutboxPhase.WAITING),
            ),
            "Edit",
            "Remove",
        )

    @Test
    @Config(qualifiers = "+de-night")
    fun messagesThatWaitInGermanAndOneRefused() =
        chat(
            "chat_waiting_de_dark",
            "Trage 60 g Haferflocken zum Frühstück ein",
            "Eingetragen: 60 g Haferflocken, 233 kcal.",
            listOf(
                outgoing("o1", "Und diesen Kaffee", OutboxPhase.REFUSED, ChatSendProblem.BUDGET_EXHAUSTED),
                outgoing("o2", "Wie viel Protein fehlt mir heute noch?", OutboxPhase.WAITING),
            ),
            "Bearbeiten",
            "Entfernen",
        )

    private fun tasks(
        name: String,
        meal: String,
        question: String,
        answer: String,
        reply: String,
        vararg expect: String,
    ) {
        val thread =
            AiTaskClaudeThread(
                messages =
                    listOf(
                        AiTaskThreadMessage("u1", "user", question, null, "2026-10-12T10:00:00Z", unread = false),
                        AiTaskThreadMessage("a1", "assistant", answer, "changed", "2026-10-12T10:01:00Z", unread = false),
                    ),
                correctionState = "idle",
                canReply = true,
                replyBlockedReason = null,
                repliesRemaining = 4,
                unreadReplies = 0,
            )
        compose.setContent {
            BissbilanzTheme {
                Column(
                    Modifier.fillMaxSize().background(Ledger.colors.ground).padding(horizontal = Dimens.ScreenPadding, vertical = 20.dp),
                ) {
                    WaitingMealRow(WaitingMeal("m1", meal, listOf(photo()), OutboxPhase.WAITING), onRetry = {}, onDiscard = {})
                    HairlineRule()
                    WaitingMealRow(WaitingMeal("m2", null, listOf(photo()), OutboxPhase.REFUSED), onRetry = {}, onDiscard = {})
                    AiTaskThread(
                        thread,
                        ReplyDraft(),
                        emptySet(),
                        {},
                        {},
                        modifier = Modifier.padding(top = 20.dp),
                        waiting = WaitingReply("r1", reply, OutboxPhase.WAITING),
                    )
                }
            }
        }
        compose.settle(*expect)
        captureScreen(name)
    }

    @Test
    fun mealsAndAReplyThatWait() =
        tasks(
            "ai_tasks_waiting_light",
            "Pasta with tomato sauce",
            "It was 3 eggs",
            "Changed to 3 eggs.",
            "And a slice of toast",
            "Retry",
            "Edit",
        )

    @Test
    @Config(qualifiers = "+de")
    fun mealsAndAReplyThatWaitInGerman() =
        tasks(
            "ai_tasks_waiting_de_light",
            "Spaghetti mit Tomatensauce",
            "Es waren 3 Eier",
            "Auf 3 Eier geändert.",
            "Und eine Scheibe Toast",
            "Bearbeiten",
        )
}
