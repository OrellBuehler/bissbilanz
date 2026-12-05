package com.bissbilanz.android.workflow

import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.bissbilanz.android.R
import com.bissbilanz.android.waitForNode
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class LogFoodWorkflowTest : WorkflowTest() {
    @Test
    fun logEditAndDeleteAnEntry() {
        val food = TestFood(unique("E2E Oats"), calories = 380.0, protein = 13.0, carbs = 60.0, fat = 7.0, fiber = 10.0)
        seedFood(food)
        val goals = TestServer.goals()
        val baseline = TestServer.dayTotals(today)

        launchApp()
        awaitToday()
        awaitDayTotals(baseline, goals)

        openLogFood()
        chooseMeal(DINNER)
        logFromSearch(food.name, servings = 2.0)
        closeLogFood()

        compose.waitForNode(entryRow(DINNER, food.name, 2.0, food.calories * 2.0))
        awaitDayTotals(baseline + food.totals(2.0), goals)
        awaitServerEntry(food.name) { it.getString("mealType") == DINNER && it.getDouble("servings") == 2.0 }

        openEntry(DINNER, food.name, 2.0, food.calories * 2.0)
        click(hasContentDescription(str(R.string.log_food_more)) and hasClickAction())
        clickText(R.string.action_save)
        awaitServerEntry(food.name) { it.getDouble("servings") == 2.5 }
        back()

        compose.waitForNode(entryRow(DINNER, food.name, 2.5, food.calories * 2.5))
        awaitDayTotals(baseline + food.totals(2.5), goals)

        openEntry(DINNER, food.name, 2.5, food.calories * 2.5)
        click(hasContentDescription(str(R.string.action_delete)) and hasClickAction())
        confirm(R.string.action_delete)
        awaitServer("the entry to leave the server") { serverEntries(food.name).isEmpty() }
        back()

        awaitEntryGone(DINNER, food.name)
        awaitDayTotals(baseline, goals)
    }

    /** From Today, opens the entry's day log and its edit sheet. */
    private fun openEntry(
        meal: String,
        name: String,
        servings: Double,
        calories: Double,
    ) {
        click(entryRow(meal, name, servings, calories), scroll = true)
        click(pickRow(name))
        compose.waitForNode(hasContentDescription(str(R.string.action_delete)) and hasClickAction())
    }

    private companion object {
        const val DINNER = "Dinner"
    }
}
