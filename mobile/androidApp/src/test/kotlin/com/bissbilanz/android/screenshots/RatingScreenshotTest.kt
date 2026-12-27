package com.bissbilanz.android.screenshots

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.bissbilanz.android.navigation.AppNavigation
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.RecipeRepository
import com.bissbilanz.util.RatingEdit
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.koin.core.context.GlobalContext
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The user's stars and notes: the Rated tab, a rated food and recipe, and Today's "How was it?". */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [31], application = ScreenshotApp::class, qualifiers = PHONE)
class RatingScreenshotTest {
    @get:Rule(order = 0)
    val seeded = SeededApp()

    @get:Rule(order = 1)
    val compose = createComposeRule()

    private class Verdict(
        val food: String,
        val stars: Int,
        val note: String? = null,
    )

    private fun shot(
        name: String,
        screen: String,
        vararg expect: String,
        verdicts: List<Verdict> = emptyList(),
        recipeNote: String? = null,
        tab: String? = null,
    ) {
        seeded.open(screen)
        val koin = GlobalContext.get()
        runBlocking {
            val foods = koin.get<FoodRepository>()
            verdicts.forEach { verdict ->
                val id = foods.foodsNamedCached(verdict.food).single().id
                foods.rateFood(id, RatingEdit.Stars(verdict.stars))
                verdict.note?.let { foods.rateFood(id, RatingEdit.Note(it)) }
            }
            recipeNote?.let { note ->
                val recipes = koin.get<RecipeRepository>()
                recipes.allRecipes().first().forEach { recipe ->
                    recipes.rateRecipe(recipe.id, RatingEdit.Stars(4))
                    recipes.rateRecipe(recipe.id, RatingEdit.Note(note))
                }
            }
        }
        compose.setContent { BissbilanzTheme { AppNavigation() } }
        tab?.let {
            compose.settle(it)
            compose.onNodeWithText(it).performClick()
        }
        compose.settle(*expect)
        captureScreen(name)
    }

    @Test
    fun rated() = shot("foods_rated_light", "foods", "5 stars", "Salmon fillet", verdicts = english, tab = "Rated")

    @Test
    @Config(qualifiers = "+night")
    fun ratedDark() = shot("foods_rated_dark", "foods", "5 stars", "Salmon fillet", verdicts = english, tab = "Rated")

    @Test
    @Config(qualifiers = "+de")
    fun ratedGerman() = shot("foods_rated_de_light", "foods", "5 Sterne", "Lachsfilet", verdicts = german, tab = "Bewertet")

    @Test
    fun ratedEmpty() = shot("foods_rated_empty_light", "foods", tab = "Rated")

    @Test
    fun ratedMarks() = shot("foods_rating_marks_light", "foods", "Almonds", verdicts = english)

    @Test
    fun foodRated() = shot("food_rated_light", "nutrients", "5 of 5", "Omega-3", verdicts = english)

    @Test
    @Config(qualifiers = "de-w412dp-h892dp-night-hdpi")
    fun foodRatedGermanDark() = shot("food_rated_de_dark", "nutrients", "5 von 5", "Omega-3", verdicts = german)

    @Test
    fun recipeRated() = shot("recipe_rated_light", "recipe", "4 of 5", recipeNote = "Less honey next time")

    @Test
    fun prompt() = shot("today_rating_prompt_light", "home", "How was it?", "Salmon fillet", verdicts = english)

    @Test
    @Config(qualifiers = "de-w412dp-h892dp-night-hdpi")
    fun promptGermanDark() = shot("today_rating_prompt_de_dark", "home", "Wie war’s?", "Lachsfilet", verdicts = german)

    private companion object {
        val english =
            listOf(
                Verdict("Salmon fillet", 5, "Crispy skin, order again"),
                Verdict("Greek yogurt", 5),
                Verdict("Basmati rice", 4, "A little salty with the sauce"),
                Verdict("Tomato sauce", 2, "Too sweet"),
            )
        val german =
            listOf(
                Verdict("Lachsfilet", 5, "Knusprige Haut, wieder bestellen"),
                Verdict("Griechischer Joghurt", 5),
                Verdict("Basmatireis", 4, "Mit der Sauce etwas salzig"),
                Verdict("Tomatensauce", 2, "Zu süss"),
            )
    }
}
