package com.bissbilanz.android.screenshots

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.bissbilanz.android.navigation.AppNavigation
import com.bissbilanz.android.ui.swissProduct
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.repository.FoodRepository
import io.mockk.coEvery
import io.mockk.spyk
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.koin.dsl.module
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Log food's Swiss Food Composition Database group under the user's own foods: the demo diary
 * runs in Local mode, which never asks the server, so the database answers from here in the
 * language the app asks in.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [31], application = ScreenshotApp::class, qualifiers = PHONE)
class SwissFoodScreenshotTest {
    @get:Rule(order = 0)
    val seeded =
        SeededApp(
            module {
                single<FoodRepository> {
                    spyk(FoodRepository(get(), get(), get(), get(), get(), get(), get(), get(), get())) {
                        coEvery { searchSwissFoods(any(), "en") } returns english
                        coEvery { searchSwissFoods(any(), "de") } returns german
                    }
                }
            },
        )

    @get:Rule(order = 1)
    val compose = createComposeRule()

    private fun open(
        query: String,
        vararg expect: String,
    ) {
        seeded.open("log-food", query)
        compose.setContent { BissbilanzTheme { AppNavigation() } }
        compose.settle(*expect)
    }

    @Test
    fun logFoodSwiss() {
        open("rice", "Basmati rice", "Rice, white, cooked", "naehrwertdaten.ch")
        captureScreen("log_food_swiss_light")
    }

    @Test
    @Config(qualifiers = "+night")
    fun logFoodSwissDark() {
        open("rice", "Basmati rice", "Rice, white, cooked", "naehrwertdaten.ch")
        captureScreen("log_food_swiss_dark")
    }

    @Test
    @Config(qualifiers = "+de")
    fun logFoodSwissGerman() {
        open("reis", "Reis, weiss, gekocht", "naehrwertdaten.ch")
        captureScreen("log_food_swiss_de_light")
    }

    @Test
    @Config(qualifiers = TALL)
    fun logFoodSwissOpened() {
        open("rice", "Rice, white, cooked")
        compose.onNodeWithText("Rice, white, cooked").performClick()
        compose.settle("Add 100 g")
        compose.onNodeWithText("Nutrients").performClick()
        compose.settle("Vitamin C", "Add 100 g")
        compose.assertWhole()
        captureScreen("log_food_swiss_opened_full_light")
    }

    private companion object {
        val english =
            listOf(
                swissProduct(
                    id = "1135",
                    name = "Rice, white, cooked",
                    calories = 117.0,
                    protein = 2.4,
                    carbs = 25.9,
                    fat = 0.3,
                    fiber = 0.4,
                ),
                swissProduct(
                    id = "1137",
                    name = "Rice, wholegrain, cooked",
                    calories = 125.0,
                    protein = 2.8,
                    carbs = 25.5,
                    fat = 0.9,
                    fiber = 1.5,
                ),
                swissProduct(id = "1406", name = "Rice cake", calories = 386.0, protein = 8.3, carbs = 81.4, fat = 2.8, fiber = 3.9),
            )
        val german =
            listOf(
                swissProduct(
                    id = "1135",
                    name = "Reis, weiss, gekocht",
                    language = "de",
                    calories = 117.0,
                    protein = 2.4,
                    carbs = 25.9,
                    fat = 0.3,
                    fiber = 0.4,
                ),
                swissProduct(
                    id = "1137",
                    name = "Vollreis, gekocht",
                    language = "de",
                    calories = 125.0,
                    protein = 2.8,
                    carbs = 25.5,
                    fat = 0.9,
                    fiber = 1.5,
                ),
                swissProduct(
                    id = "1406",
                    name = "Reiswaffel",
                    language = "de",
                    calories = 386.0,
                    protein = 8.3,
                    carbs = 81.4,
                    fat = 2.8,
                    fiber = 3.9,
                ),
            )
    }
}
