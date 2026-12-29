package com.bissbilanz.android.screenshots

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import com.bissbilanz.android.navigation.AppNavigation
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.repository.FoodRepository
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

/** Stars, note, "Remove" and "Undo" on the open page of a food and a recipe, in Local mode. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [31], application = ScreenshotApp::class, qualifiers = TALL)
class RatingFlowTest {
    @get:Rule(order = 0)
    val seeded = SeededApp()

    @get:Rule(order = 1)
    val compose = createComposeRule()

    private fun open(screen: String) {
        seeded.open(screen)
        compose.setContent { BissbilanzTheme { AppNavigation() } }
        compose.settle("RATING")
        compose.onAllNodesWithText("Remove").assertCountEquals(0)
    }

    private fun tapStar(stars: Int) {
        compose.onNodeWithContentDescription("$stars stars").performClick()
        compose.settle("$stars of 5")
        compose.onNodeWithContentDescription("$stars stars").assertIsSelected()
    }

    private fun remove() {
        compose.onNodeWithContentDescription("Remove rating").performClick()
        compose.settle("Undo")
        compose.onAllNodesWithText("4 of 5").assertCountEquals(0)
    }

    private fun rated() =
        runBlocking {
            GlobalContext
                .get()
                .get<FoodRepository>()
                .ratedFoods()
                .first()
                .map { it.rating to it.ratingNote }
        }

    @Test
    fun aFoodShowsItsStarsAtOnceAndLosesThemWithItsNote() {
        open("nutrients")
        tapStar(4)
        compose.onNode(hasSetTextAction() and hasText("Note")).performTextInput("Order again")

        remove()
        assertEquals(emptyList(), rated())

        compose.onNodeWithText("Undo").performClick()
        compose.settle("4 of 5", "Order again")
        assertEquals(listOf<Pair<Int?, String?>>(4 to "Order again"), rated())

        remove()
        tapStar(2)
        compose.onAllNodesWithText("Undo").assertCountEquals(0)
        assertEquals(listOf<Pair<Int?, String?>>(2 to null), rated())
    }

    @Test
    fun aRecipeShowsItsStarsAtOnce() {
        open("recipe")
        tapStar(4)
        remove()
    }
}
