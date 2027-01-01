package com.bissbilanz.android.outbox

import android.app.Application
import android.content.Context
import androidx.core.app.NotificationCompat
import androidx.test.core.app.ApplicationProvider
import com.bissbilanz.android.aitasks.AiTaskReplyAlerts
import com.bissbilanz.android.aitasks.postedNotifications
import io.mockk.every
import io.mockk.mockk
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import kotlin.test.assertEquals

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = OutboxNotifierTest.TestApp::class)
class OutboxNotifierTest {
    class TestApp : Application()

    private val context: Context get() = ApplicationProvider.getApplicationContext()
    private val replyAlerts: AiTaskReplyAlerts = mockk(relaxed = true) { every { isListVisible } returns false }

    private fun posted() =
        context.postedNotifications().map {
            val extras = it.extras
            Triple(
                extras.getCharSequence(NotificationCompat.EXTRA_TITLE).toString(),
                extras.getCharSequence(NotificationCompat.EXTRA_TEXT).toString(),
                shadowOf(it.contentIntent)
                    .savedIntent.extras
                    ?.let { intent -> intent.keySet().map(intent::getString) }
                    .orEmpty()
                    .single(),
            )
        }

    @Test
    fun aRefusedItemIsNamedWithItsTextAndOpensWhereItCanBeChanged() {
        val notifier = OutboxNotifier(context, replyAlerts)
        notifier.mealRefused("Soup")
        notifier.chatMessageRefused("Log a banana")
        notifier.taskChangeRefused()

        assertEquals(listOf("ai-tasks", "chat", "ai-tasks"), posted().map { it.third })
        assertEquals(listOf("Soup", "Log a banana"), posted().take(2).map { it.second })
    }

    @Test
    fun nothingIsPostedForWhatTheListOnScreenShows() {
        every { replyAlerts.isListVisible } returns true
        val notifier = OutboxNotifier(context, replyAlerts)

        notifier.mealRefused("Soup")
        notifier.replyRefused("It was 3 eggs")

        assertEquals(emptyList(), posted())
    }
}
