package com.bissbilanz.android.ui.screens

import android.app.Application
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.hasParent
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import com.bissbilanz.analytics.customReferencesPayload
import com.bissbilanz.analytics.referenceValues
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.api.generated.model.Preferences
import com.bissbilanz.api.generated.model.PreferencesUpdate
import kotlinx.coroutines.CompletableDeferred
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = NutrientReferenceRowsTest.TestApp::class)
class NutrientReferenceRowsTest {
    class TestApp : Application()

    @get:Rule
    val composeTestRule = createComposeRule()

    private fun preferences(
        set: String?,
        custom: Map<String, Double>? = null,
    ) = Preferences(
        showChartWidget = true,
        showFavoritesWidget = true,
        showRecipeSuggestionsWidget = true,
        showSupplementsWidget = true,
        showWeightWidget = true,
        showMealBreakdownWidget = true,
        showTopFoodsWidget = true,
        showSleepWidget = true,
        showFastingWidget = true,
        showDayPropertiesWidget = true,
        showWaterWidget = true,
        showActivityWidget = true,
        showNotesWidget = true,
        widgetOrder = emptyList(),
        mealOrder = emptyList(),
        startPage = "dashboard",
        favoriteTapAction = "instant",
        favoriteMealAssignmentMode = "time_based",
        visibleNutrients = emptyList(),
        waterGoalMl = 2000,
        locale = null,
        timeZone = "UTC",
        favoriteMealTimeframes = emptyList(),
        activityGoalAdjustment = false,
        activityCreditPercent = 100,
        aiTaskProcessor = Preferences.AiTaskProcessor.assistant,
        aiTaskAutoLog = false,
        nutrientReferenceSet = set,
        customNutrientReferences = custom,
    )

    private fun showRows(
        prefs: Preferences?,
        picked: MutableList<PreferencesUpdate.NutrientReferenceSet> = mutableListOf(),
        saved: MutableList<Map<String, Double>?> = mutableListOf(),
        prepare: suspend () -> Unit = {},
        saveSucceeds: Boolean = true,
    ): MutableState<Preferences?> {
        val state = mutableStateOf(prefs)
        composeTestRule.setContent {
            BissbilanzTheme {
                NutrientReferenceRows(
                    prefs = state.value,
                    onSelectSet = { picked += it },
                    onPrepareEditor = prepare,
                    onSaveCustom = {
                        saved += listOf(it)
                        saveSucceeds
                    },
                )
            }
        }
        return state
    }

    private fun showEditor(
        sex: String? = null,
        saved: MutableList<Map<String, Double>?>,
        stored: Map<String, Double>? = null,
    ) {
        composeTestRule.setContent {
            BissbilanzTheme {
                var draft by remember { mutableStateOf(ReferenceDraft(emptyMap())) }
                CustomReferencesEditor(
                    draft = draft,
                    onDraftChange = { draft = it },
                    saved = stored,
                    sex = sex,
                    onSave = { saved += listOf(it) },
                    onClose = {},
                )
            }
        }
    }

    private fun field(label: String) = composeTestRule.onNode(hasSetTextAction() and hasParent(hasText(label)))

    @Test
    fun showsTheStoredSetWithTheSwissNoteAndReportsANewPick() {
        val picked = mutableListOf<PreferencesUpdate.NutrientReferenceSet>()
        showRows(preferences("ch"), picked)

        composeTestRule.onNodeWithText("Reference values").assertIsDisplayed()
        composeTestRule.onNodeWithText("The Swiss values are for adults", substring = true).assertIsDisplayed()
        composeTestRule.onNodeWithText("Custom values").assertDoesNotExist()
        composeTestRule.onNodeWithText("Switzerland (FSVO)").performClick()
        composeTestRule.onNodeWithText("Custom").performClick()

        assertEquals(listOf(PreferencesUpdate.NutrientReferenceSet.custom), picked)
    }

    @Test
    fun withoutPreferencesItShowsTheUsValuesAlone() {
        showRows(prefs = null)

        composeTestRule.onNodeWithText("US (DRI)").assertIsDisplayed()
        composeTestRule.onNodeWithText("The Swiss values are for adults", substring = true).assertDoesNotExist()
        composeTestRule.onNodeWithText("Custom values").assertDoesNotExist()
    }

    @Test
    fun aSetThisBuildDoesNotKnowReadsAsUs() {
        showRows(preferences("CH"))

        composeTestRule.onNodeWithText("US (DRI)").assertIsDisplayed()
        composeTestRule.onNodeWithText("The Swiss values are for adults", substring = true).assertDoesNotExist()
    }

    @Test
    fun customCountsTheUsableSavedValuesAndOpensTheEditor() {
        showRows(preferences("custom", mapOf("vitaminD" to 20.0, "iron" to 0.0, "unobtainium" to 5.0)))

        composeTestRule.onNodeWithText("1 of 31").assertIsDisplayed()
        composeTestRule.onNodeWithText("Custom values").performClick()

        composeTestRule.onNodeWithText("Copy from Switzerland").assertExists()
        composeTestRule.waitForIdle()
        field("Vitamin D").assertExists()
    }

    @Test
    fun theEditorOpensOnlyOnceThePreferencesAreLoaded() {
        val loaded = CompletableDeferred<Unit>()
        showRows(preferences("custom"), prepare = { loaded.await() })

        composeTestRule.onNodeWithText("Custom values").performClick()
        composeTestRule.waitForIdle()
        composeTestRule.onNodeWithText("Copy from Switzerland").assertDoesNotExist()

        loaded.complete(Unit)
        composeTestRule.waitForIdle()
        composeTestRule.onNodeWithText("Copy from Switzerland").assertExists()
    }

    @Test
    fun theSheetStartsFromTheSavedValuesAndSavesTheEdit() {
        val saved = mutableListOf<Map<String, Double>?>()
        showRows(preferences("custom", mapOf("vitaminD" to 20.0)), saved = saved)

        composeTestRule.onNodeWithText("Custom values").performClick()
        composeTestRule.waitForIdle()
        field("Iron").performTextInput("16")
        composeTestRule.onNodeWithText("Save").performClick()
        composeTestRule.waitForIdle()

        assertEquals(listOf<Map<String, Double>?>(mapOf("vitaminD" to 20.0, "iron" to 16.0)), saved)
        composeTestRule.onNodeWithText("Copy from Switzerland").assertDoesNotExist()
    }

    @Test
    fun valuesThatArriveBeforeTheFirstEditShowInTheOpenEditor() {
        val saved = mutableListOf<Map<String, Double>?>()
        val prefs = showRows(preferences("custom"), saved = saved)
        composeTestRule.onNodeWithText("Custom values").performClick()
        composeTestRule.waitForIdle()

        prefs.value = preferences("custom", mapOf("vitaminD" to 20.0, "iron" to 16.0))
        composeTestRule.waitForIdle()
        field("Vitamin D").assertTextContains("20")
        field("Zinc").performTextInput("12")
        prefs.value = preferences("custom", mapOf("vitaminD" to 25.0))
        composeTestRule.waitForIdle()
        field("Vitamin D").assertTextContains("20")
        composeTestRule.onNodeWithText("Save").performClick()
        composeTestRule.waitForIdle()

        assertEquals(listOf<Map<String, Double>?>(mapOf("vitaminD" to 20.0, "iron" to 16.0, "zinc" to 12.0)), saved)
    }

    @Test
    fun aFailedSaveKeepsTheSheetOpenWithTheTypedValues() {
        val saved = mutableListOf<Map<String, Double>?>()
        showRows(preferences("custom"), saved = saved, saveSucceeds = false)
        composeTestRule.onNodeWithText("Custom values").performClick()
        composeTestRule.waitForIdle()

        field("Zinc").performTextInput("12")
        composeTestRule.onNodeWithText("Save").performClick()
        composeTestRule.waitForIdle()

        assertEquals(listOf<Map<String, Double>?>(mapOf("zinc" to 12.0)), saved)
        composeTestRule.onNodeWithText("Failed to update preference").assertIsDisplayed()
        field("Zinc").assertTextContains("12")
    }

    @Test
    fun valuesForNutrientsThisBuildDoesNotKnowAreSavedUnchanged() {
        val saved = mutableListOf<Map<String, Double>?>()
        showEditor(saved = saved, stored = mapOf("zzFutureKey" to 3.5, "vitaminD" to 20.0))

        field("Zinc").performTextInput("12")
        composeTestRule.onNodeWithText("1 of 31").assertExists()
        composeTestRule.onNodeWithText("Save").performClick()

        assertEquals(listOf<Map<String, Double>?>(mapOf("zinc" to 12.0, "zzFutureKey" to 3.5)), saved)
    }

    @Test
    fun clearingAllAlsoDropsValuesForUnknownNutrients() {
        val saved = mutableListOf<Map<String, Double>?>()
        showEditor(saved = saved, stored = mapOf("zzFutureKey" to 3.5))

        composeTestRule.onNodeWithText("Clear all").performClick()
        composeTestRule.onNodeWithText("Save").performClick()

        assertNull(saved.single())
    }

    @Test
    fun copyingTheUsValuesSavesNothing() {
        val saved = mutableListOf<Map<String, Double>?>()
        showEditor(sex = null, saved = saved)

        composeTestRule.onNodeWithText("Copy from US").performClick()
        composeTestRule.onNodeWithText("0 of 31").assertExists()
        composeTestRule.onNodeWithText("Save").performClick()

        assertEquals(listOf<Map<String, Double>?>(null), saved)
    }

    @Test
    fun copyingTheSwissValuesSavesOnlyTheValuesThatDifferFromTheUs() {
        val saved = mutableListOf<Map<String, Double>?>()
        showEditor(sex = "female", saved = saved)

        composeTestRule.onNodeWithText("Copy from Switzerland").performClick()
        composeTestRule.onNodeWithText("Save").performClick()

        val payload = saved.single()
        assertEquals(customReferencesPayload(referenceValues("ch", "female"), "female"), payload)
        assertEquals(16.0, payload?.get("iron"))
        assertEquals(2000.0, payload?.get("sodium"))
        assertTrue(payload?.containsKey("vitaminD") == false)
    }

    @Test
    fun typingAValueSavesIt() {
        val saved = mutableListOf<Map<String, Double>?>()
        showEditor(saved = saved)

        field("Vitamin D").performTextInput("20,5")
        composeTestRule.onNodeWithText("1 of 31").assertExists()
        composeTestRule.onNodeWithText("Save").performClick()

        assertEquals(listOf<Map<String, Double>?>(mapOf("vitaminD" to 20.5)), saved)
    }

    @Test
    fun aValueOutOfBoundsDisablesSaveAndExplainsIt() {
        val saved = mutableListOf<Map<String, Double>?>()
        showEditor(saved = saved)
        val liveRegion = SemanticsMatcher.keyIsDefined(SemanticsProperties.LiveRegion)
        composeTestRule.onNode(liveRegion).assertExists()

        field("Vitamin D").performTextInput("0")

        val message = "Vitamin D: enter an amount above 0, up to 1500 µg."
        composeTestRule.onNodeWithText(message).assertIsDisplayed()
        composeTestRule.onNode(liveRegion and hasText(message)).assertExists()
        composeTestRule.onNode(SemanticsMatcher.expectValue(SemanticsProperties.Error, message)).assertExists()
        composeTestRule.onNodeWithText("Save").assertIsNotEnabled()
        composeTestRule.onNodeWithText("Save").performClick()
        assertTrue(saved.isEmpty())
    }

    @Test
    fun aValueThatIsNotANumberIsInvalid() {
        showEditor(saved = mutableListOf())

        field("Vitamin D").performTextInput("abc")

        composeTestRule.onNodeWithText("Vitamin D: enter an amount above 0, up to 1500 µg.").assertIsDisplayed()
        composeTestRule.onNodeWithText("Save").assertIsNotEnabled()
    }

    @Test
    fun clearingAllSavesNoValues() {
        val saved = mutableListOf<Map<String, Double>?>()
        showEditor(sex = "male", saved = saved)

        composeTestRule.onNodeWithText("Copy from Switzerland").performClick()
        composeTestRule.onNodeWithText("Clear all").performClick()
        composeTestRule.onNodeWithText("Save").assertIsEnabled().performClick()

        assertNull(saved.single())
    }

    @Test
    fun fiberExplainsItsEnergyScaledFallback() {
        showEditor(saved = mutableListOf())

        composeTestRule.onNodeWithText("Empty: 14 g per 1000 kcal eaten", substring = true, useUnmergedTree = true).assertExists()
    }
}
