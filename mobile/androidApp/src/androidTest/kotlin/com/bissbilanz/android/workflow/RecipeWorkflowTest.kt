package com.bissbilanz.android.workflow

import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.bissbilanz.android.R
import com.bissbilanz.android.awaitCondition
import com.bissbilanz.android.ui.components.RecipeEditTestTags
import com.bissbilanz.android.waitForNode
import org.junit.Test
import org.junit.runner.RunWith
import kotlin.math.abs

/**
 * Builds a recipe from two foods in the app and logs one serving: Today and the server both
 * show the recipe's totals divided by its servings, not the whole batch.
 */
@RunWith(AndroidJUnit4::class)
class RecipeWorkflowTest : WorkflowTest() {
    @Test
    fun buildARecipeAndLogOneServing() {
        val rice = TestFood(unique("E2E Rice"), calories = 130.0, protein = 2.7, carbs = 28.0, fat = 0.3, fiber = 0.4)
        val lentils = TestFood(unique("E2E Lentils"), calories = 116.0, protein = 9.0, carbs = 20.0, fat = 0.4, fiber = 8.0)
        seedFood(rice)
        seedFood(lentils)
        val name = unique("E2E Rice Bowl")
        cleanUp { TestServer.recipesNamed(name).forEach { TestServer.deleteRecipe(it.getString("id")) } }
        deleteEntriesAfterwards(name)
        val totalServings = 2.0
        val perServing = (rice.totals(2.0) + lentils.totals(1.0)).div(totalServings)
        val goals = TestServer.goals()
        val baseline = TestServer.dayTotals(today)

        launchApp()
        awaitToday()
        openFromMore(R.string.recipe_list_title)
        click(hasContentDescription(str(R.string.recipe_list_create)) and hasClickAction())
        compose.waitForNode(hasText(str(R.string.recipe_edit_create_title)))
        typeIntoField(R.string.recipe_edit_name, name)
        typeIntoField(R.string.recipe_edit_total_servings, number(totalServings))
        addIngredient(rice.name, grams = 200.0)
        addIngredient(lentils.name, grams = 100.0)
        clickText(R.string.action_save)
        compose.awaitCondition("the recipe sheet to close") {
            compose.onAllNodes(hasText(str(R.string.recipe_edit_create_title))).fetchSemanticsNodes().isEmpty()
        }
        awaitServer("the recipe on the server") { TestServer.recipesNamed(name).size == 1 }

        back()
        openToday()
        openLogFood()
        chooseMeal(DINNER)
        logRecipeFromSearch(name, servings = 1.0)
        closeLogFood()

        compose.waitForNode(entryRow(DINNER, name, 1.0, perServing.calories))
        awaitDayTotals(baseline + perServing, goals)
        awaitServerEntry(name) { entry ->
            entry.getDouble("servings") == 1.0 && abs(entry.getDouble("calories") - perServing.calories) < 0.01
        }
    }

    private fun addIngredient(
        food: String,
        grams: Double,
    ) {
        click(hasTestTag(RecipeEditTestTags.ADD_INGREDIENT) and hasClickAction(), scroll = true)
        compose.waitForNode(hasText(str(R.string.recipe_edit_add_ingredient)))
        typeInto(hasText(str(R.string.food_search_placeholder)), food)
        click(pickRow(food))
        typeInto(hasContentDescription("${str(R.string.recipe_edit_amount)}, $food"), number(grams))
    }

    private companion object {
        const val DINNER = "Dinner"
    }
}
