package com.bissbilanz.android.screenshots

import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import com.bissbilanz.android.navigation.AppNavigation
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.userdata.UserDataDatabase
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.koin.core.context.GlobalContext
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The week, the shopping list and the sheets around them on a planned demo week. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [31], application = ScreenshotApp::class, qualifiers = PHONE)
class MealPlanScreenshotTest {
    @get:Rule(order = 0)
    val seeded = SeededApp()

    @get:Rule(order = 1)
    val compose = createComposeRule()

    private fun open(
        screen: String,
        german: Boolean = false,
        list: Boolean = false,
    ) {
        seeded.open(screen)
        PlanSeed.week(german)
        if (list) PlanSeed.list(german)
        compose.setContent { BissbilanzTheme { AppNavigation() } }
    }

    private fun week(
        name: String,
        german: Boolean = false,
        whole: Boolean = true,
    ) {
        open("meal-plan", german)
        compose.settle(if (german) "kcal pro geplantem Tag" else "kcal per planned day")
        if (whole) compose.assertWhole()
        captureScreen(name)
    }

    private fun list(
        name: String,
        german: Boolean = false,
        whole: Boolean = true,
    ) {
        open("shopping", german, list = true)
        compose.settle(if (german) "Backpapier" else "Baking paper")
        if (whole) compose.assertWhole()
        captureScreen(name)
    }

    @Test
    @Config(qualifiers = TALL)
    fun mealPlan() = week("meal_plan_full_light")

    @Test
    @Config(qualifiers = "+night")
    fun mealPlanDark() = week("meal_plan_dark", whole = false)

    @Test
    @Config(qualifiers = "de-$TALL")
    fun mealPlanGerman() = week("meal_plan_de_full_light", german = true)

    private fun balance(name: String) {
        open("meal-plan", german = true)
        compose.settle("Ausgewogenheit")
        compose.onNodeWithText("Ausgewogenheit").performClick()
        compose.settle("SCHWEIZER EMPFEHLUNGEN", "Schnitt pro geplantem Tag")
        compose.assertWhole()
        captureScreen(name)
    }

    @Test
    @Config(qualifiers = "de-$TALL")
    fun balanceGerman() = balance("balance_de_full_light")

    @Test
    @Config(qualifiers = "de-w412dp-h3600dp-night-hdpi")
    fun balanceDark() = balance("balance_de_full_dark")

    @Test
    @Config(qualifiers = "de-$TALL")
    fun fillGapsGerman() {
        open("meal-plan", german = true)
        compose.settle("kcal pro geplantem Tag", "Lücken füllen")
        compose.onNodeWithText("Lücken füllen").performClick()
        compose.settle("Alle übernehmen", "DANACH")
        compose.assertWhole()
        captureScreen("fill_gaps_de_full_light")
    }

    @Test
    @Config(qualifiers = TALL)
    fun shoppingList() = list("shopping_full_light")

    @Test
    @Config(qualifiers = "+night")
    fun shoppingListDark() = list("shopping_dark", whole = false)

    @Test
    @Config(qualifiers = "de-$TALL")
    fun shoppingListGerman() = list("shopping_de_full_light", german = true)

    @Test
    @Config(qualifiers = "+de")
    fun createSheetGerman() {
        open("meal-plan", german = true)
        compose.settle("kcal pro geplantem Tag")
        compose.onAllNodesWithText("Einkaufsliste")[0].performClick()
        compose.settle("Liste erstellen", "Kochen")
        captureScreen("create_list_de_light")
    }

    @Test
    @Config(qualifiers = "+de")
    fun planSheetGerman() {
        open("meal-plan", german = true)
        // Recent foods of one day come in the order of their random ids.
        GlobalContext
            .get()
            .get<UserDataDatabase>()
            .userDataDatabaseQueries
            .clearAllData()
        compose.settle("kcal pro geplantem Tag")
        compose.onAllNodesWithText("Wählen")[0].performClick()
        compose.settle("EINPLANEN FÜR", "RESTE")
        captureScreen("plan_sheet_de_light")
    }

    @Test
    @Config(qualifiers = "de-$TALL")
    fun todayPlannedGerman() {
        open("home", german = true)
        compose.settle("Noch geplant")
        captureScreen("today_planned_de_full_light")
    }

    @Test
    @Config(qualifiers = "+de")
    fun plannedMealSheetGerman() {
        open("meal-plan", german = true)
        compose.settle("kcal pro geplantem Tag")
        compose.onNodeWithTag("mealPlanList").performScrollToNode(hasText("Auswärts essen"))
        compose.onNodeWithText("Auswärts essen").performClick()
        compose.settle("Aus dem Plan entfernen")
        captureScreen("planned_meal_de_light")
    }
}
