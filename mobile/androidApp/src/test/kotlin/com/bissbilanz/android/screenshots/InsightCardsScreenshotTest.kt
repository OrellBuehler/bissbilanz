package com.bissbilanz.android.screenshots

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import com.bissbilanz.analytics.ConfidenceLevel
import com.bissbilanz.analytics.TDEEResult
import com.bissbilanz.analytics.computeProteinPerDay
import com.bissbilanz.android.ui.components.CaffeineFixtures
import com.bissbilanz.android.ui.components.insights.AdaptiveTDEECard
import com.bissbilanz.android.ui.components.insights.CaffeineSleepCard
import com.bissbilanz.android.ui.components.insights.ProteinPerDayCard
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.github.takahirom.roborazzi.captureRoboImage
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The insight cards with more states than the demo diary shows, one after the other: maintenance
 * calories with a range; protein with a weight, as a rough estimate and without a weight; caffeine
 * with the usual dose, without a bedtime and with a personal cutoff.
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [31], application = ScreenshotApp::class, qualifiers = TALL)
class InsightCardsScreenshotTest(
    private val theme: String,
) {
    private val tdee =
        TDEEResult(
            estimatedTDEE = 2616.0,
            trend = "loss",
            avgIntake = 2278.0,
            weeklyRate = -0.31,
            confidence = ConfidenceLevel.HIGH,
            sampleSize = 28,
            calorieDays = 28,
            spanDays = 28,
            rangeLow = 2450.0,
            rangeHigh = 2750.0,
        )

    private fun protein(
        days: Int,
        weightKg: Double?,
    ) = computeProteinPerDay(
        (1..days).flatMap { day ->
            val date = "2026-11-%02d".format(day)
            listOf(Triple(date, "Breakfast", 9.6), Triple(date, "Lunch", 42.0), Triple(date, "Dinner", 56.0))
        },
        weightKg,
    )

    private fun capture(name: String) =
        captureRoboImage("screens/${name}_$theme.png") {
            BissbilanzTheme(darkTheme = theme == "dark") {
                Column(
                    modifier =
                        Modifier
                            .fillMaxWidth()
                            .background(Ledger.colors.ground)
                            .padding(horizontal = Dimens.ScreenPadding, vertical = Dimens.ScreenPadding),
                    verticalArrangement = Arrangement.spacedBy(Dimens.CardGap),
                ) {
                    AdaptiveTDEECard(tdee, 30)
                    ProteinPerDayCard(protein(days = 30, weightKg = 76.8))
                    ProteinPerDayCard(protein(days = 4, weightKg = 104.0))
                    ProteinPerDayCard(protein(days = 30, weightKg = null))
                    CaffeineSleepCard(CaffeineFixtures.usualDose(), 30)
                    CaffeineSleepCard(CaffeineFixtures.usualDose(bedtime = null), 30)
                    CaffeineSleepCard(CaffeineFixtures.personalCutoff(), 30)
                }
            }
        }

    @Test
    fun cards() = capture("insight_cards")

    @Test
    @Config(qualifiers = "+de")
    fun germanCards() = capture("insight_cards_de")

    companion object {
        @JvmStatic
        @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
        fun themes() = listOf(arrayOf("light"), arrayOf("dark"))
    }
}
