package com.bissbilanz.android.ui.screens

import android.app.Application
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.navigation.testing.TestNavHostController
import androidx.test.core.app.ApplicationProvider
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.api.generated.model.MaintenanceMeta
import com.bissbilanz.api.generated.model.MaintenanceResult
import com.bissbilanz.model.MaintenanceResponse
import com.bissbilanz.repository.AnalyticsRepository
import io.mockk.coEvery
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

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = MaintenanceScreenTest.TestApp::class)
class MaintenanceScreenTest {
    class TestApp : Application()

    @get:Rule
    val composeTestRule = createComposeRule()

    private val analyticsRepo = mockk<AnalyticsRepository>()

    @Before
    fun setup() {
        startKoin {
            modules(
                module {
                    single { analyticsRepo }
                    single<ErrorReporter> { mockk(relaxed = true) }
                },
            )
        }
    }

    @After
    fun tearDown() = stopKoin()

    private fun response(
        rangeLow: Double?,
        rangeHigh: Double?,
    ) = MaintenanceResponse(
        result =
            MaintenanceResult(
                maintenanceCalories = 2341.0,
                dailyDeficit = 212.0,
                totalEnergyBalance = 5936.0,
                fatMassKg = 0.7,
                muscleMassKg = 0.3,
                fatCalories = 5390.0,
                muscleCalories = 540.0,
                avgDailyCalories = 2129.0,
                weightChangeKg = -1.0,
                days = 28,
                muscleRatio = 0.3,
                rangeLow = rangeLow,
                rangeHigh = rangeHigh,
            ),
        meta =
            MaintenanceMeta(
                weightEntries = 26,
                foodEntryDays = 28,
                totalDays = 29,
                coverage = 28.0 / 29,
                firstWeight = 78.0,
                lastWeight = 77.0,
                startDate = "2026-11-02",
                endDate = "2026-11-30",
            ),
    )

    private fun calculate(
        response: MaintenanceResponse,
        button: String = "Calculate",
    ) {
        coEvery { analyticsRepo.getMaintenance(any(), any(), any()) } returns response
        composeTestRule.setContent {
            BissbilanzTheme { MaintenanceScreen(TestNavHostController(ApplicationProvider.getApplicationContext())) }
        }
        composeTestRule.onNodeWithText(button).performClick()
        composeTestRule.waitForIdle()
    }

    @Test
    fun theLikelyRangeStandsUnderTheEstimate() {
        calculate(response(rangeLow = 2200.0, rangeHigh = 2500.0))

        composeTestRule.onNodeWithText("2341").assertExists()
        composeTestRule.onNodeWithText("Likely between 2200 and 2500").assertExists()
    }

    @Test
    @Config(qualifiers = "de")
    fun theLikelyRangeInGerman() {
        calculate(response(rangeLow = 2200.0, rangeHigh = 2500.0), button = "Berechnen")

        composeTestRule.onNodeWithText("Wahrscheinlich zwischen 2200 und 2500").assertExists()
    }

    @Test
    fun withoutARangeOnlyTheEstimateShows() {
        calculate(response(rangeLow = null, rangeHigh = null))

        composeTestRule.onNodeWithText("2341").assertExists()
        composeTestRule.onNodeWithText("Likely between", substring = true).assertDoesNotExist()
    }
}
