package com.bissbilanz.android.util

import com.bissbilanz.api.generated.model.Preferences
import com.bissbilanz.api.generated.model.PreferencesUpdate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class DashboardSectionTest {
    private fun preferences(
        widgetOrder: List<String> = DEFAULT_DASHBOARD_WIDGET_ORDER,
        showFastingWidget: Boolean = true,
        showDayPropertiesWidget: Boolean = true,
        showWaterWidget: Boolean = true,
        showActivityWidget: Boolean = true,
        showNotesWidget: Boolean = true,
        showChartWidget: Boolean = true,
        showFavoritesWidget: Boolean = true,
        showRecipeSuggestionsWidget: Boolean = true,
        showSupplementsWidget: Boolean = true,
        showWeightWidget: Boolean = true,
        showMealBreakdownWidget: Boolean = true,
        showTopFoodsWidget: Boolean = true,
        showSleepWidget: Boolean = true,
        trainingEnabled: Boolean? = null,
        showTrainingWidget: Boolean? = null,
    ) = Preferences(
        showChartWidget = showChartWidget,
        showFavoritesWidget = showFavoritesWidget,
        showRecipeSuggestionsWidget = showRecipeSuggestionsWidget,
        showSupplementsWidget = showSupplementsWidget,
        showWeightWidget = showWeightWidget,
        showMealBreakdownWidget = showMealBreakdownWidget,
        showTopFoodsWidget = showTopFoodsWidget,
        showSleepWidget = showSleepWidget,
        showFastingWidget = showFastingWidget,
        showDayPropertiesWidget = showDayPropertiesWidget,
        showWaterWidget = showWaterWidget,
        showActivityWidget = showActivityWidget,
        showNotesWidget = showNotesWidget,
        widgetOrder = widgetOrder,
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
        trainingEnabled = trainingEnabled,
        showTrainingWidget = showTrainingWidget,
    )

    @Test
    fun fromKeyIgnoresSummaryStreaksAndUnknownKeys() {
        assertEquals(null, DashboardSection.fromKey("summary"))
        assertEquals(null, DashboardSection.fromKey("streaks"))
        assertEquals(null, DashboardSection.fromKey("bogus"))
        assertEquals(DashboardSection.CHART, DashboardSection.fromKey("chart"))
    }

    @Test
    fun resolveDashboardSectionsFollowsTheStoredOrderAndVisibility() {
        val prefs =
            preferences(
                widgetOrder =
                    listOf(
                        "daylog",
                        "chart",
                        "fasting",
                        "summary",
                        "weight",
                        "sleep",
                        "streaks",
                        "top-foods",
                        "meal-breakdown",
                        "supplements",
                        "favorites",
                        "recipe-suggestions",
                        "water",
                        "day-properties",
                        "activity",
                        "notes",
                    ),
                showFastingWidget = false,
                showSleepWidget = false,
            )

        assertEquals(
            listOf(
                DashboardSection.DAYLOG,
                DashboardSection.CHART,
                DashboardSection.WEIGHT,
                DashboardSection.TOP_FOODS,
                DashboardSection.MEAL_BREAKDOWN,
                DashboardSection.SUPPLEMENTS,
                DashboardSection.FAVORITES,
                DashboardSection.RECIPE_SUGGESTIONS,
                DashboardSection.WATER,
                DashboardSection.ACTIVITY,
                DashboardSection.NOTES,
            ),
            resolveDashboardSections(prefs.widgetOrder, prefs),
        )
    }

    @Test
    fun resolveDashboardSectionsHidesEverythingButDaylogWhenPrefsAreNull() {
        assertEquals(listOf(DashboardSection.DAYLOG), resolveDashboardSections(null, null))
    }

    @Test
    fun dashboardSectionOrderAppendsSectionsMissingFromAStaleStoredOrder() {
        val order = dashboardSectionOrder(listOf("daylog", "chart"), training = true)

        assertEquals(DashboardSection.entries.size, order.size)
        assertEquals(DashboardSection.DAYLOG, order[0])
        assertEquals(DashboardSection.CHART, order[1])
    }

    @Test
    fun dashboardSectionOrderUsesTheServerDefaultWhenEmptyOrNull() {
        val expected =
            listOf(
                DashboardSection.FASTING,
                DashboardSection.WATER,
                DashboardSection.ACTIVITY,
                DashboardSection.NOTES,
                DashboardSection.CHART,
                DashboardSection.FAVORITES,
                DashboardSection.RECIPE_SUGGESTIONS,
                DashboardSection.SUPPLEMENTS,
                DashboardSection.WEIGHT,
                DashboardSection.MEAL_BREAKDOWN,
                DashboardSection.TOP_FOODS,
                DashboardSection.SLEEP,
                DashboardSection.DAYLOG,
            )

        assertEquals(expected, dashboardSectionOrder(emptyList(), training = false))
        assertEquals(expected, dashboardSectionOrder(null, training = false))
    }

    @Test
    fun dashboardSectionOrderInsertsMissingSplitSectionsAtTheDayPropertiesPosition() {
        val order = dashboardSectionOrder(listOf("fasting", "day-properties", "chart", "summary", "daylog"), training = false)

        assertEquals(
            listOf(
                DashboardSection.FASTING,
                DashboardSection.WATER,
                DashboardSection.ACTIVITY,
                DashboardSection.NOTES,
                DashboardSection.CHART,
                DashboardSection.DAYLOG,
            ),
            order.take(6),
        )
        assertEquals(DashboardSection.entries.size - 1, order.size)
    }

    @Test
    fun dashboardSectionOrderOnlyInsertsTheSplitSectionsThatAreMissing() {
        val order = dashboardSectionOrder(listOf("chart", "notes", "day-properties", "daylog"), training = false)

        assertEquals(
            listOf(
                DashboardSection.CHART,
                DashboardSection.NOTES,
                DashboardSection.WATER,
                DashboardSection.ACTIVITY,
                DashboardSection.DAYLOG,
            ),
            order.take(5),
        )
    }

    @Test
    fun applyDashboardReorderPreservesTheDayPropertiesPlaceholder() {
        val original = listOf("fasting", "water", "activity", "notes", "day-properties", "chart", "daylog")
        val newVisibleOrder =
            listOf(
                DashboardSection.NOTES,
                DashboardSection.CHART,
                DashboardSection.ACTIVITY,
                DashboardSection.WATER,
                DashboardSection.FASTING,
                DashboardSection.DAYLOG,
            )

        val result = applyDashboardReorder(original, newVisibleOrder)

        assertEquals(
            listOf(
                PreferencesUpdate.WidgetOrder.notes,
                PreferencesUpdate.WidgetOrder.chart,
                PreferencesUpdate.WidgetOrder.activity,
                PreferencesUpdate.WidgetOrder.water,
                PreferencesUpdate.WidgetOrder.dayMinusProperties,
                PreferencesUpdate.WidgetOrder.fasting,
                PreferencesUpdate.WidgetOrder.daylog,
            ),
            result,
        )
    }

    @Test
    fun visibilityUpdateSetsTheSplitFieldsIndependently() {
        assertEquals(PreferencesUpdate(showWaterWidget = false), DashboardSection.WATER.visibilityUpdate(false))
        assertEquals(PreferencesUpdate(showActivityWidget = true), DashboardSection.ACTIVITY.visibilityUpdate(true))
        assertEquals(PreferencesUpdate(showNotesWidget = false), DashboardSection.NOTES.visibilityUpdate(false))
    }

    @Test
    fun visibilityFollowsTheSplitFlagsNotTheLegacyOne() {
        val prefs = preferences(showDayPropertiesWidget = true, showWaterWidget = false, showNotesWidget = false)

        assertEquals(false, DashboardSection.WATER.isVisible(prefs))
        assertEquals(true, DashboardSection.ACTIVITY.isVisible(prefs))
        assertEquals(false, DashboardSection.NOTES.isVisible(prefs))
    }

    @Test
    fun visibilityUpdateIsNullForDaylogAndSetsTheRightFieldOtherwise() {
        assertNull(DashboardSection.DAYLOG.visibilityUpdate(true))
        assertEquals(PreferencesUpdate(showSleepWidget = false), DashboardSection.SLEEP.visibilityUpdate(false))
        assertEquals(PreferencesUpdate(showFastingWidget = true), DashboardSection.FASTING.visibilityUpdate(true))
        assertEquals(
            PreferencesUpdate(showRecipeSuggestionsWidget = false),
            DashboardSection.RECIPE_SUGGESTIONS.visibilityUpdate(false),
        )
    }

    @Test
    fun applyDashboardReorderKeepsHiddenKeysInPlace() {
        val original = listOf("fasting", "water", "day-properties", "chart", "summary", "sleep", "daylog")
        val newVisibleOrder =
            listOf(
                DashboardSection.SLEEP,
                DashboardSection.FASTING,
                DashboardSection.WATER,
                DashboardSection.CHART,
                DashboardSection.DAYLOG,
            )

        val result = applyDashboardReorder(original, newVisibleOrder)

        assertEquals(
            listOf(
                PreferencesUpdate.WidgetOrder.sleep,
                PreferencesUpdate.WidgetOrder.fasting,
                PreferencesUpdate.WidgetOrder.dayMinusProperties,
                PreferencesUpdate.WidgetOrder.water,
                PreferencesUpdate.WidgetOrder.summary,
                PreferencesUpdate.WidgetOrder.chart,
                PreferencesUpdate.WidgetOrder.daylog,
            ),
            result,
        )
    }

    @Test
    fun applyDashboardReorderAppendsSectionsNotInTheOriginalOrder() {
        val original = listOf("chart", "summary")
        val newVisibleOrder = listOf(DashboardSection.CHART, DashboardSection.SLEEP)

        val result = applyDashboardReorder(original, newVisibleOrder)

        assertEquals(
            listOf(
                PreferencesUpdate.WidgetOrder.chart,
                PreferencesUpdate.WidgetOrder.summary,
                PreferencesUpdate.WidgetOrder.sleep,
            ),
            result,
        )
    }

    @Test
    fun applyDashboardReorderFallsBackToTheServerDefaultWhenOriginalIsEmpty() {
        val newVisibleOrder = dashboardSectionOrder(null, training = false)

        val result = applyDashboardReorder(emptyList(), newVisibleOrder)

        assertEquals(
            DEFAULT_DASHBOARD_WIDGET_ORDER.mapNotNull { key -> PreferencesUpdate.WidgetOrder.entries.firstOrNull { it.value == key } },
            result,
        )
    }

    @Test
    fun trainingIsASectionOnlyWhileItIsSwitchedOn() {
        val stored = listOf("training", "chart", "daylog")

        assertFalse(DashboardSection.TRAINING in dashboardSectionOrder(stored, training = false))
        assertFalse(DashboardSection.TRAINING in dashboardSectionOrder(null, training = false))
        assertEquals(DashboardSection.TRAINING, dashboardSectionOrder(stored, training = true).first())
    }

    @Test
    fun trainingFollowsTheActivityUntilTheUserMovesIt() {
        val order = dashboardSectionOrder(listOf("chart", "activity", "water", "notes", "daylog"), training = true)

        assertEquals(
            listOf(DashboardSection.CHART, DashboardSection.ACTIVITY, DashboardSection.TRAINING, DashboardSection.WATER),
            order.take(4),
        )
        assertEquals(1, order.count { it == DashboardSection.TRAINING })
        assertEquals(
            listOf(DashboardSection.WATER, DashboardSection.ACTIVITY, DashboardSection.TRAINING, DashboardSection.NOTES),
            dashboardSectionOrder(listOf("day-properties"), training = true).take(4),
        )
    }

    @Test
    fun theWorkoutCardNeedsTrainingAndItsOwnSwitch() {
        fun shown(
            trainingEnabled: Boolean?,
            showTrainingWidget: Boolean?,
        ) = preferences(trainingEnabled = trainingEnabled, showTrainingWidget = showTrainingWidget)
            .let { DashboardSection.TRAINING in resolveDashboardSections(it.widgetOrder, it) }

        assertTrue(shown(trainingEnabled = true, showTrainingWidget = true))
        assertFalse(shown(trainingEnabled = true, showTrainingWidget = false))
        assertFalse(shown(trainingEnabled = true, showTrainingWidget = null))
        assertFalse(shown(trainingEnabled = false, showTrainingWidget = true))
        assertFalse(shown(trainingEnabled = null, showTrainingWidget = null))
        assertEquals(PreferencesUpdate(showTrainingWidget = true), DashboardSection.TRAINING.visibilityUpdate(true))
    }

    @Test
    fun aReorderKeepsThePlaceOfTheSwitchedOffWorkoutCard() {
        val original = listOf("water", "training", "chart", "daylog")
        val newVisibleOrder = listOf(DashboardSection.CHART, DashboardSection.DAYLOG, DashboardSection.WATER)

        assertEquals(
            listOf(
                PreferencesUpdate.WidgetOrder.chart,
                PreferencesUpdate.WidgetOrder.training,
                PreferencesUpdate.WidgetOrder.daylog,
                PreferencesUpdate.WidgetOrder.water,
            ),
            applyDashboardReorder(original, newVisibleOrder),
        )
    }

    @Test
    fun theRatingQuestionIsShownUnlessItWasSwitchedOff() {
        val unloaded: Preferences? = null
        assertEquals(false, unloaded.showsRatingPrompt)
        assertEquals(true, preferences().showsRatingPrompt)
        assertEquals(true, preferences().copy(showRatingPromptWidget = true).showsRatingPrompt)
        assertEquals(false, preferences().copy(showRatingPromptWidget = false).showsRatingPrompt)
    }

    @Test
    fun movedPutsTheDraggedSectionInTheOthersPlace() {
        val order = listOf(DashboardSection.CHART, DashboardSection.SLEEP, DashboardSection.WEIGHT)

        assertEquals(
            listOf(DashboardSection.SLEEP, DashboardSection.WEIGHT, DashboardSection.CHART),
            order.moved("chart", "weight"),
        )
        assertEquals(
            listOf(DashboardSection.WEIGHT, DashboardSection.CHART, DashboardSection.SLEEP),
            order.moved("weight", "chart"),
        )
    }

    @Test
    fun movedLeavesTheOrderAloneOverARowThatIsNoSection() {
        val order = listOf(DashboardSection.CHART, DashboardSection.SLEEP)

        assertEquals(order, order.moved("chart", "rating-prompt"))
        assertEquals(order, order.moved("rating-prompt", "chart"))
    }
}
