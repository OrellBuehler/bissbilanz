package com.bissbilanz.android.ui.viewmodels

import androidx.lifecycle.SavedStateHandle
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.aitasks.AiTaskOutbox
import com.bissbilanz.android.aitasks.AiTaskReplyAlerts
import com.bissbilanz.android.outbox.OutboxAlerts
import com.bissbilanz.android.outbox.OutboxPhase
import com.bissbilanz.android.outbox.TestOutbox
import com.bissbilanz.api.ApiException
import com.bissbilanz.api.generated.model.AiTask
import com.bissbilanz.api.generated.model.AiTaskClaudeProcessing
import com.bissbilanz.repository.AiTaskRepository
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.sync.ConnectivityProvider
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

@OptIn(ExperimentalCoroutinesApi::class)
class AiTasksViewModelTest {
    private val testDispatcher = UnconfinedTestDispatcher()
    private lateinit var aiTaskRepo: AiTaskRepository
    private lateinit var entryRepo: EntryRepository
    private lateinit var errorReporter: ErrorReporter
    private lateinit var viewModel: AiTasksViewModel
    private val online = MutableStateFlow(true)
    private val tasks = MutableStateFlow<List<AiTask>>(emptyList())
    private val alerts: OutboxAlerts = mockk(relaxed = true)
    private lateinit var kit: TestOutbox
    private lateinit var outbox: AiTaskOutbox

    private val completed =
        AiTask(
            id = "t1",
            userId = "u1",
            status = AiTask.Status.completed,
            description = "2 eggs",
            photoUrl = null,
            photoUrls = emptyList(),
            date = "2026-10-12",
            mealType = "Breakfast",
            eatenAt = null,
            source = "android",
            resultSummary = null,
            createdEntryIds = listOf("i1"),
            completedAt = null,
            dismissedAt = null,
            acknowledgedAt = null,
            processedBy = AiTask.ProcessedBy.assistant,
            processedByKind = "claude",
        )

    @BeforeTest
    fun setup() {
        Dispatchers.setMain(testDispatcher)
        aiTaskRepo =
            mockk(relaxed = true) {
                every { tasks } returns this@AiTasksViewModelTest.tasks
            }
        entryRepo = mockk(relaxed = true)
        errorReporter = mockk(relaxed = true)
        val connectivity: ConnectivityProvider = mockk { every { isOnline } returns online }
        val replyAlerts: AiTaskReplyAlerts = mockk(relaxed = true)
        coEvery { replyAlerts.whileListVisible(any()) } coAnswers { firstArg<suspend () -> Unit>().invoke() }
        kit = TestOutbox(testDispatcher, online, errorReporter)
        outbox = AiTaskOutbox(kit.outbox, aiTaskRepo, entryRepo, replyAlerts, alerts, errorReporter, kit.scope, kit::now)
        kit.outbox.start()
        viewModel = AiTasksViewModel(aiTaskRepo, outbox, errorReporter, connectivity, replyAlerts, SavedStateHandle())
    }

    @AfterTest
    fun tearDown() {
        kit.close()
        Dispatchers.resetMain()
    }

    private fun kotlinx.coroutines.test.TestScope.collectMessages(): MutableList<Int> {
        val messages = mutableListOf<Int>()
        backgroundScope.launch(testDispatcher) { viewModel.messages.collect { messages += it } }
        return messages
    }

    @Test
    fun unreadOutcomesOpenTheDismissedTab() =
        kit.test {
            backgroundScope.launch(testDispatcher) { viewModel.filter.collect {} }
            every { aiTaskRepo.unreadCount() } returns 1

            viewModel.onShown()

            assertEquals(AiTasksViewModel.Filter.DISMISSED, viewModel.filter.value)
        }

    @Test
    fun aTabTheUserChoseIsKeptOverUnreadOutcomes() =
        kit.test {
            backgroundScope.launch(testDispatcher) { viewModel.filter.collect {} }
            every { aiTaskRepo.unreadCount() } returns 1

            viewModel.selectFilter(AiTasksViewModel.Filter.COMPLETED)
            viewModel.onShown()

            assertEquals(AiTasksViewModel.Filter.COMPLETED, viewModel.filter.value)
        }

    @Test
    fun aSuccessfulRefreshClearsTheLoadFailure() =
        kit.test {
            coEvery { aiTaskRepo.refresh() } throws RuntimeException("offline")
            viewModel.onShown()
            assertEquals(true, viewModel.loadFailed.value)

            coEvery { aiTaskRepo.refresh() } returns Unit
            viewModel.refresh()

            assertEquals(false, viewModel.loadFailed.value)
        }

    @Test
    fun aRecreatedScreenDoesNotLoadAgain() =
        kit.test {
            viewModel.onShown()
            assertEquals(false, viewModel.isLoading.value)

            viewModel.onShown()

            assertEquals(false, viewModel.isLoading.value)
            coVerify(exactly = 1) { aiTaskRepo.refresh() }
            coVerify(exactly = 1) { aiTaskRepo.acknowledgeAll() }
        }

    @Test
    fun everyVisitRefreshesAndClearsTheUnreadStateAgain() =
        kit.test {
            viewModel.onShown()
            viewModel.onHidden()

            viewModel.onShown()

            coVerify(exactly = 2) { aiTaskRepo.refresh() }
            coVerify(exactly = 2) { aiTaskRepo.acknowledgeAll() }
        }

    @Test
    fun onlyTheFirstVisitShowsTheSpinner() =
        kit.test {
            val gate = CompletableDeferred<Unit>()
            viewModel.onShown()
            viewModel.onHidden()
            coEvery { aiTaskRepo.refresh() } coAnswers { gate.await() }

            viewModel.onShown()

            assertEquals(false, viewModel.isLoading.value)
            gate.complete(Unit)
        }

    @Test
    fun aFilterPickedForTheUserDoesNotStickToTheNextVisit() =
        kit.test {
            backgroundScope.launch(testDispatcher) { viewModel.filter.collect {} }
            every { aiTaskRepo.unreadCount() } returns 1
            viewModel.onShown()
            assertEquals(AiTasksViewModel.Filter.DISMISSED, viewModel.filter.value)
            viewModel.onHidden()

            every { aiTaskRepo.unreadCount() } returns 0
            viewModel.onShown()

            assertEquals(AiTasksViewModel.Filter.OPEN, viewModel.filter.value)
        }

    @Test
    fun aDismissalOnALaterVisitOpensTheDismissedTabOverAnEarlierChoice() =
        kit.test {
            backgroundScope.launch(testDispatcher) { viewModel.filter.collect {} }
            viewModel.onShown()
            viewModel.selectFilter(AiTasksViewModel.Filter.COMPLETED)
            viewModel.onHidden()

            every { aiTaskRepo.unreadCount() } returns 1
            viewModel.onShown()

            assertEquals(AiTasksViewModel.Filter.DISMISSED, viewModel.filter.value)
        }

    @Test
    fun aTabChosenWhileTheVisitLoadsIsKept() =
        kit.test {
            backgroundScope.launch(testDispatcher) { viewModel.filter.collect {} }
            val gate = CompletableDeferred<Unit>()
            coEvery { aiTaskRepo.refresh() } coAnswers { gate.await() }
            every { aiTaskRepo.unreadCount() } returns 1

            viewModel.onShown()
            viewModel.selectFilter(AiTasksViewModel.Filter.COMPLETED)
            gate.complete(Unit)

            assertEquals(AiTasksViewModel.Filter.COMPLETED, viewModel.filter.value)
        }

    @Test
    fun acceptingLogsAndRefreshesTheEntriesOfTheTaskDate() =
        kit.test {
            val messages = collectMessages()
            coEvery { aiTaskRepo.acceptProposal("t1", listOf("i1"), any()) } returns completed

            viewModel.acceptProposal("t1", listOf("i1"))

            assertEquals(listOf(R.string.ai_tasks_proposal_logged), messages)
            assertNull(viewModel.busyTaskId.value)
            coVerify(exactly = 1) { entryRepo.refresh("2026-10-12") }
            verify(exactly = 0) { errorReporter.captureException(any()) }
        }

    @Test
    fun aConflictShowsTheConflictMessageWithoutReporting() =
        kit.test {
            val messages = collectMessages()
            coEvery { aiTaskRepo.acceptProposal("t1", listOf("i1"), any()) } throws ApiException("conflict", 409)

            viewModel.acceptProposal("t1", listOf("i1"))

            assertEquals(listOf(R.string.ai_tasks_proposal_accept_conflict), messages)
            assertNull(viewModel.busyTaskId.value)
            verify(exactly = 0) { errorReporter.captureException(any()) }
            coVerify(exactly = 0) { entryRepo.refresh(any()) }
        }

    @Test
    fun aMissingTaskShowsTheConflictMessageWithoutReporting() =
        kit.test {
            val messages = collectMessages()
            coEvery { aiTaskRepo.acceptProposal("t1", listOf("i1"), any()) } throws ApiException("gone", 404)

            viewModel.acceptProposal("t1", listOf("i1"))

            assertEquals(listOf(R.string.ai_tasks_proposal_accept_conflict), messages)
            verify(exactly = 0) { errorReporter.captureException(any()) }
        }

    @Test
    fun aRefusalThatIsNoConflictKeepsTheCardAndShowsTheFailureMessage() =
        kit.test {
            val messages = collectMessages()
            coEvery { aiTaskRepo.acceptProposal("t1", listOf("i1"), any()) } throws ApiException("no", 403)

            viewModel.acceptProposal("t1", listOf("i1"))

            assertEquals(listOf(R.string.ai_tasks_proposal_accept_failed), messages)
            assertNull(viewModel.busyTaskId.value)
        }

    private fun collectTasks() {
        kit.scope.launch { viewModel.visibleTasks.collect {} }
        kit.scope.launch { viewModel.changedTaskIds.collect {} }
        kit.scope.launch { viewModel.waitingMeals.collect {} }
        kit.scope.launch { viewModel.filter.collect {} }
    }

    @Test
    fun aProposalLoggedWithoutTheServerShowsAsDoneAndReachesItLater() =
        kit.test {
            val messages = collectMessages()
            collectTasks()
            val proposal = claudeTask("proposed")
            tasks.value = listOf(proposal)
            coEvery { aiTaskRepo.acceptProposal("t1", listOf("i1"), any()) } returns completed
            online.value = false

            viewModel.acceptProposal("t1", listOf("i1"))

            assertEquals(listOf(R.string.outbox_change_kept), messages)
            assertNull(viewModel.busyTaskId.value)
            assertEquals(emptyList(), viewModel.visibleTasks.value)
            assertEquals(setOf("t1"), viewModel.changedTaskIds.value)
            viewModel.selectFilter(AiTasksViewModel.Filter.COMPLETED)
            assertEquals(listOf("t1"), viewModel.visibleTasks.value.map { it.id })

            online.value = true

            coVerify(exactly = 1) { aiTaskRepo.acceptProposal("t1", listOf("i1"), any()) }
            coVerify(exactly = 1) { entryRepo.refresh("2026-10-12") }
            assertEquals(emptySet(), viewModel.changedTaskIds.value)
        }

    @Test
    fun aTaskDeletedOfflineIsGoneAtOnceAndComesBackOnlyIfTheServerRefuses() =
        kit.test {
            collectTasks()
            tasks.value = listOf(claudeTask("idle"))
            online.value = false
            viewModel.delete("t1")
            assertEquals(emptyList(), viewModel.visibleTasks.value)

            coEvery { aiTaskRepo.delete("t1", any()) } throws ApiException("conflict", 409)
            online.value = true

            assertEquals(listOf("t1"), viewModel.visibleTasks.value.map { it.id })
            verify(exactly = 1) { alerts.taskChangeRefused() }
        }

    @Test
    fun aMealThatWaitsShowsOnTheOpenTabUntilItIsSent() =
        kit.test {
            collectTasks()
            online.value = false
            outbox.sendMeal("2026-10-12", "Pasta", "Lunch", null, listOf(byteArrayOf(1)))

            val meal = viewModel.waitingMeals.value.single()
            assertEquals("Pasta", meal.description)
            assertEquals(OutboxPhase.WAITING, meal.phase)
            assertEquals(1, meal.photos.size)
            viewModel.selectFilter(AiTasksViewModel.Filter.DISMISSED)
            assertEquals(emptyList(), viewModel.waitingMeals.value)
            viewModel.selectFilter(AiTasksViewModel.Filter.OPEN)

            viewModel.discardMeal(meal.id)

            assertEquals(emptyList(), viewModel.waitingMeals.value)
        }

    @Test
    fun withoutTheServerTheListOfTheLastTimeShowsUntilItAnswers() =
        kit.test {
            coEvery { aiTaskRepo.showSaved() } answers { tasks.value = listOf(claudeTask("idle")) }
            coEvery { aiTaskRepo.refresh() } throws ApiException("down", 503)

            viewModel.onShown()

            assertEquals(true, viewModel.showsCopy.value)
            assertEquals(false, viewModel.loadFailed.value)
            assertEquals(false, viewModel.isLoading.value)
            verify(exactly = 0) { errorReporter.captureException(any()) }
            backgroundScope.launch(testDispatcher) { viewModel.whileScreenVisible() }
            coEvery { aiTaskRepo.refresh() } returns Unit
            advanceTimeBy(10_001)

            assertEquals(false, viewModel.showsCopy.value)
        }

    @Test
    fun withoutTheServerAndWithNothingKeptTheListSaysItFailed() =
        kit.test {
            coEvery { aiTaskRepo.refresh() } throws ApiException("down", 503)

            viewModel.onShown()

            assertEquals(false, viewModel.showsCopy.value)
            assertEquals(true, viewModel.loadFailed.value)
        }

    @Test
    fun aLostAnswerToAnAcceptKeepsItForLater() =
        kit.test {
            val messages = collectMessages()
            coEvery { aiTaskRepo.acceptProposal("t1", listOf("i1"), any()) } throws java.io.IOException("offline")

            viewModel.acceptProposal("t1", listOf("i1"))

            assertEquals(listOf(R.string.outbox_change_kept), messages)
            assertNull(viewModel.busyTaskId.value)
            verify(exactly = 0) { errorReporter.captureException(any()) }
        }

    @Test
    fun aRejectedAcceptIsTreatedLikeAConflict() =
        kit.test {
            val messages = collectMessages()
            coEvery { aiTaskRepo.acceptProposal("t1", listOf("i1"), any()) } throws ApiException("stale ids", 400)

            viewModel.acceptProposal("t1", listOf("i1"))

            assertEquals(listOf(R.string.ai_tasks_proposal_accept_conflict), messages)
            verify(exactly = 0) { errorReporter.captureException(any()) }
            assertNull(viewModel.busyTaskId.value)
        }

    @Test
    fun theBusyStateBlocksASecondRequestAndClearsAfterwards() =
        kit.test {
            val gate = CompletableDeferred<AiTask>()
            coEvery { aiTaskRepo.acceptProposal("t1", listOf("i1"), any()) } coAnswers { gate.await() }

            viewModel.acceptProposal("t1", listOf("i1"))
            assertEquals("t1", viewModel.busyTaskId.value)
            viewModel.acceptProposal("t1", listOf("i1"))
            viewModel.discardProposal("t1")
            gate.complete(completed)

            assertNull(viewModel.busyTaskId.value)
            coVerify(exactly = 1) { aiTaskRepo.acceptProposal("t1", listOf("i1"), any()) }
            coVerify(exactly = 0) { aiTaskRepo.dismiss(any(), any()) }
        }

    @Test
    fun theBusyStateIsClearedBeforeTheEntriesAreRefreshed() =
        kit.test {
            val gate = CompletableDeferred<Unit>()
            coEvery { aiTaskRepo.acceptProposal("t1", listOf("i1"), any()) } returns completed
            coEvery { entryRepo.refresh("2026-10-12") } coAnswers { gate.await() }

            viewModel.acceptProposal("t1", listOf("i1"))

            assertNull(viewModel.busyTaskId.value)
            gate.complete(Unit)
        }

    @Test
    fun aFailedEntryRefreshIsReportedButNotShownAsAFailure() =
        kit.test {
            val messages = collectMessages()
            coEvery { aiTaskRepo.acceptProposal("t1", listOf("i1"), any()) } returns completed
            coEvery { entryRepo.refresh("2026-10-12") } throws RuntimeException("offline")

            viewModel.acceptProposal("t1", listOf("i1"))

            assertEquals(listOf(R.string.ai_tasks_proposal_logged), messages)
            verify(exactly = 1) { errorReporter.captureException(any()) }
        }

    @Test
    fun discardingDismissesTheTask() =
        kit.test {
            val messages = collectMessages()
            coEvery { aiTaskRepo.dismiss("t1", any()) } returns completed

            viewModel.discardProposal("t1")

            assertEquals(emptyList(), messages)
            assertNull(viewModel.busyTaskId.value)
            coVerify(exactly = 1) { aiTaskRepo.dismiss("t1", any()) }
        }

    @Test
    fun discardingAGoneProposalRefreshesTheListAndExplainsWithoutReporting() =
        kit.test {
            val messages = collectMessages()
            coEvery { aiTaskRepo.dismiss("t1", any()) } throws ApiException("conflict", 409)

            viewModel.discardProposal("t1")

            assertEquals(listOf(R.string.ai_tasks_proposal_accept_conflict), messages)
            coVerify(exactly = 1) { aiTaskRepo.refresh() }
            verify(exactly = 0) { errorReporter.captureException(any()) }
            assertNull(viewModel.busyTaskId.value)
        }

    @Test
    fun aMissingTaskOnDiscardIsTreatedLikeAConflict() =
        kit.test {
            val messages = collectMessages()
            coEvery { aiTaskRepo.dismiss("t1", any()) } throws ApiException("gone", 404)

            viewModel.discardProposal("t1")

            assertEquals(listOf(R.string.ai_tasks_proposal_accept_conflict), messages)
            verify(exactly = 0) { errorReporter.captureException(any()) }
        }

    @Test
    fun aDiscardTheServerCannotHandleIsReportedOnceAndTriedAgain() =
        kit.test {
            val messages = collectMessages()
            coEvery { aiTaskRepo.dismiss("t1", any()) } throws ApiException("boom", 500) andThen completed

            viewModel.discardProposal("t1")

            assertEquals(listOf(R.string.outbox_change_kept), messages)
            verify(exactly = 1) { errorReporter.captureException(any()) }
            assertNull(viewModel.busyTaskId.value)
            advanceTimeBy(5_001)
            coVerify(exactly = 2) { aiTaskRepo.dismiss("t1", any()) }
        }

    private fun claudeTask(state: String) =
        completed.copy(
            status = AiTask.Status.pending,
            processedBy = null,
            processedByKind = null,
            claudeProcessing = AiTaskClaudeProcessing(state = state, proposal = null),
        )

    @Test
    fun pollingRefreshesEveryTenSecondsWhileClaudeIsWorkingAndStopsAfterwards() =
        kit.test {
            val tasks = MutableStateFlow(listOf(claudeTask("running")))
            every { aiTaskRepo.tasks } returns tasks
            backgroundScope.launch(testDispatcher) { viewModel.pollWhileClaudeWorks() }

            advanceTimeBy(AiTasksViewModel.POLL_INTERVAL_MS - 1)
            coVerify(exactly = 0) { aiTaskRepo.refresh() }
            advanceTimeBy(2)
            coVerify(exactly = 1) { aiTaskRepo.refresh() }
            advanceTimeBy(AiTasksViewModel.POLL_INTERVAL_MS)
            coVerify(exactly = 2) { aiTaskRepo.refresh() }

            tasks.value = listOf(claudeTask("proposed"))
            advanceTimeBy(AiTasksViewModel.POLL_INTERVAL_MS * 3)
            coVerify(exactly = 2) { aiTaskRepo.refresh() }
        }

    @Test
    fun pollingNeverStartsWithoutActiveClaudeWork() =
        kit.test {
            every { aiTaskRepo.tasks } returns MutableStateFlow(listOf(claudeTask("blocked"), completed))
            backgroundScope.launch(testDispatcher) { viewModel.pollWhileClaudeWorks() }

            advanceTimeBy(AiTasksViewModel.POLL_INTERVAL_MS * 3)

            coVerify(exactly = 0) { aiTaskRepo.refresh() }
        }

    @Test
    fun aFailedPollIsRetriedOnTheNextTickWithoutAnotherReport() =
        kit.test {
            every { aiTaskRepo.tasks } returns MutableStateFlow(listOf(claudeTask("queued")))
            coEvery { aiTaskRepo.refresh() } throws RuntimeException("offline")
            backgroundScope.launch(testDispatcher) { viewModel.pollWhileClaudeWorks() }

            advanceTimeBy(AiTasksViewModel.POLL_INTERVAL_MS * 2 + 1)

            coVerify(exactly = 2) { aiTaskRepo.refresh() }
            verify(exactly = 0) { errorReporter.captureException(any()) }
        }
}
