package com.bissbilanz.android.ui.viewmodels

import androidx.lifecycle.SavedStateHandle
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.chat.ChatDataRefresher
import com.bissbilanz.android.chat.ChatOutbox
import com.bissbilanz.android.chat.ChatRunWatcher
import com.bissbilanz.android.chat.ViewedDiaryDay
import com.bissbilanz.android.outbox.OutboxAlerts
import com.bissbilanz.android.outbox.OutboxPhase
import com.bissbilanz.android.outbox.TestOutbox
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.accepted
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.action
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.actionPart
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.detail
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.event
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.listItem
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.message
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.queued
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.run
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.text
import com.bissbilanz.android.ui.viewmodels.ChatTestFixtures.waiting
import com.bissbilanz.api.ApiException
import com.bissbilanz.api.generated.model.ChatActionDecisionResponse
import com.bissbilanz.api.generated.model.ChatCapability
import com.bissbilanz.api.generated.model.ChatChange
import com.bissbilanz.api.generated.model.ChatConversationListItem
import com.bissbilanz.api.generated.model.ChatMessageCreate
import com.bissbilanz.api.generated.model.ChatMessagePart
import com.bissbilanz.api.generated.model.ChatMessageQueuedResponse
import com.bissbilanz.api.generated.model.ChatQueuedMessage
import com.bissbilanz.api.generated.model.ChatRun
import com.bissbilanz.api.generated.model.PreferencesUpdate
import com.bissbilanz.chat.ChatApproval
import com.bissbilanz.chat.ChatChangeScope
import com.bissbilanz.chat.ChatDomain
import com.bissbilanz.chat.ChatFeedItem
import com.bissbilanz.chat.ChatRefreshPlan
import com.bissbilanz.chat.ChatSendProblem
import com.bissbilanz.chat.ChatThread
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.repository.AiTaskRepository
import com.bissbilanz.repository.ChatRepository
import com.bissbilanz.repository.PreferencesRepository
import com.bissbilanz.sync.ConnectivityProvider
import io.mockk.Runs
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.coVerifyOrder
import io.mockk.every
import io.mockk.just
import io.mockk.mockk
import io.mockk.verify
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.setMain
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

@OptIn(ExperimentalCoroutinesApi::class)
class ChatViewModelTest {
    private val testDispatcher = UnconfinedTestDispatcher()
    private val conversations = MutableStateFlow<List<ChatConversationListItem>?>(null)
    private val capability = MutableStateFlow<ChatCapability?>(null)
    private val online = MutableStateFlow(true)
    private val feed = Channel<ChatFeedItem>(Channel.UNLIMITED)
    private val followedFrom = mutableListOf<Int>()
    private val sent = mutableListOf<ChatMessageCreate>()
    private lateinit var chatRepo: ChatRepository
    private lateinit var prefsRepo: PreferencesRepository
    private lateinit var refresher: ChatDataRefresher
    private lateinit var errorReporter: ErrorReporter
    private lateinit var kit: TestOutbox
    private lateinit var outbox: ChatOutbox
    private val watcher: ChatRunWatcher = mockk(relaxed = true)
    private val alerts: OutboxAlerts = mockk(relaxed = true)
    private lateinit var viewModel: ChatViewModel
    private val viewedDay = ViewedDiaryDay()
    private val entries = listOf(ChatChange(domain = ChatDomain.ENTRIES, dates = listOf("2026-11-18")))
    private val entriesPlan = ChatRefreshPlan(mapOf(ChatDomain.ENTRIES to ChatChangeScope(dates = setOf("2026-11-18"))))

    @BeforeTest
    fun setup() {
        Dispatchers.setMain(testDispatcher)
        chatRepo =
            mockk(relaxed = true) {
                every { conversations } returns this@ChatViewModelTest.conversations
                every { follow(any(), any(), any()) } answers {
                    followedFrom += secondArg<() -> Int>().invoke()
                    feed.receiveAsFlow()
                }
            }
        coEvery { chatRepo.refreshConversations() } answers { if (conversations.value == null) conversations.value = emptyList() }
        coEvery { chatRepo.savedThread(any()) } returns null
        acceptSends()
        refresher = mockk(relaxed = true)
        errorReporter = mockk(relaxed = true)
        prefsRepo =
            mockk(relaxed = true) {
                every { chatCapability } returns capability
                every { preferences() } returns flowOf(null)
                every { settleAiUnlock() } just Runs
            }
        val connectivity: ConnectivityProvider = mockk { every { isOnline } returns online }
        val appModeManager: AppModeManager = mockk { every { isLocal } returns false }
        val aiTaskRepo: AiTaskRepository = mockk(relaxed = true)
        coEvery { aiTaskRepo.uploadPhotos(any()) } returns listOf("/uploads/p1.webp")
        kit = TestOutbox(testDispatcher, online, errorReporter, syncFirst = { refresher.flushLocalChanges(it) })
        outbox = ChatOutbox(kit.outbox, chatRepo, aiTaskRepo, watcher, alerts, errorReporter, kit.scope, kit::now)
        kit.outbox.start()
        viewModel =
            ChatViewModel(
                chatRepo,
                prefsRepo,
                outbox,
                watcher,
                refresher,
                viewedDay,
                connectivity,
                appModeManager,
                errorReporter,
                SavedStateHandle(),
            )
    }

    @AfterTest
    fun tearDown() {
        kit.close()
        Dispatchers.resetMain()
    }

    @Test
    fun anApprovalSendsOnlyItsOwnSwitchAndAFailureIsReported() =
        kit.test {
            viewModel.setApproval(ChatApproval.DIARY_DELETES, true)
            testDispatcher.scheduler.advanceUntilIdle()
            coVerify(exactly = 1) { prefsRepo.updatePreferences(PreferencesUpdate(chatAutoApproveDiaryDeletes = true), emptySet()) }

            coEvery { prefsRepo.updatePreferences(any(), any()) } throws IllegalStateException("disk full")
            viewModel.setApproval(ChatApproval.ALL, true)
            testDispatcher.scheduler.advanceUntilIdle()
            verify { errorReporter.captureException(match { it.message == "disk full" }) }
        }

    private fun acceptSends(respond: (String, ChatMessageCreate) -> ChatMessageQueuedResponse = ::accepted) {
        coEvery { chatRepo.send(any(), any()) } answers {
            val request = secondArg<ChatMessageCreate>()
            sent += request
            respond(firstArg(), request)
        }
    }

    private fun failSends(error: () -> Exception) {
        coEvery { chatRepo.send(any(), any()) } answers {
            sent += secondArg<ChatMessageCreate>()
            throw error()
        }
    }

    private var visibleJob: Job? = null

    private fun TestScope.visible() {
        visibleJob = backgroundScope.launch(testDispatcher) { viewModel.whileVisible() }
    }

    private fun TestScope.stopped() {
        visibleJob?.cancel()
        runCurrent()
    }

    private fun TestScope.collectMessages(): MutableList<Int> {
        val messages = mutableListOf<Int>()
        backgroundScope.launch(testDispatcher) { viewModel.messages.collect { messages += it } }
        return messages
    }

    private fun TestScope.emit(item: ChatFeedItem) {
        feed.trySend(item)
        runCurrent()
    }

    private fun openId() = viewModel.state.value.openId!!

    private fun sendText(text: String) {
        viewModel.updateDraft(text)
        viewModel.send()
    }

    private fun TestScope.openWithPendingAction(): String {
        val id = "c1"
        conversations.value = listOf(listItem(id))
        val pending = action(id)
        coEvery { chatRepo.conversation(id) } returns
            detail(
                id,
                listOf(
                    message(
                        ChatTestFixtures.ASSISTANT,
                        id,
                        "assistant",
                        listOf(text("Delete it?"), actionPart(pending)),
                        status = "in_progress",
                    ),
                ),
                lastSeq = 6,
                activeRun = run("awaiting_confirmation", id),
            )
        visible()
        viewModel.open(id)
        runCurrent()
        return id
    }

    @Test
    fun anOpenChatWithAccessNeedsNoAnnouncementOnToday() =
        kit.test {
            visible()
            capability.value = ChatCapability(false, "no_access")
            runCurrent()
            verify(exactly = 0) { prefsRepo.settleAiUnlock() }

            capability.value = ChatCapability(available = true)
            runCurrent()
            verify(exactly = 1) { prefsRepo.settleAiUnlock() }
        }

    @Test
    fun aChatThatIsNotOnScreenKeepsTheAnnouncement() =
        kit.test {
            visible()
            stopped()

            capability.value = ChatCapability(available = true)
            runCurrent()

            verify(exactly = 0) { prefsRepo.settleAiUnlock() }
        }

    @Test
    fun withoutAnyChatTheScreenOpensANewOne() =
        kit.test {
            visible()

            val state = viewModel.state.value
            assertTrue(state.isNew)
            assertEquals(state.openId, state.thread?.conversationId)
        }

    @Test
    fun aMessageIsSentAfterTheQueueIsFlushedAndTheAnswerIsFollowedToItsEnd() =
        kit.test {
            visible()
            val id = openId()
            viewedDay.viewing("2026-11-18")
            viewModel.clientLocale = "de"

            sendText("Log 150 g yogurt")

            coVerifyOrder {
                refresher.flushLocalChanges(any())
                chatRepo.createConversation(id)
                chatRepo.send(id, any())
            }
            val request = sent.single()
            assertEquals("Log 150 g yogurt", request.text)
            assertEquals("2026-11-18", request.context?.date)
            assertEquals("de", request.context?.locale)
            val state = viewModel.state.value
            assertFalse(state.isNew)
            assertEquals(emptyList(), outbox.messages.value)
            assertEquals(listOf(request.id), state.thread?.messages?.map { it.id })
            assertEquals("", viewModel.draftFor(id))
            assertEquals(listOf(0), followedFrom)

            emit(ChatFeedItem.Event(event(2, "run_started", run = run("running", id))))
            emit(ChatFeedItem.Event(event(3, "text_delta", partIndex = 0, text = "Logged.")))
            emit(ChatFeedItem.Event(event(4, "tool_finished", partIndex = 1, status = "ok", changes = entries)))
            verify(exactly = 1) { refresher.request(entriesPlan, "2026-11-18") }

            val goals = ChatChange(domain = ChatDomain.GOALS)
            emit(ChatFeedItem.Event(event(5, "run_finished", status = "completed", run = run("completed", id), changes = entries + goals)))

            verify(exactly = 1) {
                refresher.request(
                    ChatRefreshPlan(
                        mapOf(
                            ChatDomain.ENTRIES to ChatChangeScope(dates = setOf("2026-11-18")),
                            ChatDomain.GOALS to ChatChangeScope.EVERYTHING,
                        ),
                    ),
                    "2026-11-18",
                )
            }
            assertNull(
                viewModel.state.value.thread
                    ?.activeRun,
            )
            assertEquals(
                "Logged.",
                viewModel.state.value.thread
                    ?.messages
                    ?.last()
                    ?.parts
                    ?.first()
                    ?.text,
            )
            verify(exactly = 1) { chatRepo.follow(id, any(), any()) }
        }

    @Test
    fun aLaterWriteToTheSameDayIsRefreshedAgain() =
        kit.test {
            val id = openWithPendingAction()

            emit(ChatFeedItem.Event(event(7, "tool_finished", partIndex = 2, status = "ok", changes = entries)))
            emit(ChatFeedItem.Event(event(8, "tool_finished", partIndex = 3, status = "ok", changes = entries)))
            emit(ChatFeedItem.Event(event(9, "run_finished", status = "completed", run = run("completed", id), changes = entries)))

            verify(exactly = 3) { refresher.request(entriesPlan, any()) }
        }

    @Test
    fun withoutTheServerAMessageWaitsInTheChatAndGoesOutWithItsIdLater() =
        kit.test {
            visible()
            failSends { ApiException("down", 503) }
            sendText("Hello")

            val waiting = outbox.messages.value.single()
            assertEquals(OutboxPhase.WAITING, waiting.phase)
            assertNull(waiting.problem)
            assertTrue(waiting.tried)

            acceptSends()
            advanceTimeBy(5_001)

            assertEquals(2, sent.size)
            assertEquals(sent[0].id, sent[1].id)
            assertEquals(emptyList(), outbox.messages.value)
            assertEquals(
                listOf(sent[0].id),
                viewModel.state.value.thread
                    ?.messages
                    ?.map { it.id },
            )
        }

    @Test
    fun anIdTakenElsewhereIsReplacedByAFreshOne() =
        kit.test {
            visible()
            var first = true
            coEvery { chatRepo.send(any(), any()) } answers {
                val request = secondArg<ChatMessageCreate>()
                sent += request
                if (first) {
                    first = false
                    throw ApiException("conflict", 409, responseBody = """{"error":"Conflict","code":"message_id_conflict"}""")
                }
                accepted(firstArg(), request)
            }

            sendText("Hello")

            assertEquals(2, sent.size)
            assertNotEquals(sent[0].id, sent[1].id)
            assertEquals(emptyList(), outbox.messages.value)
        }

    @Test
    fun aBudgetRefusalShowsItsProblemAndPhotosAreUploadedOnlyOnce() =
        kit.test {
            visible()
            failSends {
                ApiException(
                    "budget",
                    403,
                    responseBody = """{"error":"x","code":"budget_exhausted","capability":{"available":false}}""",
                )
            }
            viewModel.attach(listOf(byteArrayOf(1, 2)))
            sendText("What is this?")
            viewModel.retry(
                outbox.messages.value
                    .single()
                    .id,
            )

            assertEquals(
                ChatSendProblem.BUDGET_EXHAUSTED,
                outbox.messages.value
                    .single()
                    .problem,
            )
            assertEquals(listOf("/uploads/p1.webp"), sent.last().imageFilenames)
            coVerify(exactly = 1) { chatRepo.createConversation(any()) }
        }

    @Test
    fun aRetriedSendWhoseRunAlreadyEndedReadsTheAnswer() =
        kit.test {
            visible()
            val id = openId()
            val changes = listOf(ChatChange(domain = ChatDomain.WEIGHT))
            acceptSends {
                conversation,
                request,
                ->
                accepted(conversation, request).copy(run = run("completed", conversation, changes = changes))
            }
            coEvery { chatRepo.conversation(id) } answers {
                val request = sent.last()
                detail(
                    id,
                    listOf(
                        message(request.id, id, "user", listOf(text(request.text))),
                        message(ChatTestFixtures.ASSISTANT, id, "assistant", listOf(text("Done"))),
                    ),
                    lastSeq = 6,
                )
            }

            sendText("Log 80 kg")

            coVerify { chatRepo.conversation(id) }
            verify { refresher.request(ChatRefreshPlan(mapOf(ChatDomain.WEIGHT to ChatChangeScope.EVERYTHING)), any()) }
            assertEquals(
                "Done",
                viewModel.state.value.thread
                    ?.messages
                    ?.last()
                    ?.parts
                    ?.single()
                    ?.text,
            )
            verify(exactly = 0) { chatRepo.follow(any(), any(), any()) }
        }

    @Test
    fun theSendGoesOnWhileTheScreenIsStopped() =
        kit.test {
            visible()
            val id = openId()
            val gate = CompletableDeferred<Unit>()
            coEvery { chatRepo.send(any(), any()) } coAnswers {
                gate.await()
                val request = secondArg<ChatMessageCreate>()
                sent += request
                accepted(firstArg(), request)
            }

            sendText("Hello")
            stopped()
            gate.complete(Unit)
            runCurrent()

            assertEquals(1, sent.size)
            assertEquals(
                listOf(sent[0].id),
                viewModel.state.value.thread
                    ?.messages
                    ?.map { it.id },
            )
            assertEquals(id, openId())
        }

    @Test
    fun messagesWrittenOfflineWaitInOrderAndGoOutOnceTheConnectionIsBack() =
        kit.test {
            val messages = collectMessages()
            visible()
            val id = openId()
            coEvery { chatRepo.createConversation(id) } answers {
                conversations.value = listOf(listItem(id))
                mockk()
            }
            online.value = false

            sendText("Hello")
            viewModel.attach(listOf(byteArrayOf(1)))
            sendText("And this?")

            assertEquals(listOf(OutboxPhase.WAITING, OutboxPhase.WAITING), outbox.messages.value.map { it.phase })
            assertEquals("", viewModel.draftFor(id))
            assertEquals(emptyList(), viewModel.attachments.value)
            assertEquals(emptyList(), messages)
            assertEquals(emptyList(), sent)

            online.value = true
            runCurrent()

            assertEquals(listOf("Hello", "And this?"), sent.map { it.text })
            assertEquals(listOf(null, listOf("/uploads/p1.webp")), sent.map { it.imageFilenames })
            assertEquals(emptyList(), outbox.messages.value)
            coVerify(exactly = 1) { chatRepo.createConversation(id) }
        }

    @Test
    fun nothingCanBeSentWhileChatIsClosed() =
        kit.test {
            visible()
            capability.value = ChatCapability(false, "no_access")

            sendText("Hello")

            assertFalse(viewModel.canSend("Hello"))
            coVerify(exactly = 0) { chatRepo.send(any(), any()) }
        }

    @Test
    fun approvingResumesTheRun() =
        kit.test {
            val id = openWithPendingAction()
            coEvery { chatRepo.decide("a1", true) } returns ChatActionDecisionResponse(action(id, "approved"), run("queued", id))

            viewModel.approve("a1")

            val thread = viewModel.state.value.thread!!
            assertEquals(
                "approved",
                thread.messages
                    .last()
                    .parts[1]
                    .status,
            )
            assertEquals("queued", thread.activeRun?.status)
            assertEquals(emptySet(), viewModel.state.value.deciding)
        }

    @Test
    fun aSlowApprovalDoesNotRestartARunThatAlreadyEnded() =
        kit.test {
            val id = openWithPendingAction()
            val answer = CompletableDeferred<ChatActionDecisionResponse>()
            coEvery { chatRepo.decide("a1", true) } coAnswers { answer.await() }

            viewModel.approve("a1")
            emit(ChatFeedItem.Event(event(7, "run_finished", status = "completed", run = run("completed", id))))
            answer.complete(ChatActionDecisionResponse(action(id, "approved"), run("queued", id)))
            runCurrent()

            assertNull(
                viewModel.state.value.thread
                    ?.activeRun,
            )
        }

    @Test
    fun rejectingSendsTheRejection() =
        kit.test {
            val id = openWithPendingAction()
            coEvery { chatRepo.decide("a1", false) } returns ChatActionDecisionResponse(action(id, "rejected"), run("queued", id))

            viewModel.reject("a1")

            coVerify { chatRepo.decide("a1", false) }
            assertEquals(
                "rejected",
                viewModel.state.value.thread!!
                    .messages
                    .last()
                    .parts[1]
                    .status,
            )
        }

    @Test
    fun anExpiredConfirmationShowsAsExpiredAndTheChatIsReloaded() =
        kit.test {
            val messages = collectMessages()
            val id = openWithPendingAction()
            val expired = action(id, "expired")
            coEvery { chatRepo.decide("a1", true) } throws
                ApiException("expired", 409, responseBody = """{"error":"x","code":"action_expired","action":${actionJson(id)}}""")
            coEvery { chatRepo.conversation(id) } returns
                detail(
                    id,
                    listOf(message(ChatTestFixtures.ASSISTANT, id, "assistant", listOf(text("Delete it?"), actionPart(expired)))),
                    lastSeq = 9,
                )

            viewModel.approve("a1")

            assertEquals(listOf(R.string.chat_action_expired), messages)
            assertEquals(
                "expired",
                viewModel.state.value.thread!!
                    .messages
                    .last()
                    .parts[1]
                    .status,
            )
            assertNull(
                viewModel.state.value.thread!!
                    .activeRun,
            )
            coVerify(exactly = 2) { chatRepo.conversation(id) }
        }

    private fun actionJson(id: String) =
        """{"id":"a1","conversationId":"$id","runId":"r1","messageId":"m-assistant","toolUseId":"toolu_2","name":"delete_entry",
           "label":"Deleting an entry","status":"expired","preview":{"summary":"Delete yogurt","details":[]},
           "expiresAt":"2026-11-19T21:56:15.139Z","decidedAt":null,"createdAt":"2026-11-19T20:56:14.871Z"}"""

    @Test
    fun stoppingCancelsTheRunAndKeepsFollowingUntilItEnds() =
        kit.test {
            val id = openWithPendingAction()
            emit(ChatFeedItem.Event(event(7, "run_resumed", run = run("running", id))))
            coEvery { chatRepo.cancel(ChatTestFixtures.RUN) } returns run("running", id)

            viewModel.stop()

            coVerify { chatRepo.cancel(ChatTestFixtures.RUN) }
            assertTrue(viewModel.state.value.stopping)
            emit(ChatFeedItem.Event(event(8, "run_finished", status = "cancelled", run = run("cancelled", id))))
            assertFalse(viewModel.state.value.stopping)
            assertNull(
                viewModel.state.value.thread
                    ?.activeRun,
            )
        }

    @Test
    fun aCancelThatEndedTheRunStopsStoppingAndReadsTheAnswerBack() =
        kit.test {
            val id = openWithPendingAction()
            emit(ChatFeedItem.Event(event(7, "run_resumed", run = run("running", id))))
            coEvery { chatRepo.cancel(ChatTestFixtures.RUN) } returns run("cancelled", id, changes = entries)
            coEvery { chatRepo.conversation(id) } returns
                detail(
                    id,
                    listOf(message(ChatTestFixtures.ASSISTANT, id, "assistant", listOf(text("Stopped")), status = "cancelled")),
                    lastSeq = 9,
                )

            viewModel.stop()

            assertFalse(viewModel.state.value.stopping)
            assertNull(
                viewModel.state.value.thread
                    ?.activeRun,
            )
            verify { refresher.request(entriesPlan, any()) }
            coVerify(exactly = 2) { chatRepo.conversation(id) }
        }

    @Test
    fun aConversationWithoutARunIsNotFollowed() =
        kit.test {
            conversations.value = listOf(listItem("c2"))
            coEvery { chatRepo.conversation("c2") } returns detail("c2", emptyList(), lastSeq = 4)
            visible()

            viewModel.open("c2")
            runCurrent()

            coVerify { chatRepo.conversation("c2") }
            verify(exactly = 0) { chatRepo.follow(any(), any(), any()) }
        }

    @Test
    fun aStartAfterAStopReloadsAndFollowsOnFromTheLastSeq() =
        kit.test {
            val id = openWithPendingAction()
            assertEquals(listOf(6), followedFrom)
            emit(ChatFeedItem.Event(event(7, "run_resumed", run = run("running", id))))

            stopped()
            val inProgress =
                message(
                    ChatTestFixtures.ASSISTANT,
                    id,
                    "assistant",
                    listOf(text("Delete it?"), actionPart(action(id, "approved"))),
                    status = "in_progress",
                )
            coEvery { chatRepo.conversation(id) } returns detail(id, listOf(inProgress), lastSeq = 7, activeRun = run("running", id))
            visible()
            runCurrent()

            coVerify(exactly = 2) { chatRepo.conversation(id) }
            assertEquals(listOf(6, 7), followedFrom)
        }

    @Test
    fun aRunThatEndedWhileTheScreenWasStoppedStillRefreshesWhatItChanged() =
        kit.test {
            val id = openWithPendingAction()
            stopped()
            val finished =
                message(
                    ChatTestFixtures.ASSISTANT,
                    id,
                    "assistant",
                    listOf(
                        text("Deleted."),
                        ChatMessagePart(type = "tool", status = "ok", changed = listOf(ChatDomain.ENTRIES), changes = entries),
                    ),
                )
            coEvery { chatRepo.conversation(id) } returns detail(id, listOf(finished), lastSeq = 12)

            visible()
            runCurrent()

            verify { refresher.request(entriesPlan, null) }
            assertNull(
                viewModel.state.value.thread
                    ?.activeRun,
            )
        }

    @Test
    fun anEventThatDoesNotDecodeIsReportedSkippedAndTheChatReloaded() =
        kit.test {
            val id = openWithPendingAction()
            val bad = IllegalArgumentException("bad event")

            emit(ChatFeedItem.Malformed(7, bad))

            verify { errorReporter.captureException(bad) }
            coVerify(exactly = 2) { chatRepo.conversation(id) }
        }

    @Test
    fun aDeletedConversationClosesWithAMessage() =
        kit.test {
            val messages = collectMessages()
            conversations.value = listOf(listItem("c3"))
            coEvery { chatRepo.conversation("c3") } throws ApiException("gone", 404)
            visible()

            viewModel.open("c3")
            runCurrent()

            assertNull(viewModel.state.value.openId)
            assertEquals(listOf(R.string.chat_conversation_gone), messages)
        }

    @Test
    fun photosAreLimitedPerMessage() =
        kit.test {
            visible()

            viewModel.attach(List(7) { byteArrayOf(it.toByte()) })

            assertEquals(ChatViewModel.MAX_PHOTOS_PER_MESSAGE, viewModel.attachments.value.size)
            assertEquals(0, viewModel.photoRoom.value)
        }

    @Test
    fun discardingARefusedMessagePutsItsTextBack() =
        kit.test {
            visible()
            val revision = viewModel.draftRevision.value
            failSends { ApiException("invalid", 400, responseBody = """{"error":"x","code":"invalid_image"}""") }
            sendText("One more")
            val failed = outbox.messages.value.single()
            assertEquals(ChatSendProblem.INVALID_IMAGE, failed.problem)

            viewModel.discard(failed.id)

            assertEquals(emptyList(), outbox.messages.value)
            assertEquals("One more", viewModel.draftFor(openId()))
            assertTrue(viewModel.draftRevision.value > revision)
        }

    @Test
    fun takingBackATriedMessageDropsOneTheServerHas() =
        kit.test {
            visible()
            val id = openId()
            failSends { RuntimeException("timeout") }
            sendText("Log a banana")
            val waiting = outbox.messages.value.single()
            coEvery { chatRepo.conversation(id) } returns
                detail(id, listOf(message(waiting.id, id, "user", listOf(text("Log a banana")))), lastSeq = 3)

            viewModel.editWaiting(waiting.id)

            assertEquals(emptyList(), outbox.messages.value)
            assertEquals("", viewModel.draftFor(id))
            assertEquals(
                listOf(waiting.id),
                viewModel.state.value.thread
                    ?.messages
                    ?.map { it.id },
            )
        }

    @Test
    fun aWaitingMessageTakenBackComesBeforeWhatIsBeingWritten() =
        kit.test {
            visible()
            val id = openId()
            online.value = false
            viewModel.attach(listOf(byteArrayOf(1)))
            sendText("Log a banana")
            viewModel.updateDraft("and a coffee")
            viewModel.attach(listOf(byteArrayOf(2)))

            viewModel.editWaiting(
                outbox.messages.value
                    .single()
                    .id,
            )

            assertEquals(emptyList(), outbox.messages.value)
            assertEquals("Log a banana\nand a coffee", viewModel.draftFor(id))
            assertEquals(listOf(1, 2), attached())
        }

    @Test
    fun aRemovedWaitingMessageIsGoneAndNeverSent() =
        kit.test {
            visible()
            online.value = false
            sendText("Log a banana")

            viewModel.removeWaiting(
                outbox.messages.value
                    .single()
                    .id,
            )
            online.value = true
            runCurrent()

            assertEquals(emptyList(), outbox.messages.value)
            assertEquals("", viewModel.draftFor(openId()))
            assertEquals(emptyList(), sent)
        }

    /** A server that is up but fails five times: nothing but the message can be to blame. */
    private fun TestScope.sendUntilRefused(send: () -> Unit) {
        failSends { RuntimeException("broken answer") }
        send()
        advanceTimeBy(80_000)
        assertEquals(
            OutboxPhase.REFUSED,
            outbox.messages.value
                .single()
                .phase,
        )
    }

    @Test
    fun discardingAfterALostAnswerPutsBackAMessageTheServerLacks() =
        kit.test {
            visible()
            val id = openId()
            sendUntilRefused { sendText("Log a banana") }
            coEvery { chatRepo.conversation(id) } returns detail(id, emptyList(), lastSeq = 0)

            viewModel.discard(
                outbox.messages.value
                    .single()
                    .id,
            )

            assertEquals(emptyList(), outbox.messages.value)
            assertEquals("Log a banana", viewModel.draftFor(id))
        }

    @Test
    fun aDiscardThatCannotCheckTheServerKeepsTheMessage() =
        kit.test {
            val messages = collectMessages()
            visible()
            val id = openId()
            sendUntilRefused { sendText("Log a banana") }
            coEvery { chatRepo.conversation(id) } throws RuntimeException("offline")

            viewModel.discard(
                outbox.messages.value
                    .single()
                    .id,
            )

            assertEquals(1, outbox.messages.value.size)
            assertEquals(listOf(R.string.chat_discard_unverified), messages)
        }

    @Test
    fun aNewChatForAFullOneTakesTheMessageAndItsPhotosAlong() =
        kit.test {
            visible()
            val full = openId()
            failSends { ApiException("too long", 409, responseBody = """{"error":"x","code":"conversation_too_long"}""") }
            viewModel.attach(listOf(byteArrayOf(7)))
            sendText("One more")
            val failed = outbox.messages.value.single()

            viewModel.startNewWith(failed.id)

            val fresh = openId()
            assertNotEquals(full, fresh)
            assertTrue(viewModel.state.value.isNew)
            assertEquals("One more", viewModel.draftFor(fresh))
            assertEquals(
                listOf(7.toByte()),
                viewModel.attachments.value
                    .single()
                    .jpeg
                    .toList(),
            )
            assertEquals(emptyList(), outbox.messages.value)
        }

    @Test
    fun sharedImagesStartANewChatWithThemInTheComposerAndSendNothing() =
        kit.test {
            visible()
            val before = openId()

            viewModel.receiveSharedPhotos(SharedChatPhotos(listOf(byteArrayOf(1), byteArrayOf(2))))

            val fresh = openId()
            assertNotEquals(before, fresh)
            assertTrue(viewModel.state.value.isNew)
            assertEquals("", viewModel.draftFor(fresh))
            assertEquals(
                listOf(listOf<Byte>(1), listOf<Byte>(2)),
                viewModel.attachments.value.map { it.jpeg.toList() },
            )
            assertEquals(ChatViewModel.MAX_PHOTOS_PER_MESSAGE - 2, viewModel.photoRoom.value)
            assertEquals(emptyList(), outbox.messages.value)
            assertEquals(emptyList(), sent)
        }

    @Test
    fun moreSharedImagesThanAMessageTakesKeepTheFirstOnesAndSayso() =
        kit.test {
            visible()
            val messages = collectMessages()

            viewModel.receiveSharedPhotos(SharedChatPhotos((1..7).map { byteArrayOf(it.toByte()) }))
            runCurrent()

            assertEquals(
                (1..ChatViewModel.MAX_PHOTOS_PER_MESSAGE).map { listOf(it.toByte()) },
                viewModel.attachments.value.map { it.jpeg.toList() },
            )
            assertEquals(listOf(R.string.chat_share_too_many), messages)
        }

    @Test
    fun sharedImagesThatWereLeftOutOrUnreadableAreAnnounced() =
        kit.test {
            visible()
            val messages = collectMessages()

            viewModel.receiveSharedPhotos(SharedChatPhotos(listOf(byteArrayOf(1)), unreadable = 2, leftOut = true))
            runCurrent()

            assertEquals(1, viewModel.attachments.value.size)
            assertEquals(listOf(R.string.chat_share_too_many, R.string.chat_share_some_unreadable), messages)
        }

    private fun userPhotos(
        id: String,
        count: Int,
    ) = detail(
        id,
        listOf(message("m1", id, "user", List(count) { ChatMessagePart(type = "image", url = "/uploads/$it.webp") })),
        lastSeq = 1,
    )

    private fun photos(vararg values: Int) = values.map { byteArrayOf(it.toByte()) }

    private fun attached() = viewModel.attachments.value.map { it.jpeg.single().toInt() }

    @Test
    fun sharedImagesWaitForTheUserToPickAChat() =
        kit.test {
            conversations.value = listOf(listItem("c1"))
            visible()

            viewModel.receiveSharedPhotos(SharedChatPhotos(photos(1)))
            assertNull(viewModel.state.value.openId)
            assertEquals(
                1,
                viewModel.sharedPhotos.value
                    ?.photos
                    ?.size,
            )

            viewModel.addSharedPhotosTo(null)
            assertTrue(viewModel.state.value.isNew)
            assertEquals(listOf(1), attached())
            assertNull(viewModel.sharedPhotos.value)
        }

    @Test
    fun dismissedSharedImagesGoNowhere() =
        kit.test {
            conversations.value = listOf(listItem("c1"))
            visible()
            viewModel.receiveSharedPhotos(SharedChatPhotos(photos(1)))

            viewModel.dismissSharedPhotos()

            assertNull(viewModel.sharedPhotos.value)
            assertNull(viewModel.state.value.openId)
            assertEquals(emptyList(), attached())
        }

    @Test
    fun sharedImagesReachAnExistingChatOnceItIsLoaded() =
        kit.test {
            conversations.value = listOf(listItem("c1"))
            val loaded = CompletableDeferred<Unit>()
            coEvery { chatRepo.conversation("c1") } coAnswers {
                loaded.await()
                userPhotos("c1", 2)
            }
            visible()
            viewModel.receiveSharedPhotos(SharedChatPhotos(photos(1, 2)))

            viewModel.addSharedPhotosTo("c1")
            assertEquals("c1", openId())
            assertFalse(viewModel.state.value.isNew)
            assertEquals(emptyList(), attached())

            loaded.complete(Unit)
            runCurrent()
            assertEquals(listOf(1, 2), attached())
            assertEquals(emptyList(), sent)
        }

    @Test
    fun sharedImagesJoinWhatTheOpenChatsComposerHolds() =
        kit.test {
            conversations.value = listOf(listItem("c1"))
            coEvery { chatRepo.conversation("c1") } returns userPhotos("c1", 0)
            visible()
            viewModel.open("c1")
            runCurrent()
            viewModel.updateDraft("And these")
            viewModel.attach(photos(1, 2))
            val messages = collectMessages()

            viewModel.receiveSharedPhotos(SharedChatPhotos(photos(3, 4, 5, 6)))
            viewModel.addSharedPhotosTo("c1")
            runCurrent()

            assertEquals(listOf(1, 2, 3, 4, 5), attached())
            assertEquals("And these", viewModel.draftFor("c1"))
            assertEquals(listOf(R.string.chat_share_too_many), messages)
        }

    @Test
    fun aChatFullOfPhotosTakesNoSharedOnesAndSaysSo() =
        kit.test {
            conversations.value = listOf(listItem("c1"))
            coEvery { chatRepo.conversation("c1") } returns userPhotos("c1", ChatViewModel.MAX_PHOTOS_PER_CONVERSATION)
            visible()
            val messages = collectMessages()

            viewModel.receiveSharedPhotos(SharedChatPhotos(photos(1)))
            viewModel.addSharedPhotosTo("c1")
            runCurrent()

            assertEquals(emptyList(), attached())
            assertEquals(listOf(R.string.chat_share_chat_full), messages)
        }

    @Test
    fun aSuggestionSetsTheDraftButTypingDoesNotRewriteTheField() =
        kit.test {
            visible()
            val revision = viewModel.draftRevision.value

            viewModel.updateDraft("typed")
            assertEquals(revision, viewModel.draftRevision.value)

            viewModel.setDraft("How am I doing today?")
            assertEquals("How am I doing today?", viewModel.draftFor(openId()))
            assertEquals(revision + 1, viewModel.draftRevision.value)
        }

    @Test
    fun leavingTheScreenDuringARunHandsItToTheWatcherAndComingBackTakesItBack() =
        kit.test {
            val id = openWithPendingAction()

            stopped()
            verify { watcher.watch(id, 6) }

            visible()
            runCurrent()
            verify { watcher.stop(id) }
        }

    @Test
    fun openingAnotherChatDuringARunHandsTheRunToTheWatcher() =
        kit.test {
            val id = openWithPendingAction()
            coEvery { chatRepo.conversation("c2") } returns detail("c2", emptyList(), lastSeq = 0)

            viewModel.open("c2")
            runCurrent()

            verify { watcher.watch(id, 6) }
        }

    @Test
    fun aRunlessChatIsNotWatched() =
        kit.test {
            visible()
            stopped()

            verify(exactly = 0) { watcher.watch(any(), any(), any()) }
        }

    @Test
    fun aLateDecisionDoesNotTouchTheChatOpenedMeanwhile() =
        kit.test {
            val id = openWithPendingAction()
            val answer = CompletableDeferred<ChatActionDecisionResponse>()
            coEvery { chatRepo.decide("a1", true) } coAnswers { answer.await() }
            coEvery { chatRepo.conversation("c2") } returns
                detail("c2", listOf(message("m9", "c2", "user", listOf(text("Other")))), lastSeq = 3)

            viewModel.approve("a1")
            viewModel.open("c2")
            runCurrent()
            val other = viewModel.state.value.thread
            answer.complete(ChatActionDecisionResponse(action(id, "approved"), run("queued", id)))
            runCurrent()

            assertEquals(other, viewModel.state.value.thread)
            assertEquals(
                "c2",
                viewModel.state.value.thread
                    ?.conversationId,
            )
        }

    @Test
    fun nothingCanBeSentWhileTheChatIsLoadingOrFailedToLoad() =
        kit.test {
            conversations.value = listOf(listItem("c4"))
            val reply = CompletableDeferred<com.bissbilanz.api.generated.model.ChatConversationDetailResponse>()
            coEvery { chatRepo.conversation("c4") } coAnswers { reply.await() }
            visible()
            viewModel.open("c4")
            runCurrent()

            assertFalse(viewModel.canSend("Hello"))
            reply.completeExceptionally(RuntimeException("offline"))
            runCurrent()
            assertTrue(viewModel.state.value.threadFailed)
            assertFalse(viewModel.canSend("Hello"))
        }

    @Test
    fun aSecondMessageGoesOutAfterTheFirst() =
        kit.test {
            visible()
            val gate = CompletableDeferred<Unit>()
            coEvery { chatRepo.send(any(), any()) } coAnswers {
                gate.await()
                val request = secondArg<ChatMessageCreate>()
                sent += request
                accepted(firstArg(), request)
            }

            sendText("First")
            sendText("Second")
            coVerify(exactly = 1) { chatRepo.send(any(), any()) }
            assertTrue(outbox.messages.value.all { it.sending })
            gate.complete(Unit)
            runCurrent()

            assertEquals(listOf("First", "Second"), sent.map { it.text })
        }

    @Test
    fun aSignOutStopsASendInFlight() =
        kit.test {
            visible()
            val gate = CompletableDeferred<Unit>()
            coEvery { chatRepo.send(any(), any()) } coAnswers {
                gate.await()
                val request = secondArg<ChatMessageCreate>()
                sent += request
                accepted(firstArg(), request)
            }

            sendText("Hello")
            kit.outbox.clear()
            outbox.clear()
            gate.complete(Unit)
            runCurrent()

            assertEquals(emptyList(), sent)
            assertEquals(emptyList(), outbox.messages.value)
        }

    @Test
    fun aSendThatOutlivesAnAccountSwitchIsNotSent() =
        kit.test {
            visible()
            val synced = CompletableDeferred<Unit>()
            coEvery { refresher.flushLocalChanges(any()) } coAnswers { synced.await() }

            sendText("Hello")
            kit.outbox.clear()
            synced.complete(Unit)
            runCurrent()

            coVerify(exactly = 0) { chatRepo.send(any(), any()) }
        }

    private val question = "What is in this bowl?"
    private val prompt = "Please try again."

    private fun TestScope.openFailed(
        status: String = "failed",
        reason: String? = "api_error",
        earlier: Int = 0,
        last: String = question,
    ): String {
        val id = "c1"
        conversations.value = listOf(listItem(id))
        val photo = ChatMessagePart(type = "image", url = "/uploads/bowl.webp")
        val before =
            (1..earlier).flatMap {
                listOf(
                    message("q$it", id, "user", listOf(text("Question $it"))).copy(runId = "e$it"),
                    message("e$it", id, "assistant", listOf(text("Answer $it"))).copy(runId = "e$it"),
                )
            }
        val asked =
            if (last == question) {
                listOf(message("u1", id, "user", listOf(photo, text(question))).copy(runId = "r1"))
            } else {
                listOf(
                    message("u1", id, "user", listOf(photo, text(question))).copy(runId = "r0"),
                    message("a0", id, "assistant", listOf(text("Let me look")), status = "failed").copy(reason = "api_error", runId = "r0"),
                    message("u9", id, "user", listOf(text(last))).copy(runId = "r1"),
                )
            }
        coEvery { chatRepo.conversation(id) } returns
            detail(
                id,
                before + asked +
                    message(ChatTestFixtures.ASSISTANT, id, "assistant", listOf(text("Let me look")), status = status)
                        .copy(reason = reason, runId = "r1"),
                lastSeq = 5,
            )
        acceptSends { conversation, request ->
            val response = accepted(conversation, request)
            response.copy(
                message = response.message?.copy(runId = "r2"),
                run = run("queued", conversation, id = "r2"),
                seq = 6,
            )
        }
        visible()
        viewModel.open(id)
        runCurrent()
        return id
    }

    @Test
    fun tryAgainSendsThePromptAsANewMessageWithoutPhotosAndKeepsTheDraft() =
        kit.test {
            val id = openFailed()
            viewModel.updateDraft("Something else")

            viewModel.retryFailedTurn(prompt)

            val request = sent.single()
            assertEquals(prompt, request.text)
            assertNotEquals("u1", request.id)
            assertNull(request.imageFilenames)
            assertEquals("Something else", viewModel.draftFor(id))
            assertEquals(
                listOf("u1", ChatTestFixtures.ASSISTANT, request.id),
                viewModel.state.value.thread
                    ?.messages
                    ?.map { it.id },
            )
            assertEquals(
                "r2",
                viewModel.state.value.thread
                    ?.activeRun
                    ?.id,
            )
        }

    @Test
    fun anInterruptedAnswerCanBeTriedAgain() =
        kit.test {
            openFailed(status = "interrupted", reason = "server_restart")
            viewModel.retryFailedTurn(prompt)
            assertEquals(listOf(prompt), sent.map { it.text })
        }

    @Test
    fun aRefusedAnswerIsNotSentAgain() =
        kit.test {
            openFailed(reason = "refusal")

            viewModel.retryFailedTurn(prompt)

            coVerify(exactly = 0) { chatRepo.send(any(), any()) }
        }

    @Test
    fun aChatAtItsMessageLimitIsNotTriedAgain() =
        kit.test {
            openFailed(earlier = 39)

            viewModel.retryFailedTurn(prompt)

            coVerify(exactly = 0) { chatRepo.send(any(), any()) }
        }

    @Test
    fun aChatOneMessageBelowItsLimitCanStillBeTriedAgain() =
        kit.test {
            openFailed(earlier = 38)

            viewModel.retryFailedTurn(prompt)

            assertEquals(listOf(prompt), sent.map { it.text })
        }

    @Test
    fun offlineTryAgainWaitsLikeAnyMessageAndIsAskedOnce() =
        kit.test {
            val messages = collectMessages()
            openFailed()
            online.value = false

            viewModel.retryFailedTurn(prompt)
            viewModel.retryFailedTurn(prompt)

            assertEquals(
                OutboxPhase.WAITING,
                outbox.messages.value
                    .single()
                    .phase,
            )
            coVerify(exactly = 0) { chatRepo.send(any(), any()) }
            online.value = true
            runCurrent()

            assertEquals(listOf(prompt), sent.map { it.text })
            assertEquals(emptyList(), messages)
        }

    @Test
    fun aSecondTapWhileTheRetryIsOnItsWaySendsNothingMore() =
        kit.test {
            openFailed()
            val gate = CompletableDeferred<Unit>()
            coEvery { chatRepo.send(any(), any()) } coAnswers {
                gate.await()
                val request = secondArg<ChatMessageCreate>()
                sent += request
                accepted(firstArg(), request).copy(run = run("queued", firstArg(), id = "r2"))
            }

            viewModel.retryFailedTurn(prompt)
            viewModel.retryFailedTurn(prompt)
            gate.complete(Unit)
            runCurrent()

            assertEquals(1, sent.size)
        }

    @Test
    fun aTapWhileTheRetryIsRunningSendsNothingMore() =
        kit.test {
            openFailed()
            viewModel.retryFailedTurn(prompt)
            runCurrent()
            assertEquals(
                "r2",
                viewModel.state.value.thread
                    ?.activeRun
                    ?.id,
            )

            viewModel.retryFailedTurn(prompt)
            runCurrent()

            assertEquals(1, sent.size)
        }

    @Test
    fun nothingIsTriedAgainWhileChatIsClosed() =
        kit.test {
            openFailed()
            capability.value = ChatCapability(false, "no_access")

            viewModel.retryFailedTurn(prompt)

            coVerify(exactly = 0) { chatRepo.send(any(), any()) }
        }

    @Test
    fun aNewChatForAFullChatAfterARetryTakesTheQuestionNotThePrompt() =
        kit.test {
            val full = openFailed(reason = "conversation_too_long", last = prompt)

            viewModel.startNewFromRun("r1")

            val fresh = openId()
            assertNotEquals(full, fresh)
            assertEquals(question, viewModel.draftFor(fresh))
        }

    @Test
    fun aRetryTheFullChatRefusedMovesTheQuestionToTheNewChat() =
        kit.test {
            val full = openFailed()
            failSends { ApiException("too long", 409, responseBody = """{"error":"x","code":"conversation_too_long"}""") }
            viewModel.retryFailedTurn(prompt)
            runCurrent()
            val refused = outbox.messages.value.single()

            viewModel.startNewWith(refused.id)

            val fresh = openId()
            assertNotEquals(full, fresh)
            assertEquals(question, viewModel.draftFor(fresh))
            assertEquals(emptyList(), viewModel.attachments.value)
            assertEquals(emptyList(), outbox.messages.value)
        }

    @Test
    fun discardingARefusedRetryLeavesTheComposerEmpty() =
        kit.test {
            val id = openFailed()
            failSends { ApiException("invalid", 400, responseBody = """{"error":"x","code":"invalid_image"}""") }
            viewModel.retryFailedTurn(prompt)
            runCurrent()
            val refused = outbox.messages.value.single()

            viewModel.discard(refused.id)

            assertEquals(emptyList(), outbox.messages.value)
            assertEquals("", viewModel.draftFor(id))
        }

    @Test
    fun discardingARetryTheServerLacksLeavesTheComposerEmpty() =
        kit.test {
            val id = openFailed()
            sendUntilRefused { viewModel.retryFailedTurn(prompt) }
            val lost = outbox.messages.value.single()
            coEvery { chatRepo.conversation(id) } returns detail(id, emptyList(), lastSeq = 0)

            viewModel.discard(lost.id)
            runCurrent()

            assertEquals(emptyList(), outbox.messages.value)
            assertEquals("", viewModel.draftFor(id))
        }

    private fun TestScope.openQueue(
        queued: List<ChatQueuedMessage> = emptyList(),
        activeRun: ChatRun? = run("running", "c1"),
        photos: Int = 0,
    ): String {
        val id = "c1"
        capability.value = ChatCapability(available = true, queue = true)
        conversations.value = listOf(listItem(id))
        val parts = List(photos) { ChatMessagePart(type = "image", url = "/uploads/m$it.webp") } + text("Log my lunch")
        coEvery { chatRepo.conversation(id) } returns
            detail(id, listOf(message("u1", id, "user", parts)), lastSeq = 6, activeRun = activeRun, queued = queued)
        visible()
        viewModel.open(id)
        runCurrent()
        return id
    }

    private fun queuedNow() =
        viewModel.state.value.thread!!
            .queued

    private fun refused(
        status: Int,
        code: String,
    ) = ApiException(code, status, responseBody = """{"error":"x","code":"$code"}""")

    @Test
    fun onAServerWithTheQueueAMessageSentWhileTheAssistantAnswersWaits() =
        kit.test {
            openQueue()
            acceptSends { conversation, request -> waiting(conversation, request) }

            assertTrue(viewModel.canSend("And a coffee"))
            sendText("And a coffee")

            assertEquals(listOf(sent.single().id), queuedNow().map { it.id })
            val thread = viewModel.state.value.thread!!
            assertEquals(listOf("u1"), thread.messages.map { it.id })
            assertEquals(ChatTestFixtures.RUN, thread.activeRun?.id)
            assertEquals(emptyList(), outbox.messages.value)
        }

    @Test
    fun photosSharedIntoABusyChatGoThereAndWait() =
        kit.test {
            openQueue()
            acceptSends { conversation, request -> waiting(conversation, request) }

            viewModel.receiveSharedPhotos(SharedChatPhotos(listOf(byteArrayOf(1))))
            viewModel.addSharedPhotosTo("c1")
            sendText("What is this?")

            assertEquals(listOf("/uploads/p1.webp"), sent.single().imageFilenames)
            assertEquals(listOf(sent.single().id), queuedNow().map { it.id })
            assertEquals(emptyList(), viewModel.attachments.value)
        }

    @Test
    fun withoutTheQueueNothingCanBeSentWhileTheAssistantAnswers() =
        kit.test {
            openQueue()
            capability.value = ChatCapability(available = true)

            assertFalse(viewModel.canSend("And a coffee"))
        }

    @Test
    fun theEventOfAMessageThatWaitsTakesItOffTheSendingList() =
        kit.test {
            val id = openQueue()
            val gate = CompletableDeferred<Unit>()
            coEvery { chatRepo.send(any(), any()) } coAnswers {
                gate.await()
                waiting(firstArg(), secondArg())
            }
            sendText("And a coffee")
            val sending = outbox.messages.value.single()

            emit(ChatFeedItem.Event(event(7, "message_queued", queued = queued(sending.id, id))))

            assertEquals(emptyList(), outbox.messages.value)
            assertEquals(listOf(sending.id), queuedNow().map { it.id })
            gate.complete(Unit)
        }

    @Test
    fun aWaitingMessageThatStartsBringsItsRunWhileTheChatStaysFollowed() =
        kit.test {
            val id = openQueue(queued = listOf(queued("q1", "c1")))

            emit(ChatFeedItem.Event(event(7, "run_finished", status = "completed", run = run("completed", id))))
            val started = message("q1", id, "user", listOf(text("And a coffee"))).copy(runId = "r2")
            emit(ChatFeedItem.Event(event(8, "message_created", message = started, run = run("queued", id, id = "r2"))))

            assertEquals(emptyList(), queuedNow())
            val run =
                viewModel.state.value.thread
                    ?.activeRun
            assertEquals("r2", run?.id)
            verify { chatRepo.noteActiveRun(id, run) }
            verify(exactly = 1) { chatRepo.follow(id, any(), any()) }
        }

    @Test
    fun theFollowerKnowsWhetherAMessageStillWaitsByItself() =
        kit.test {
            val queueWaits = mutableListOf<() -> Boolean>()
            every { chatRepo.follow(any(), any(), any()) } answers {
                queueWaits += thirdArg<() -> Boolean>()
                feed.receiveAsFlow()
            }
            openQueue(queued = listOf(queued("q1", "c1")), activeRun = null)
            assertTrue(queueWaits.single().invoke())

            emit(ChatFeedItem.Event(event(7, "message_queued", queued = queued("q1", "c1", holdReason = "stopped"))))

            assertFalse(queueWaits.single().invoke())
        }

    @Test
    fun leavingWithAWaitingMessageHandsItToTheWatcher() =
        kit.test {
            val held = queued("q2", "c1", holdReason = "stopped")
            val id = openQueue(queued = listOf(queued("q1", "c1"), held), activeRun = null)

            stopped()

            verify { watcher.watch(id, 6, setOf("q1")) }
        }

    @Test
    fun aHeldMessageAloneIsNeitherFollowedNorWatched() =
        kit.test {
            openQueue(queued = listOf(queued("q1", "c1", holdReason = "stopped")), activeRun = null)

            stopped()

            verify(exactly = 0) { chatRepo.follow(any(), any(), any()) }
            verify(exactly = 0) { watcher.watch(any(), any(), any()) }
        }

    @Test
    fun aMessageAcceptedAfterTheScreenStoppedIsStillWatched() =
        kit.test {
            val id = openQueue(activeRun = null)
            val gate = CompletableDeferred<Unit>()
            coEvery { chatRepo.send(any(), any()) } coAnswers {
                gate.await()
                sent += secondArg<ChatMessageCreate>()
                waiting(firstArg(), secondArg())
            }
            sendText("And a coffee")
            stopped()

            gate.complete(Unit)
            runCurrent()

            verify { watcher.watch(id, 6, setOf(sent.single().id)) }
        }

    @Test
    fun theWaitingMessagesPhotosCountIntoTheConversationsPhotos() =
        kit.test {
            val waiting = List(3) { queued("q$it", "c1", imageUrls = List(5) { photo -> "/uploads/$photo.webp" }) }

            openQueue(queued = waiting, photos = 3)

            assertEquals(2, viewModel.photoRoom.value)
        }

    @Test
    fun tenWaitingMessagesHeldOnesIncludedBlockSending() =
        kit.test {
            openQueue(queued = List(9) { queued("q$it", "c1", holdReason = "stopped".takeIf { _ -> it == 0 }) })
            assertTrue(viewModel.canSend("One more"))

            emit(ChatFeedItem.Event(event(7, "message_queued", queued = queued("q9", "c1"))))

            assertFalse(viewModel.canSend("One more"))
        }

    @Test
    fun aMessageForAFullQueueWaitsHereAndReadsTheQueueAgain() =
        kit.test {
            val id = openQueue()
            failSends { refused(409, "queue_full") }

            sendText("One more")
            runCurrent()

            assertEquals(
                OutboxPhase.WAITING,
                outbox.messages.value
                    .single()
                    .phase,
            )
            coVerify(exactly = 2) { chatRepo.conversation(id) }
        }

    @Test
    fun aMessageAnOlderServerCannotTakeDuringARunGoesOutWhenTheRunEnds() =
        kit.test {
            val id = openQueue()
            failSends { refused(409, "run_active") }
            sendText("And a coffee")
            acceptSends()

            emit(ChatFeedItem.Event(event(7, "run_finished", status = "completed", run = run("completed", id))))

            assertEquals(listOf("And a coffee", "And a coffee"), sent.map { it.text })
            assertEquals(emptyList(), outbox.messages.value)
        }

    private val saved =
        ChatThread("c1", messages = listOf(message("u1", "c1", "user", listOf(text("Log my lunch")))), lastSeq = 4)

    private fun TestScope.openOffline(): String {
        conversations.value = listOf(listItem("c1"))
        coEvery { chatRepo.conversation("c1") } throws ApiException("down", 503)
        coEvery { chatRepo.refreshConversations() } throws ApiException("down", 503)
        visible()
        viewModel.open("c1")
        runCurrent()
        return "c1"
    }

    @Test
    fun withoutTheServerAChatShowsItsCopyAndTakesMessages() =
        kit.test {
            coEvery { chatRepo.savedThread("c1") } returns saved
            failSends { ApiException("down", 503) }
            val id = openOffline()

            val state = viewModel.state.value
            assertEquals(StaleThread.COPY, state.stale)
            assertEquals(saved, state.thread)
            assertFalse(state.threadFailed)
            assertTrue(viewModel.canSend("And a coffee"))
            sendText("And a coffee")
            assertEquals(
                OutboxPhase.WAITING,
                outbox.messages.value
                    .single()
                    .phase,
            )

            coEvery { chatRepo.conversation(id) } returns
                detail(id, listOf(message("u2", id, "user", listOf(text("Newer")))), lastSeq = 9)
            advanceTimeBy(10_001)

            assertNull(viewModel.state.value.stale)
            assertEquals(
                listOf("u2"),
                viewModel.state.value.thread
                    ?.messages
                    ?.map { it.id },
            )
        }

    @Test
    fun aChatWithoutACopySaysSoAndTakesMessagesAllTheSame() =
        kit.test {
            openOffline()

            assertEquals(StaleThread.NO_COPY, viewModel.state.value.stale)
            assertFalse(viewModel.state.value.threadFailed)
            assertTrue(viewModel.canSend("And a coffee"))
        }

    @Test
    fun theCopyShowsWhileTheServerTakesLongAndGivesWayToItsAnswer() =
        kit.test {
            coEvery { chatRepo.savedThread("c1") } returns saved
            conversations.value = listOf(listItem("c1"))
            val answer = CompletableDeferred<Unit>()
            coEvery { chatRepo.conversation("c1") } coAnswers {
                answer.await()
                detail("c1", listOf(message("u2", "c1", "user", listOf(text("Newer")))), lastSeq = 9)
            }
            visible()
            viewModel.open("c1")
            advanceTimeBy(2_999)
            assertNull(viewModel.state.value.thread)

            advanceTimeBy(2)
            assertEquals(StaleThread.COPY, viewModel.state.value.stale)

            answer.complete(Unit)
            runCurrent()
            assertNull(viewModel.state.value.stale)
        }

    @Test
    fun aChatStartedWithoutTheServerIsListedAndCanBeOpenedAgain() =
        kit.test {
            visible()
            val id = openId()
            online.value = false
            sendText("Plan my week")
            viewModel.close()

            val listed = viewModel.conversations.value!!.single()
            assertEquals(id, listed.id)
            assertEquals("Plan my week", listed.title)

            viewModel.open(id)
            assertTrue(viewModel.state.value.isNew)
            assertTrue(viewModel.canSend("And on Monday?"))
            coVerify(exactly = 0) { chatRepo.conversation(any()) }
        }

    @Test
    fun aChatRenamedOrDeletedOfflineShowsItAtOnceAndTellsTheServerLater() =
        kit.test {
            conversations.value = listOf(listItem("c1"), listItem("c2"))
            visible()
            online.value = false

            viewModel.rename("c1", "Lunches")
            viewModel.delete("c2")

            assertEquals(listOf("c1" to "Lunches"), viewModel.conversations.value!!.map { it.id to it.title })
            coVerify(exactly = 0) { chatRepo.rename(any(), any()) }
            online.value = true
            runCurrent()

            coVerify { chatRepo.rename("c1", "Lunches") }
            coVerify { chatRepo.delete("c2") }
        }

    @Test
    fun sendingAHeldMessageAgainPostsItsIdAndTextOnce() =
        kit.test {
            val held = queued("q1", "c1", holdReason = "stopped", imageUrls = listOf("/uploads/p.webp"))
            val id = openQueue(queued = listOf(held), activeRun = null)
            val answer = CompletableDeferred<ChatMessageQueuedResponse>()
            val posted = mutableListOf<ChatMessageCreate>()
            coEvery { chatRepo.queue(id, any()) } coAnswers {
                posted += secondArg<ChatMessageCreate>()
                answer.await()
            }

            viewModel.resendQueued("q1")
            assertEquals(setOf("q1"), viewModel.state.value.resending)
            viewModel.resendQueued("q1")
            answer.complete(ChatMessageQueuedResponse(queued = queued("q1", id), message = null, run = null, seq = null))
            runCurrent()

            assertEquals(listOf(ChatMessageCreate(id = "q1", text = "And a coffee")), posted)
            assertEquals(emptySet(), viewModel.state.value.resending)
            assertEquals(listOf<String?>(null), queuedNow().map { it.holdReason })
            coVerify { refresher.flushLocalChanges(any()) }
            coVerify(exactly = 0) { chatRepo.send(any(), any()) }
        }

    @Test
    fun aHeldMessageSentAgainAfterLeavingItsChatIsStillWatched() =
        kit.test {
            val id = openQueue(queued = listOf(queued("q1", "c1", holdReason = "stopped")), activeRun = null)
            val answer = CompletableDeferred<ChatMessageQueuedResponse>()
            coEvery { chatRepo.queue(id, any()) } coAnswers { answer.await() }
            coEvery { chatRepo.conversation("c2") } returns detail("c2", emptyList(), lastSeq = 0)

            viewModel.resendQueued("q1")
            viewModel.open("c2")
            runCurrent()
            answer.complete(ChatMessageQueuedResponse(queued = queued("q1", id), message = null, run = null, seq = null))
            runCurrent()

            verify { watcher.watch(id, 6, setOf("q1")) }
        }

    @Test
    fun aRefusedSendAgainSaysWhyAndKeepsTheMessage() =
        kit.test {
            val messages = collectMessages()
            val id = openQueue(queued = listOf(queued("q1", "c1", holdReason = "chat_unavailable")), activeRun = null)
            coEvery { chatRepo.queue(id, any()) } throws refused(403, "chat_unavailable")

            viewModel.resendQueued("q1")

            assertEquals(listOf(R.string.chat_problem_unavailable), messages)
            assertEquals(listOf("q1"), queuedNow().map { it.id })
            assertEquals(emptySet(), viewModel.state.value.resending)
        }

    @Test
    fun offlineAWaitingMessageIsNeitherSentAgainNorRemoved() =
        kit.test {
            val messages = collectMessages()
            openQueue(queued = listOf(queued("q1", "c1", holdReason = "stopped")), activeRun = null)
            online.value = false

            viewModel.resendQueued("q1")
            viewModel.removeQueued("q1")

            assertEquals(listOf(R.string.chat_problem_offline, R.string.chat_problem_offline), messages)
            coVerify(exactly = 0) { chatRepo.queue(any(), any()) }
            coVerify(exactly = 0) { chatRepo.removeQueued(any(), any()) }
        }

    @Test
    fun aRemovedMessageIsGoneAndNoLongerFollowed() =
        kit.test {
            val id = openQueue(queued = listOf(queued("q1", "c1")), activeRun = null)

            viewModel.removeQueued("q1")
            stopped()

            coVerify { chatRepo.removeQueued(id, "q1") }
            assertEquals(emptyList(), queuedNow())
            verify(exactly = 0) { watcher.watch(any(), any(), any()) }
        }

    @Test
    fun removingAMessageThatStartedMeanwhileReadsTheChatWithoutAnError() =
        kit.test {
            val messages = collectMessages()
            val id = openQueue(queued = listOf(queued("q1", "c1")))
            coEvery { chatRepo.removeQueued(id, "q1") } throws refused(409, "message_started")
            coEvery { chatRepo.conversation(id) } returns
                detail(id, listOf(message("q1", id, "user", listOf(text("And a coffee")))), lastSeq = 9)

            viewModel.removeQueued("q1")

            assertEquals(emptyList(), messages)
            assertEquals(emptyList(), queuedNow())
            assertEquals(
                listOf("q1"),
                viewModel.state.value.thread
                    ?.messages
                    ?.map { it.id },
            )
        }

    @Test
    fun aHeldMessageOfAFullChatMovesItsTextToANewChat() =
        kit.test {
            val full = openQueue(queued = listOf(queued("q1", "c1", holdReason = "conversation_too_long")), activeRun = null)

            viewModel.startNewFromQueued("q1")

            assertNotEquals(full, openId())
            assertEquals("And a coffee", viewModel.draftFor(openId()))
        }

    @Test
    fun whatEveryRunChangedWhileNothingFollowedIsRefreshed() =
        kit.test {
            val id = openQueue(queued = listOf(queued("q1", "c1")))
            stopped()
            val logged = ChatMessagePart(type = "tool", name = "log_food", label = "Logging food", status = "ok", changes = entries)
            val goals = listOf(ChatChange(domain = ChatDomain.GOALS))
            coEvery { chatRepo.conversation(id) } returns
                detail(
                    id,
                    listOf(
                        message("u1", id, "user", listOf(text("Log my lunch"))),
                        message(ChatTestFixtures.ASSISTANT, id, "assistant", listOf(logged)),
                        message("q1", id, "user", listOf(text("And a coffee"))).copy(runId = "r2"),
                        message("a2", id, "assistant", listOf(logged.copy(changes = goals))).copy(runId = "r2"),
                    ),
                    lastSeq = 20,
                )

            visible()
            runCurrent()

            verify { refresher.request(entriesPlan, any()) }
            verify { refresher.request(ChatRefreshPlan(mapOf(ChatDomain.GOALS to ChatChangeScope.EVERYTHING)), any()) }
        }

    @Test
    fun discardingAMessageThatWaitsOnTheServerAfterAllDoesNotPutItBack() =
        kit.test {
            val id = openQueue()
            sendUntilRefused { sendText("And a coffee") }
            val lost = outbox.messages.value.single()
            coEvery { chatRepo.conversation(id) } returns
                detail(id, emptyList(), lastSeq = 6, activeRun = run("running", id), queued = listOf(queued(lost.id, id)))

            viewModel.discard(lost.id)
            runCurrent()

            assertEquals(emptyList(), outbox.messages.value)
            assertEquals("", viewModel.draftFor(id))
        }
}
