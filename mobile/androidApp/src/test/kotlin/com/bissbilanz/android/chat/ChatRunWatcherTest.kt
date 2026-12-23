package com.bissbilanz.android.chat

import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.event
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.message
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.queued
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.run
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.text
import com.bissbilanz.api.ApiException
import com.bissbilanz.api.ChatEventPage
import com.bissbilanz.api.ChatStreamItem
import com.bissbilanz.api.generated.model.ChatChange
import com.bissbilanz.api.generated.model.ChatRun
import com.bissbilanz.chat.ChatChangeScope
import com.bissbilanz.chat.ChatDomain
import com.bissbilanz.chat.ChatRefreshPlan
import com.bissbilanz.repository.ChatRepository
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals

@OptIn(ExperimentalCoroutinesApi::class)
class ChatRunWatcherTest {
    private var account = 0
    private val chatRepo: ChatRepository = mockk(relaxed = true) { every { accountGeneration } answers { account } }
    private val refresher: ChatDataRefresher = mockk(relaxed = true)
    private val waits = mutableListOf<Long>()
    private val polledFrom = mutableListOf<Int>()
    private val pages = ArrayDeque<suspend () -> ChatEventPage>()
    private val entries = listOf(ChatChange(domain = ChatDomain.ENTRIES, dates = listOf("2026-11-18")))

    private fun TestScope.watcher(): ChatRunWatcher {
        coEvery { chatRepo.pollRun("c1", any()) } coAnswers {
            polledFrom += secondArg<Int>()
            (pages.removeFirstOrNull() ?: { awaitCancellation() })()
        }
        val errorReporter: ErrorReporter = mockk(relaxed = true)
        return ChatRunWatcher(chatRepo, refresher, ViewedDiaryDay(), errorReporter, backgroundScope, wait = { waits += it }, now = { 0L })
    }

    private fun page(
        vararg events: ChatStreamItem,
        activeRun: ChatRun? = run("running", "c1"),
    ): ChatEventPage {
        val last = events.filterIsInstance<ChatStreamItem.Event>().maxOfOrNull { it.event.seq } ?: 0
        return ChatEventPage(events.toList(), nextAfter = last, lastSeq = last, hasMore = false, activeRun = activeRun)
    }

    private val entriesPlan = ChatRefreshPlan(mapOf(ChatDomain.ENTRIES to ChatChangeScope(dates = setOf("2026-11-18"))))

    @Test
    fun aRunLeftBehindIsPolledForItsChangesUntilItEnds() =
        runTest {
            val watcher = watcher()
            pages += { page(ChatStreamItem.Event(event(7, "tool_finished", partIndex = 1, status = "ok", changes = entries))) }
            pages +=
                {
                    page(
                        ChatStreamItem.Event(
                            event(8, "run_finished", status = "completed", run = run("completed", "c1"), changes = entries),
                        ),
                        activeRun = null,
                    )
                }

            watcher.watch("c1", 6)
            runCurrent()

            assertEquals(listOf(6, 7), polledFrom)
            verify(exactly = 2) { refresher.request(entriesPlan, null) }
            verify { chatRepo.noteActiveRun("c1", null) }
            assertEquals(listOf(ChatRunWatcher.WORKING_MS), waits)
        }

    @Test
    fun aRunWaitingForTheUserIsPolledSlowly() =
        runTest {
            val watcher = watcher()
            pages += { page(activeRun = run("awaiting_confirmation", "c1")) }

            watcher.watch("c1", 6)
            runCurrent()

            assertEquals(listOf(ChatRunWatcher.WAITING_MS), waits)
        }

    @Test
    fun theScreenTakingOverStopsThePoll() =
        runTest {
            val watcher = watcher()
            val gate = CompletableDeferred<ChatEventPage>()
            pages += { gate.await() }

            watcher.watch("c1", 6)
            runCurrent()
            watcher.stop("c1")
            gate.complete(page(ChatStreamItem.Event(event(7, "tool_finished", partIndex = 1, status = "ok", changes = entries))))
            runCurrent()

            verify(exactly = 0) { refresher.request(any(), any()) }
        }

    @Test
    fun aGoneConversationEndsTheWatch() =
        runTest {
            val watcher = watcher()
            pages += { throw ApiException("gone", 404) }

            watcher.watch("c1", 6)
            runCurrent()

            assertEquals(listOf(6), polledFrom)
            assertEquals(emptyList(), waits)
        }

    @Test
    fun aSignOutEndsTheWatch() =
        runTest {
            val watcher = watcher()
            pages += {
                account++
                page()
            }

            watcher.watch("c1", 6)
            runCurrent()

            assertEquals(listOf(6), polledFrom)
            coVerify(exactly = 1) { chatRepo.pollRun(any(), any()) }
        }

    private fun finished(
        seq: Int,
        runId: String = "r1",
        changes: List<ChatChange> = entries,
    ) = ChatStreamItem.Event(
        event(seq, "run_finished", status = "completed", run = run("completed", "c1", id = runId), changes = changes),
    )

    @Test
    fun theRunOfAWaitingMessageIsCoveredToo() =
        runTest {
            val watcher = watcher()
            val goals = listOf(ChatChange(domain = ChatDomain.GOALS))
            val started = run("queued", "c1", id = "r2")
            val coffee = message("q1", "c1", "user", listOf(text("And a coffee")))
            pages += { page(finished(7), activeRun = null) }
            pages += { page(ChatStreamItem.Event(event(8, "message_created", message = coffee, run = started)), activeRun = started) }
            pages += { page(finished(9, "r2", goals), activeRun = null) }

            watcher.watch("c1", 6, setOf("q1"))
            runCurrent()

            assertEquals(listOf(6, 7, 8), polledFrom)
            assertEquals(listOf(ChatRunWatcher.WORKING_MS, ChatRunWatcher.WORKING_MS), waits)
            verify { chatRepo.noteActiveRun("c1", started) }
            verify { refresher.request(entriesPlan, null) }
            verify { refresher.request(ChatRefreshPlan(mapOf(ChatDomain.GOALS to ChatChangeScope.EVERYTHING)), null) }
        }

    @Test
    fun aMessageQueuedWhileTheWatchRunsIsWaitedForUntilItIsRemoved() =
        runTest {
            val watcher = watcher()
            pages += { page(ChatStreamItem.Event(event(7, "message_queued", queued = queued("q1", "c1")))) }
            pages += { page(finished(8), activeRun = null) }
            pages += { page(ChatStreamItem.Event(event(9, "queue_removed", messageId = "q1")), activeRun = null) }

            watcher.watch("c1", 6)
            runCurrent()

            assertEquals(listOf(6, 7, 8), polledFrom)
        }

    @Test
    fun aHeldMessageEndsTheWatch() =
        runTest {
            val watcher = watcher()
            val held = queued("q1", "c1", holdReason = "stopped")
            pages += { page(finished(7), ChatStreamItem.Event(event(8, "message_queued", queued = held)), activeRun = null) }

            watcher.watch("c1", 6, setOf("q1"))
            runCurrent()

            assertEquals(listOf(6), polledFrom)
            assertEquals(emptyList(), waits)
        }
}
