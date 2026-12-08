package com.bissbilanz.android.widget

import androidx.compose.ui.unit.dp
import com.bissbilanz.model.Goals
import com.bissbilanz.model.MacroTotals
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * How the Ledger widgets fit their content to a size. Glance draws no text measuring of its
 * own, so these choices decide whether a widget shows a clipped figure or a sensible subset.
 */
class WidgetLayoutTest {
    @Test
    fun dayOverviewKeepsOnlyTheHeadlineAtItsMinimumHeight() {
        val plan = planDayOverview(heightDp = 150f, fontScale = 1f, mealCount = 4)

        assertEquals(DayOverviewPlan(heroSp = 32, macros = false, button = false, mealRows = 0), plan)
    }

    @Test
    fun dayOverviewAddsMacrosThenTheButtonThenMeals() {
        assertEquals(DayOverviewPlan(40, macros = true, button = false, mealRows = 0), planDayOverview(240f, 1f, 4))
        assertEquals(DayOverviewPlan(40, macros = true, button = true, mealRows = 1), planDayOverview(300f, 1f, 4))
        assertEquals(DayOverviewPlan(40, macros = true, button = true, mealRows = 4), planDayOverview(400f, 1f, 4))
    }

    @Test
    fun dayOverviewNeverListsMoreMealsThanTheDayHas() {
        assertEquals(4, planDayOverview(800f, 1f, 4).mealRows)
    }

    @Test
    fun dayOverviewGivesUpMealRowsForALargerFontSize() {
        assertEquals(2, planDayOverview(400f, 1.3f, 4).mealRows)
    }

    @Test
    fun quickAddListsWhatFitsAndOnlyShowsItsEyebrowInSpareRoom() {
        assertEquals(QuickAddPlan(header = false, rows = 2), planQuickAdd(110f, 1f))
        assertEquals(QuickAddPlan(header = true, rows = 3), planQuickAdd(180f, 1f))
        assertEquals(QuickAddPlan(header = true, rows = QUICK_ADD_MAX_ROWS), planQuickAdd(260f, 1f))
        assertEquals(1, planQuickAdd(40f, 1f).rows)
    }

    @Test
    fun favoritesKeepTwoRowsAtTheMinimumHeight() {
        val grid = favoritesGrid(300.dp, 120.dp)

        assertEquals(2, grid.rows)
        assertEquals(49.dp, grid.tile)
    }

    @Test
    fun favoritesGrowToFourRowsOfFullTiles() {
        assertEquals(FavoritesGrid(52.dp, 2), favoritesGrid(330.dp, 130.dp))
        assertEquals(FavoritesGrid(52.dp, 4), favoritesGrid(330.dp, 400.dp))
    }

    @Test
    fun aValueKeepsItsGoalWhileBothFit() {
        assertEquals(FittedValue(VALUE_MAX_SP, showSuffix = true), fitValue(3, 4, 60.dp, 1f))
        assertEquals(FittedValue(13f, showSuffix = true), fitValue(3, 4, 48.dp, 1f))
    }

    @Test
    fun aNarrowColumnDropsTheGoalBeforeTheValueShrinksFurther() {
        val fitted = fitValue(3, 4, 30.dp, 1f)

        assertFalse(fitted.showSuffix)
        assertEquals(VALUE_MAX_SP, fitted.valueSp)
    }

    @Test
    fun columnsShareTheWidthByWeightAfterTheGaps() {
        val widths = columnWidths(300.dp, listOf(1f, 1f, 1f), gap = 15.dp)

        assertEquals(listOf(90.dp, 90.dp, 90.dp), widths)
        assertEquals(listOf(108.dp, 36.dp), columnWidths(154.dp, listOf(3f, 1f), gap = 10.dp))
    }

    @Test
    fun theCaloriesGetTheHeadlineWhenThereIsRoomOrNothingElse() {
        assertEquals(MacroLayout.COLUMNS, macroLayout(92f, 1f, showCalories = true, otherColumns = 4))
        assertEquals(MacroLayout.HEADLINE, macroLayout(170f, 1f, showCalories = true, otherColumns = 4))
        assertEquals(MacroLayout.HEADLINE, macroLayout(80f, 1f, showCalories = true, otherColumns = 0))
        assertEquals(MacroLayout.COLUMNS, macroLayout(170f, 1f, showCalories = false, otherColumns = 4))
    }

    @Test
    fun caloriesLeftMeanWhatTodayShows() {
        val left = CaloriesLeft.of(MacroTotals(1460.0, 0.0, 0.0, 0.0, 0.0), Goals(2200.0, 150.0, 250.0, 70.0, 30.0))

        assertEquals("740", left.figure)
        assertFalse(left.over)
        assertEquals(1460f / 2200f, left.progress, absoluteTolerance = 1e-6f)
    }

    @Test
    fun anExceededGoalShowsTheOverageWithAFullBar() {
        val over = CaloriesLeft.of(MacroTotals(2412.0, 0.0, 0.0, 0.0, 0.0), Goals(2200.0, 150.0, 250.0, 70.0, 30.0))

        assertTrue(over.over)
        assertEquals("212", over.figure)
        assertEquals(1f, over.progress)
    }

    @Test
    fun caloriesLeftRoundEatenAndGoalBeforeSubtractingAsTodayDoes() {
        val half = CaloriesLeft.of(MacroTotals(1234.5, 0.0, 0.0, 0.0, 0.0), Goals(2000.0, 150.0, 250.0, 70.0, 30.0))
        val justOver = CaloriesLeft.of(MacroTotals(2000.4, 0.0, 0.0, 0.0, 0.0), Goals(2000.0, 150.0, 250.0, 70.0, 30.0))

        assertEquals("765", half.figure)
        assertFalse(half.over)
        assertEquals("0", justOver.figure)
        assertFalse(justOver.over)
    }

    @Test
    fun withoutGoalsTheAppsDefaultGoalApplies() {
        assertEquals(2000.0, CaloriesLeft.of(MacroTotals(500.0, 0.0, 0.0, 0.0, 0.0), null).goal)
    }
}
