package com.bissbilanz.android.ui.components

import android.app.Application
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import com.bissbilanz.analytics.ConfidenceLevel
import com.bissbilanz.analytics.NutrientAdequacyItem
import com.bissbilanz.analytics.OmegaDay
import com.bissbilanz.analytics.SodiumCorrelation
import com.bissbilanz.analytics.SodiumWeightResult
import com.bissbilanz.analytics.assessAdequacy
import com.bissbilanz.analytics.computeOmegaRatio
import com.bissbilanz.analytics.lowerBoundVerdict
import com.bissbilanz.analytics.nutrientReferenceTable
import com.bissbilanz.analytics.sodiumCeilingMg
import com.bissbilanz.android.ui.components.insights.NutrientAdequacyCard
import com.bissbilanz.android.ui.components.insights.OmegaRatioCard
import com.bissbilanz.android.ui.components.insights.SodiumWeightCard
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = ReferenceSetInsightCardsTest.TestApp::class)
class ReferenceSetInsightCardsTest {
    class TestApp : Application()

    @get:Rule
    val composeTestRule = createComposeRule()

    private fun sodium(ceilingMg: Double) =
        SodiumWeightResult(
            correlation = SodiumCorrelation(r = 0.4, pValue = 0.04, ciLow = 0.1, ciHigh = 0.7, sampleSize = 20),
            avgSodium = 2200.0,
            highSodiumDays = 6,
            avgWeightDeltaAfterHighSodium = 0.3,
            confidence = ConfidenceLevel.MEDIUM,
            sampleSize = 20,
            ceilingMg = ceilingMg,
        )

    private val omegaDays = List(10) { OmegaDay("2026-11-${10 + it}", omega3 = 1.5, omega6 = 12.0, coverage = 1.0, calories = 2000.0) }

    private fun adequacy(
        set: String,
        intakes: Map<String, Double>,
        sex: String? = null,
        custom: Map<String, Double>? = null,
        days: Map<String, Int> = emptyMap(),
        lowerBounds: Set<String> = emptySet(),
    ) = nutrientReferenceTable(set, custom)
        .filter { it.nutrientKey in intakes }
        .map {
            val intake = intakes.getValue(it.nutrientKey)
            val lowerBound = it.nutrientKey in lowerBounds
            val assessment =
                assessAdequacy(it, intake, sex)
                    .let { full -> if (lowerBound) full.copy(verdict = lowerBoundVerdict(full.verdict, full.type)) else full }
            NutrientAdequacyItem(it, assessment.pct / 100.0, days[it.nutrientKey] ?: 10, intake, assessment, lowerBound)
        }

    private fun showAdequacy(
        set: String,
        intakes: Map<String, Double>,
        sex: String? = null,
        custom: Map<String, Double>? = null,
        days: Map<String, Int> = emptyMap(),
        lowerBounds: Set<String> = emptySet(),
    ) {
        composeTestRule.setContent {
            BissbilanzTheme { NutrientAdequacyCard(adequacy(set, intakes, sex, custom, days, lowerBounds), 10, set, sex) }
        }
    }

    private fun caption(text: String) = composeTestRule.onNodeWithText(text, useUnmergedTree = true)

    @Test
    fun theSodiumCardNamesTheSwissCeiling() {
        composeTestRule.setContent { BissbilanzTheme { SodiumWeightCard(sodium(sodiumCeilingMg("ch")), 30) } }

        composeTestRule.onNodeWithText("Days above 2000 mg").assertExists()
    }

    @Test
    fun theSodiumCardNamesACustomCeiling() {
        composeTestRule.setContent {
            BissbilanzTheme { SodiumWeightCard(sodium(sodiumCeilingMg("custom", mapOf("sodium" to 1850.5))), 30) }
        }

        composeTestRule.onNodeWithText("Days above 1850.5 mg").assertExists()
    }

    @Test
    fun theOmegaCardWordsCustomValuesAsTheUsersOwn() {
        val references = nutrientReferenceTable("custom", mapOf("omega3" to 2.0))
        composeTestRule.setContent {
            BissbilanzTheme { OmegaRatioCard(computeOmegaRatio(omegaDays, "female", references = references), "custom", references) }
        }

        composeTestRule.onNodeWithText("Omega-3 Your value 2 g", useUnmergedTree = true).assertExists()
        composeTestRule.onNodeWithText("Below your value").assertExists()
        composeTestRule.onNodeWithText("Omega-6 AI 12 g", useUnmergedTree = true).assertExists()
        composeTestRule.onNodeWithText("References: your own values", substring = true).assertExists()
    }

    @Test
    fun theOmegaCardNamesTheSwissValues() {
        val references = nutrientReferenceTable("ch")
        composeTestRule.setContent {
            BissbilanzTheme { OmegaRatioCard(computeOmegaRatio(omegaDays, "female", references = references), "ch", references) }
        }

        composeTestRule.onNodeWithText("Swiss reference values, FSVO 2022", substring = true).assertExists()
        composeTestRule.onNodeWithText("Omega-3 AI 1.1 g", useUnmergedTree = true).assertExists()
    }

    @Test
    fun theOmegaCardKeepsTheUsWordingForTheUsSet() {
        val references = nutrientReferenceTable("us")
        composeTestRule.setContent {
            BissbilanzTheme { OmegaRatioCard(computeOmegaRatio(omegaDays, "female", references = references), "us", references) }
        }

        composeTestRule.onNodeWithText("Adequate intakes (AI): US Dietary Reference Intakes 2005.", substring = true).assertExists()
        composeTestRule.onNodeWithText("Omega-3 AI 1.1 g", useUnmergedTree = true).assertExists()
    }

    @Test
    fun theOmegaCardAsksForTheSexWhenOnlyOmega6DependsOnIt() {
        val references = nutrientReferenceTable("custom", mapOf("omega3" to 2.0))
        composeTestRule.setContent {
            BissbilanzTheme { OmegaRatioCard(computeOmegaRatio(omegaDays, null, references = references), "custom", references) }
        }

        composeTestRule.onNodeWithText("Set your biological sex in Settings for sex-specific references.").assertExists()
    }

    @Test
    fun theOmegaCardAsksForNothingWhenNeitherDependsOnTheSex() {
        val references = nutrientReferenceTable("custom", mapOf("omega3" to 2.0, "omega6" to 14.0))
        composeTestRule.setContent {
            BissbilanzTheme { OmegaRatioCard(computeOmegaRatio(omegaDays, null, references = references), "custom", references) }
        }

        composeTestRule.onNodeWithText("Set your biological sex", substring = true).assertDoesNotExist()
    }

    @Test
    fun theAdequacyCardJudgesAgainstTheUsersSex() {
        showAdequacy("ch", mapOf("vitaminC" to 100.0, "sodium" to 2500.0), sex = "female")

        caption("Likely adequate · 100 mg · 10 d").assertExists()
        caption("105%").assertExists()
        caption("Above the 2000 mg limit · 2500 mg · 10 d").assertExists()
        caption("125%").assertExists()
        composeTestRule.onNodeWithText("1/2", substring = true, useUnmergedTree = true).assertExists()
        composeTestRule
            .onNodeWithText(
                "Swiss reference values (FSVO 2022, US values where there is none) for women",
                substring = true,
            ).assertExists()
        composeTestRule.onNodeWithText("Set your biological sex", substring = true).assertDoesNotExist()
    }

    @Test
    fun theAdequacyCardShowsWhatOnlySupplementsBroughtAsALowerBound() {
        showAdequacy(
            "custom",
            mapOf("vitaminC" to 50.0, "vitaminD" to 20.0, "omega3" to 0.7),
            custom = mapOf("vitaminC" to 200.0),
            lowerBounds = setOf("vitaminC", "vitaminD", "omega3"),
        )

        caption("Rest unknown · at least 50 mg · 10 d").assertExists()
        caption("≥ 25%").assertExists()
        caption("Likely adequate · US value · at least 20 µg · 10 d").assertExists()
        caption("Rest unknown · US value · at least 0.7 g · 10 d").assertExists()
        caption("≥ 44%").assertExists()
        composeTestRule.onNodeWithText("Your real intake is at least this much.", substring = true).assertExists()
    }

    @Test
    fun theAdequacyCardSaysWhereTheSwissValuesFallShort() {
        showAdequacy("ch", mapOf("vitaminC" to 85.0), sex = "female")

        caption("Below the recommended intake · 85 mg · 10 d").assertExists()
        composeTestRule.onNodeWithText("0/1", substring = true, useUnmergedTree = true).assertExists()
    }

    @Test
    fun theAdequacyCardJudgesTheUsSetBelowTheEar() {
        showAdequacy("us", mapOf("vitaminC" to 50.0, "vitaminD" to 12.0), sex = "male")

        caption("Likely inadequate (below EAR) · 50 mg · 10 d").assertExists()
        caption("Uncertain (between EAR and RDA) · 12 µg · 10 d").assertExists()
        composeTestRule.onNodeWithText("EAR/RDA/AI references for men", substring = true).assertExists()
        composeTestRule.onNodeWithText("US value", substring = true, useUnmergedTree = true).assertDoesNotExist()
    }

    @Test
    fun withoutASexTheAdequacyCardShowsBothSexesAndAsksForIt() {
        showAdequacy("us", mapOf("vitaminC" to 80.0))

        caption("Depends on sex · 80 mg · 10 d").assertExists()
        caption("89–107%").assertExists()
        composeTestRule.onNodeWithText("EAR/RDA/AI references for both sexes", substring = true).assertExists()
        composeTestRule.onNodeWithText("Set your biological sex in Settings for sex-specific references.").assertExists()
    }

    @Test
    fun theAdequacyCardWordsCustomValuesAsTheUsersOwnAndMarksUsFallbacks() {
        showAdequacy(
            "custom",
            mapOf("vitaminC" to 150.0, "vitaminE" to 20.0, "sodium" to 1800.0),
            sex = "female",
            custom = mapOf("vitaminC" to 200.0, "sodium" to 1500.0),
        )

        caption("Below your value · 150 mg · 10 d").assertExists()
        caption("Above your limit · 1800 mg · 10 d").assertExists()
        caption("Likely adequate · US value · 20 mg · 10 d").assertExists()
        composeTestRule
            .onNodeWithText(
                "your own reference values (US values where you set none) for women",
                substring = true,
            ).assertExists()
    }

    @Test
    fun aSodiumIntakeUnderACustomCeilingIsWithinTheLimit() {
        showAdequacy("custom", mapOf("sodium" to 1200.0), sex = "male", custom = mapOf("sodium" to 1500.0))

        caption("Within your limit · 1200 mg · 10 d").assertExists()
        composeTestRule.onNodeWithText("1/1", substring = true, useUnmergedTree = true).assertExists()
    }

    @Test
    fun nutrientsNothingMeasuredAreListedApart() {
        showAdequacy("us", mapOf("vitaminC" to 100.0, "vitaminE" to 0.0), sex = "female", days = mapOf("vitaminE" to 0))

        composeTestRule.onNodeWithText("1/1", substring = true, useUnmergedTree = true).assertExists()
        composeTestRule.onNodeWithText("Not tracked (1)", substring = true, ignoreCase = true, useUnmergedTree = true).assertExists()
        composeTestRule.onNodeWithText("Vitamin E", useUnmergedTree = true).assertExists()
        composeTestRule.onNodeWithText("they are unknown, not adequate", substring = true).assertExists()
    }
}
