package com.bissbilanz.android.ui.screens

import android.app.Application
import androidx.compose.foundation.layout.Box
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.layout
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.navigation.testing.TestNavHostController
import androidx.test.core.app.ApplicationProvider
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.health.HealthConnectService
import com.bissbilanz.android.health.HealthSyncPreferences
import com.bissbilanz.android.sync.RefreshManager
import com.bissbilanz.android.tips.TipStore
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.android.ui.viewmodels.WeightViewModel
import com.bissbilanz.model.Goals
import com.bissbilanz.model.WeightEntry
import com.bissbilanz.model.WeightTrendEntry
import com.bissbilanz.repository.GoalsRepository
import com.bissbilanz.repository.WeightRepository
import io.mockk.coEvery
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.koin.core.context.startKoin
import org.koin.core.context.stopKoin
import org.koin.core.module.dsl.viewModelOf
import org.koin.dsl.module
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = WeightScreenLoadingTest.TestApp::class, qualifiers = "w411dp-h600dp")
class WeightScreenLoadingTest {
    class TestApp : Application()

    @get:Rule
    val composeTestRule = createComposeRule()

    private val entriesFlow = MutableSharedFlow<List<WeightEntry>>(replay = 1)
    private val goalsFlow = MutableStateFlow<Goals?>(null)
    private val entries =
        (30 downTo 1).map {
            val date = "2024-01-${it.toString().padStart(2, '0')}"
            WeightEntry(id = "weight-$it", userId = "user-1", weightKg = 80.0 - it * 0.1, entryDate = date, notes = null)
        }

    @Before
    fun setup() {
        Dispatchers.setMain(UnconfinedTestDispatcher())
        val trend = entries.reversed().map { WeightTrendEntry(it.entryDate, it.weightKg, it.weightKg) }
        startKoin {
            modules(
                module {
                    single<WeightRepository> {
                        mockk(relaxed = true) {
                            every { entries() } returns entriesFlow
                            coEvery { localTrend(any(), any()) } returns trend
                            coEvery { getTrend(any(), any()) } returns trend
                        }
                    }
                    single<GoalsRepository> { mockk(relaxed = true) { every { goals() } returns goalsFlow } }
                    single<RefreshManager> { mockk(relaxed = true) }
                    single<ErrorReporter> { mockk(relaxed = true) }
                    single { TipStore(ApplicationProvider.getApplicationContext()) }
                    single<HealthConnectService> { mockk(relaxed = true) }
                    single<HealthSyncPreferences> { mockk(relaxed = true) }
                    viewModelOf(::WeightViewModel)
                },
            )
        }
    }

    @After
    fun tearDown() {
        stopKoin()
        Dispatchers.resetMain()
    }

    @Test
    fun entriesReadBetweenCompositionAndLayoutLeaveTheListAtTheHeadline() {
        var pending = true
        composeTestRule.setContent {
            BissbilanzTheme {
                Box(
                    Modifier.layout { measurable, constraints ->
                        if (pending) {
                            pending = false
                            goalsFlow.value = Goals(2000.0, 100.0, 200.0, 70.0, 30.0, targetWeightKg = 75.0)
                            entriesFlow.tryEmit(entries)
                        }
                        val placeable = measurable.measure(constraints)
                        layout(placeable.width, placeable.height) { placeable.place(0, 0) }
                    },
                ) {
                    WeightScreen(navController = TestNavHostController(ApplicationProvider.getApplicationContext()))
                }
            }
        }
        composeTestRule.waitForIdle()

        composeTestRule.onNodeWithContentDescription("Trend: ", substring = true).assertIsDisplayed()
    }
}
