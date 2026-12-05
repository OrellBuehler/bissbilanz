package com.bissbilanz.android.ui.screens

import android.app.Application
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.api.generated.model.Food
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = ExtendedNutrientSectionsTest.TestApp::class)
class ExtendedNutrientSectionsTest {
    class TestApp : Application()

    @get:Rule
    val composeTestRule = createComposeRule()

    @Test
    fun omegaFattyAcidsAreGramsLikeOnTheWebAndIos() {
        val salmon =
            Food(
                id = "food-1",
                userId = "user-1",
                name = "Salmon fillet",
                brand = null,
                servingSize = 100.0,
                servingUnit = Food.ServingUnit.g,
                calories = 208.0,
                protein = 20.0,
                carbs = 0.0,
                fat = 13.0,
                fiber = 0.0,
                barcode = null,
                nutriScore = null,
                novaGroup = null,
                additives = null,
                ingredientsText = null,
                imageUrl = null,
                cholesterol = 55.0,
                omega3 = 2.3,
                omega6 = 0.6,
            )
        composeTestRule.setContent {
            BissbilanzTheme { ExtendedNutrientSections(salmon, visibleNutrients = null, servings = 2.0) }
        }

        composeTestRule.onNodeWithText("4.6 g").assertExists()
        composeTestRule.onNodeWithText("1.2 g").assertExists()
        composeTestRule.onNodeWithText("110 mg").assertExists()
    }
}
