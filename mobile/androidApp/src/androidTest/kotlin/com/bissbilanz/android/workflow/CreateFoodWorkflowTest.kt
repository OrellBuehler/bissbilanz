package com.bissbilanz.android.workflow

import androidx.compose.ui.test.hasText
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.bissbilanz.android.R
import com.bissbilanz.android.waitForNode
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Creates a food in the app, logs it, then edits the food: as documented (docs/ai-chat.md),
 * editing a food changes the macros shown for the entries that use it.
 */
@RunWith(AndroidJUnit4::class)
class CreateFoodWorkflowTest : WorkflowTest() {
    @Test
    fun createLogAndEditAFood() {
        val food = TestFood(unique("E2E Granola"), calories = 450.0, protein = 10.0, carbs = 64.0, fat = 16.0, fiber = 7.0)
        deleteEntriesAfterwards(food.name)
        deleteFoodsAfterwards(food.name)
        val goals = TestServer.goals()
        val baseline = TestServer.dayTotals(today)

        launchApp()
        awaitToday()
        createFoodInApp(food)
        awaitServer("the food on the server") {
            TestServer.foodsNamed(food.name).singleOrNull()?.getDouble("calories") == food.calories
        }

        openToday()
        openLogFood()
        chooseMeal(LUNCH)
        logFromSearch(food.name, servings = 1.0)
        closeLogFood()

        compose.waitForNode(entryRow(LUNCH, food.name, 1.0, food.calories))
        awaitDayTotals(baseline + food.totals(1.0), goals)
        awaitServerEntry(food.name) { it.getDouble("calories") == food.calories }

        val edited = food.copy(calories = 520.0, protein = 12.0, carbs = 70.0, fat = 20.0, fiber = 9.0)
        openFoods()
        typeInto(hasText(str(R.string.food_search_placeholder)), food.name)
        click(pickRow(food.name))
        clickText(R.string.action_edit)
        compose.waitForNode(hasText(str(R.string.food_edit_title)))
        fillFoodForm(edited)
        clickText(R.string.action_save)
        awaitGone(hasText(str(R.string.food_edit_title)))
        awaitServerEntry(food.name) { it.getDouble("calories") == edited.calories }
        close()

        openToday()
        compose.waitForNode(entryRow(LUNCH, food.name, 1.0, edited.calories))
        awaitDayTotals(baseline + edited.totals(1.0), goals)
    }

    private companion object {
        const val LUNCH = "Lunch"
    }
}
