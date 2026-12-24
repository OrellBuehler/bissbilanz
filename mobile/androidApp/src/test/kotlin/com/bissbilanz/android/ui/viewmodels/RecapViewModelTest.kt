package com.bissbilanz.android.ui.viewmodels

import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.recap.RecapHostMessage
import com.bissbilanz.android.tips.TipStore
import com.bissbilanz.android.tips.recapTipId
import com.bissbilanz.recap.RecapLoad
import com.bissbilanz.recap.RecapRepository
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.mockk
import io.mockk.verify
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals

@OptIn(ExperimentalCoroutinesApi::class)
class RecapViewModelTest {
    private val dispatcher = UnconfinedTestDispatcher()
    private val repository = mockk<RecapRepository>(relaxed = true)
    private val tipStore = mockk<TipStore>(relaxed = true)
    private val errorReporter = mockk<ErrorReporter>(relaxed = true)

    @BeforeTest
    fun setup() = Dispatchers.setMain(dispatcher)

    @AfterTest
    fun tearDown() = Dispatchers.resetMain()

    private fun opened(result: RecapLoad): RecapViewModel {
        coEvery { repository.load(2026) } returns result
        return RecapViewModel(repository, tipStore, errorReporter, CoroutineScope(dispatcher)).apply { load(2026) }
    }

    @Test
    fun openingAReviewPutsItsBannerAway() {
        opened(RecapLoad.Ready("{}", preview = false))
        verify(exactly = 1) { tipStore.dismiss(recapTipId(2026)) }
    }

    @Test
    fun aPreviewKeepsTheBannerAndStoresNoShareChoice() {
        opened(RecapLoad.Ready("{}", preview = true)).onMessage(RecapHostMessage.ShareItems(2026, listOf("days")))
        verify(exactly = 0) { tipStore.dismiss(any()) }
        coVerify(exactly = 0) { repository.saveShareItems(any(), any()) }
    }

    @Test
    fun theShareChoiceIsStored() {
        opened(RecapLoad.Ready("{}", preview = false)).onMessage(RecapHostMessage.ShareItems(2026, listOf("days")))
        coVerify(exactly = 1) { repository.saveShareItems(2026, listOf("days")) }
    }

    @Test
    fun aPageThatDidNotLoadCanBeTriedAgain() {
        val viewModel = opened(RecapLoad.Ready("{}", preview = false))
        viewModel.pageFailed("HTTP 502")
        assertEquals(RecapLoad.Failed, viewModel.state.value)
        verify(exactly = 1) { errorReporter.captureException(any()) }

        viewModel.load(2026)
        assertEquals(RecapLoad.Ready("{}", preview = false), viewModel.state.value)
    }
}
