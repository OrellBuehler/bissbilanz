package com.bissbilanz.android.screenshots

import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTextInput
import com.bissbilanz.android.mealplan.FillRulesStore
import com.bissbilanz.android.navigation.AppNavigation
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.repository.EntryRepository
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.koin.core.context.GlobalContext
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue

/** Planning, logging a planned meal and keeping the shopping list, through the real app in Local mode. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [31], application = ScreenshotApp::class, qualifiers = TALL)
class MealPlanFlowTest {
    @get:Rule(order = 0)
    val seeded = SeededApp()

    @get:Rule(order = 1)
    val compose = createComposeRule()

    private fun start(
        screen: String,
        week: Boolean = true,
    ) {
        seeded.open(screen)
        if (week) PlanSeed.week()
        compose.setContent { BissbilanzTheme { AppNavigation() } }
    }

    private fun meals(
        from: String = PlanSeed.TODAY,
        to: String = PlanSeed.SUNDAY,
    ) = runBlocking { PlanSeed.mealPlan.mealsOnce(from, to) }

    private fun items() = runBlocking { PlanSeed.shopping.itemsOnce() }

    private fun entriesToday() =
        runBlocking {
            GlobalContext
                .get()
                .get<EntryRepository>()
                .entriesByDate(PlanSeed.TODAY)
                .first()
        }

    private fun tap(text: String) {
        compose.settle(text)
        compose.onAllNodesWithText(text)[0].performClick()
    }

    private fun tapDescription(description: String) {
        compose.settle(description)
        compose.onAllNodesWithContentDescription(description, substring = true)[0].performClick()
    }

    @Test
    fun anEmptySlotPlansARecentFood() {
        start("meal-plan", week = false)

        tap("Choose")
        compose.settle("PLAN A MEAL", "Salmon fillet")
        tapDescription("Plan Salmon fillet")
        compose.settle("kcal per planned day")

        assertEquals("Breakfast", meals().single().mealType)
    }

    @Test
    fun theSheetPlansForSeveralPeopleAndWithoutAFood() {
        start("meal-plan", week = false)

        tap("Choose")
        tap("Just a note")
        compose.settle("Note")
        compose
            .onAllNodes(
                androidx.compose.ui.test
                    .hasSetTextAction(),
            )[1]
            .performTextInput("Leftovers")
        compose.onNodeWithText("Add to plan").performClick()
        compose.settle("Leftovers")
        assertEquals("Leftovers", meals().single().quickName)

        tap("Choose")
        tap("Eating out")
        compose.settle("Calories")
        compose.onNodeWithText("Add to plan").performClick()
        compose.settle("Eating out")
        assertEquals(2, meals().size)
    }

    @Test
    fun aPlannedMealIsChangedAndLogged() {
        start("meal-plan")

        tap("Chicken rice bowl")
        compose.settle("Remove from plan", "Cooked")
        compose.onNodeWithContentDescription("More People").performClick()
        compose.onNodeWithContentDescription("More Cooked").performClick()
        val before = entriesToday().size
        tap("Log now")
        compose.settle("logged")

        val cook = meals().first { it.date == PlanSeed.TODAY }
        assertEquals(2, cook.people)
        assertTrue(cook.logged)
        assertEquals(before + 1, entriesToday().size)
    }

    @Test
    fun aRemovedMealCanBeBroughtBack() {
        start("meal-plan")

        tap("Eating out")
        tap("Remove from plan")
        compose.settle("Removed from the plan")
        assertEquals(4, meals().size)
        tap("Undo")
        compose.settle("Eating out")

        assertEquals(5, meals().size)
    }

    @Test
    fun swappingKeepsTheSlot() {
        start("meal-plan")

        tap("Eating out")
        tap("Swap")
        compose.settle("PLAN A MEAL", "Salmon fillet")
        tapDescription("Plan Salmon fillet")
        compose.settle("kcal per planned day")

        assertTrue(meals().none { it.quickName == "Eating out" })
        assertEquals(5, meals().size)
    }

    @Test
    fun theWeekIsCopiedToTheNextOne() {
        start("meal-plan")

        tapDescription("More options")
        tap("Copy to next week")
        compose.settle("5 meals copied")
        assertEquals(5, meals("2026-12-07", "2026-12-13").size)

        tapDescription("Next week")
        compose.settle("Week 50")
        tapDescription("More options")
        tap("Copy from last week")
        compose.settle("Nothing to copy")
        compose.onNodeWithText("Meal plan").performClick()
        compose.settle("Week 49")
    }

    @Test
    fun todayShowsWhatIsPlannedAndLogsItWithOneTap() {
        start("home")
        compose.settle("Still planned", "planned ")
        val before = entriesToday().size

        tapDescription("Log Chicken rice bowl")
        compose.settle("Undo")

        assertEquals(before + 1, entriesToday().size)
        tap("Undo")
        compose.settle("Still planned")
        assertEquals(before, entriesToday().size)
    }

    private fun openFill() {
        compose.settle("kcal per planned day", "Balance")
        tap("Fill the gaps")
        compose.settle("Accept all", "Same dish")
    }

    private fun scrollTo(text: String) {
        compose.onNodeWithTag("fillList").performScrollToNode(hasText(text, substring = true))
        compose.waitForIdle()
    }

    private fun swapButtons() = compose.onAllNodesWithContentDescription("Another suggestion")

    @Test
    fun acceptingPlansThePicksWithTheirLeftovers() {
        start("meal-plan")
        openFill()
        tap("at most 2× a week")
        tap("at most 7× a week")
        compose.settle("at most 7× a week")
        scrollTo("leftover from")
        val before = meals()

        tap("Accept all")
        compose.settle("kcal per planned day")

        val added = meals().filter { new -> before.none { it.id == new.id } }
        assertTrue(added.isNotEmpty())
        val rest = added.filter { it.leftoverOfId != null }
        assertTrue(rest.isNotEmpty())
        val all = meals().associateBy { it.id }
        rest.forEach { assertTrue(all.getValue(it.leftoverOfId!!).cookedServings!! > 0) }
    }

    @Test
    fun swappingAPickChangesItAndTheRulesAreRemembered() {
        start("meal-plan")
        openFill()
        scrollTo("AFTER THAT")
        val before = shownTexts()

        swapButtons()[0].performClick()
        compose.waitForIdle()
        compose.settle("Accept all")

        assertNotEquals(before, shownTexts())

        compose.onNodeWithTag("fillList").performScrollToNode(hasText("Plan leftovers of what is cooked"))
        tap("Plan leftovers of what is cooked")
        compose.onNodeWithContentDescription("Back").performClick()
        compose.settle("kcal per planned day")
        openFill()

        assertFalse(FillRulesStore(GlobalContext.get().get()).rules.value.useLeftovers)
        compose.onNodeWithText("Plan leftovers of what is cooked").assertIsOff()
    }

    private fun shownTexts() =
        compose
            .onAllNodes(
                hasAnyAncestor(hasTestTag("fillList")) and SemanticsMatcher.keyIsDefined(SemanticsProperties.Text),
                useUnmergedTree = true,
            ).fetchSemanticsNodes()
            .map { node -> node.config[SemanticsProperties.Text].joinToString() }

    @Test
    fun theWeekLeadsToItsBalance() {
        start("meal-plan")
        compose.settle("Balance", " of 6")
        tap("Balance")
        compose.settle("SWISS RECOMMENDATIONS", "Vegetables and fruit", "Average per planned day")

        tap("Fill the gaps")
        compose.settle("Accept all")
    }

    @Test
    fun theListIsCreatedFromThePlanAndEdited() {
        start("meal-plan")

        tap("Shopping list")
        compose.settle("Create the list", "COOKING")
        compose.onNodeWithContentDescription("More Chicken rice bowl").performClick()
        compose.settle("items")
        compose.onNode(hasText("Create ", substring = true) and hasText(" item", substring = true)).performClick()
        compose.settle("List created")

        assertTrue(items().any { it.fromPlan })
        assertTrue(meals().first().cookedServings!! > 6.0)

        compose.onNodeWithTag("shoppingAdd").performTextInput("2 Lemons")
        compose.onNodeWithTag("shoppingAdd").performImeAction()
        compose.settle("Lemons", "added by you")
        tap("Lemons")
        compose.settle("1 done")

        tapDescription("More for Lemons")
        tap("Edit")
        compose.settle("Department")
        compose.onNodeWithText("Save").performClick()
        compose.settle("Lemons")

        tapDescription("More options")
        tap("Remove done")
        compose.settle("0 done")
        assertTrue(items().none { it.name == "Lemons" })

        tapDescription("More options")
        tap("Clear the list")
        compose.settle("Every item is removed")
        compose.onAllNodesWithText("Clear the list")[1].performClick()
        compose.settle("Nothing on the list")
        assertTrue(items().isEmpty())
    }
}
