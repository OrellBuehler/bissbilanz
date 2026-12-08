package com.bissbilanz.android.screenshots

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.ui.screens.CustomReferencesEditor
import com.bissbilanz.android.ui.screens.NutrientReferenceRows
import com.bissbilanz.android.ui.screens.ReferenceDraft
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.api.generated.model.Preferences
import com.github.takahirom.roborazzi.captureRoboImage
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [31], application = ScreenshotApp::class, qualifiers = TALL)
class ReferenceValuesScreenshotTest(
    private val theme: String,
) {
    private fun capture(
        name: String,
        padded: Boolean = true,
        content: @Composable ColumnScope.() -> Unit,
    ) {
        captureRoboImage("screens/${name}_$theme.png") {
            BissbilanzTheme(darkTheme = theme == "dark") {
                Column(
                    modifier =
                        Modifier
                            .fillMaxWidth()
                            .background(Ledger.colors.ground)
                            .then(if (padded) Modifier.padding(horizontal = Dimens.ScreenPadding, vertical = 20.dp) else Modifier),
                    content = content,
                )
            }
        }
    }

    private fun preferences(
        set: String,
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
        timeZone = "Europe/Zurich",
        favoriteMealTimeframes = emptyList(),
        activityGoalAdjustment = false,
        activityCreditPercent = 100,
        aiTaskProcessor = Preferences.AiTaskProcessor.assistant,
        aiTaskAutoLog = false,
        nutrientReferenceSet = set,
        customNutrientReferences = custom,
    )

    @Composable
    private fun editor(texts: Map<String, String>) {
        CustomReferencesEditor(
            draft = ReferenceDraft(texts),
            onDraftChange = {},
            saved = null,
            sex = "female",
            onSave = {},
            onClose = {},
        )
    }

    @Test
    fun rows() =
        capture("settings_reference_values") {
            NutrientReferenceRows(preferences("ch"), onSelectSet = {}, onPrepareEditor = {}, onSaveCustom = { true })
            Spacer(Modifier.height(32.dp))
            NutrientReferenceRows(
                preferences("custom", mapOf("vitaminD" to 20.0, "iron" to 16.0, "sodium" to 2000.0)),
                onSelectSet = {},
                onPrepareEditor = {},
                onSaveCustom = { true },
            )
        }

    @Test
    fun editor() =
        capture("settings_custom_references", padded = false) {
            editor(mapOf("vitaminD" to "20", "iron" to "16", "sodium" to "2000", "fiber" to "30"))
        }

    @Test
    @Config(qualifiers = "+de")
    fun invalidGermanEditor() =
        capture("settings_custom_references_invalid_de", padded = false) {
            editor(mapOf("vitaminD" to "20", "iron" to "0"))
        }

    companion object {
        @JvmStatic
        @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
        fun themes() = listOf(arrayOf("light"), arrayOf("dark"))
    }
}
