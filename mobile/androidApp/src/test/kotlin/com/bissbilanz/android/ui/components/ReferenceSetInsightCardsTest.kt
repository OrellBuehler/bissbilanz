package com.bissbilanz.android.ui.components

import android.app.Application
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import com.bissbilanz.analytics.ConfidenceLevel
import com.bissbilanz.analytics.NutrientAdequacyItem
import com.bissbilanz.analytics.OmegaDay
import com.bissbilanz.analytics.SodiumCorrelation
import com.bissbilanz.analytics.SodiumWeightResult
import com.bissbilanz.analytics.computeOmegaRatio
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
        custom: Map<String, Double>? = null,
    ) = nutrientReferenceTable(set, custom)
        .filter { it.nutrientKey in setOf("vitaminC", "sodium") }
        .map { NutrientAdequacyItem(it, 0.9, 10) }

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
    fun theAdequacyCardNamesTheCustomSetAndMarksUsFallbacks() {
        composeTestRule.setContent {
            BissbilanzTheme { NutrientAdequacyCard(adequacy("custom", mapOf("vitaminC" to 200.0)), 10, "custom") }
        }

        composeTestRule.onNodeWithText("your own reference values", substring = true).assertExists()
        composeTestRule.onNodeWithText("Sodium US value", useUnmergedTree = true).assertExists()
        composeTestRule.onNodeWithText("Vitamin C", useUnmergedTree = true).assertExists()
    }

    @Test
    fun theAdequacyCardNamesTheSwissSet() {
        composeTestRule.setContent { BissbilanzTheme { NutrientAdequacyCard(adequacy("ch"), 10, "ch") } }

        composeTestRule.onNodeWithText("Swiss reference values (FSVO 2022", substring = true).assertExists()
        composeTestRule.onNodeWithText("Vitamin C", useUnmergedTree = true).assertExists()
        composeTestRule.onNodeWithText("Sodium", useUnmergedTree = true).assertExists()
    }

    @Test
    fun theAdequacyCardAddsNoBasisLineForTheUsSet() {
        composeTestRule.setContent { BissbilanzTheme { NutrientAdequacyCard(adequacy("us"), 10, "us") } }

        composeTestRule.onNodeWithText("reference values", substring = true).assertDoesNotExist()
        composeTestRule.onNodeWithText("US value", substring = true, useUnmergedTree = true).assertDoesNotExist()
        composeTestRule.onNodeWithText("Sodium", useUnmergedTree = true).assertExists()
    }
}
