package com.bissbilanz.android.workflow

import android.Manifest
import android.view.WindowManager
import android.view.inspector.WindowInspector
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isDialog
import androidx.test.espresso.Espresso
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.rule.GrantPermissionRule
import com.bissbilanz.android.R
import com.bissbilanz.android.awaitCondition
import com.bissbilanz.android.waitForNode
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The system back (the key the emulator sends, which predictive back delivers the same way)
 * through the main flows: each press goes exactly one step back, a sheet or dialog closes before
 * the screen under it, and every path ends on Today, where back would leave the app.
 */
@RunWith(AndroidJUnit4::class)
class BackNavigationWorkflowTest : WorkflowTest() {
    @get:Rule
    val camera: GrantPermissionRule = GrantPermissionRule.grant(Manifest.permission.CAMERA)

    @Test
    fun backRetracesAFoodOpenedFromTheFoodsTab() {
        val food = TestFood(unique("E2E Back Muesli"), calories = 380.0, protein = 10.0, carbs = 60.0, fat = 8.0, fiber = 9.0)
        seedFood(food)
        val edit = hasText(str(R.string.action_edit)) and hasClickAction()

        launchApp()
        awaitToday()
        openFoods()
        typeInto(hasText(str(R.string.food_search_placeholder)), food.name)
        click(pickRow(food.name))
        compose.waitForNode(edit)

        systemBack()
        awaitGone(edit)
        compose.waitForNode(pickRow(food.name))

        systemBack()
        awaitToday()
        awaitGone(pickRow(food.name))
    }

    @Test
    fun backClosesLogFoodAndLeavesTheScannerItOpened() {
        val mealPicker = hasOnClickLabel(str(R.string.log_food_pick_meal))
        val scanner = hasText(str(R.string.scan_barcode_title))

        launchApp()
        awaitToday()
        openLogFood()
        systemBack()
        awaitGone(mealPicker)
        awaitToday()

        openLogFood()
        click(hasContentDescription(str(R.string.log_food_scan)) and hasClickAction())
        compose.waitForNode(scanner)
        systemBack()
        awaitGone(scanner)
        awaitGone(mealPicker)
        awaitToday()
    }

    @Test
    fun backClosesADialogBeforeItsScreen() {
        val addWeight = hasContentDescription(str(R.string.weight_add_content_desc)) and hasClickAction()
        val weightDialog = hasText(str(R.string.weight_save)) and hasAnyAncestor(isDialog())
        val weightRow = hasText(str(R.string.weight_screen_title)) and hasClickAction()

        launchApp()
        awaitToday()
        openFromMore(R.string.weight_screen_title)
        click(addWeight)
        compose.waitForNode(weightDialog)

        systemBack()
        awaitGone(weightDialog)
        compose.waitForNode(addWeight)

        systemBack()
        awaitGone(addWeight)
        compose.waitForNode(weightRow)

        systemBack()
        awaitToday()
        awaitGone(weightRow)
    }

    @Test
    fun backLeavesCookingModeOneScreenAtATime() {
        val food = TestFood(unique("E2E Back Oats"), calories = 370.0, protein = 13.0, carbs = 60.0, fat = 7.0, fiber = 10.0)
        val foodId = seedFood(food)
        val name = unique("E2E Back Porridge")
        val recipeId = TestServer.createRecipe(name, foodId, grams = 80.0, step = "Simmer the oats")
        cleanUp { TestServer.deleteRecipe(recipeId) }
        val startCooking = hasText(str(R.string.recipe_detail_start_cooking)) and hasClickAction()
        val closeCooking = hasContentDescription(str(R.string.recipe_cook_close)) and hasClickAction()
        val search = hasText(str(R.string.recipe_list_search_placeholder))

        launchApp()
        awaitToday()
        openFromMore(R.string.recipe_list_title)
        typeInto(search, name)
        // A keyboard that opens late shrinks the recipe under it, and the tap on its button misses.
        Espresso.closeSoftKeyboard()
        click(pickRow(name))
        click(startCooking, scroll = true)
        compose.waitForNode(closeCooking)

        systemBack()
        awaitGone(closeCooking)
        compose.waitForNode(startCooking)

        systemBack()
        awaitGone(startCooking)
        compose.waitForNode(pickRow(name))

        systemBack()
        awaitGone(pickRow(name))
        compose.waitForNode(hasText(str(R.string.recipe_list_title)) and hasClickAction())

        systemBack()
        awaitToday()
    }

    /** Back as the system sends it, not the back arrow. The keyboard goes first: it would take the press itself. */
    private fun systemBack() {
        awaitTopWindowFocus()
        Espresso.closeSoftKeyboard()
        Espresso.pressBack()
    }

    /**
     * A dialog's content is there before its window has the focus. Espresso then picks the
     * activity's window, which never gets the focus back, and fails after 10 seconds.
     */
    private fun awaitTopWindowFocus() {
        compose.awaitCondition("the top window to have the focus") {
            compose.runOnUiThread {
                WindowInspector
                    .getGlobalWindowViews()
                    .lastOrNull { view ->
                        val params = view.layoutParams as? WindowManager.LayoutParams
                        params != null && params.flags and WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE == 0
                    }?.hasWindowFocus() == true
            }
        }
    }
}
