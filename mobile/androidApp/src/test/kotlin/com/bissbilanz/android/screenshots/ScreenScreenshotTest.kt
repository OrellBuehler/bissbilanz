package com.bissbilanz.android.screenshots

import androidx.compose.ui.test.junit4.createComposeRule
import com.bissbilanz.android.navigation.AppNavigation
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The main screens on the store screenshot demo diary, each opened the way
 * `scripts/android/store-screenshots.sh` opens it. [expect] is a line that only shows once the
 * screen's data has loaded. Log food searches, as the store shot does: its Recent tab orders
 * foods last logged on the same day by their random ids.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [31], application = ScreenshotApp::class, qualifiers = PHONE)
class ScreenScreenshotTest {
    @get:Rule(order = 0)
    val seeded = SeededApp()

    @get:Rule(order = 1)
    val compose = createComposeRule()

    private fun shot(
        name: String,
        screen: String,
        expect: String,
        query: String? = null,
    ) {
        seeded.open(screen, query)
        compose.setContent { BissbilanzTheme { AppNavigation() } }
        compose.settle(expect)
        captureScreen(name)
    }

    @Test
    fun today() = shot("today_light", "home", "Salmon fillet")

    @Test
    @Config(qualifiers = "+night")
    fun todayDark() = shot("today_dark", "home", "Salmon fillet")

    @Test
    @Config(qualifiers = "+de")
    fun todayGerman() = shot("today_de_light", "home", "Lachsfilet")

    @Test
    fun dayLog() = shot("day_log_light", "daylog", "Salmon fillet")

    @Test
    @Config(qualifiers = "+night")
    fun dayLogDark() = shot("day_log_dark", "daylog", "Salmon fillet")

    @Test
    fun foods() = shot("foods_light", "foods", "Almonds")

    @Test
    @Config(qualifiers = "+night")
    fun foodsDark() = shot("foods_dark", "foods", "Almonds")

    @Test
    fun logFood() = shot("log_food_light", "log-food", "Chicken rice bowl", query = "rice")

    @Test
    @Config(qualifiers = "+night")
    fun logFoodDark() = shot("log_food_dark", "log-food", "Chicken rice bowl", query = "rice")

    @Test
    @Config(qualifiers = "+de")
    fun logFoodGerman() = shot("log_food_de_light", "log-food", "Poulet-Reis-Bowl", query = "reis")

    @Test
    fun foodDetail() = shot("food_detail_light", "nutrients", "Salmon fillet")

    @Test
    @Config(qualifiers = "+night")
    fun foodDetailDark() = shot("food_detail_dark", "nutrients", "Salmon fillet")

    @Test
    fun insights() = shot("insights_light", "insights", "kcal avg daily")

    @Test
    @Config(qualifiers = "+night")
    fun insightsDark() = shot("insights_dark", "insights", "kcal avg daily")

    @Test
    fun settings() = shot("settings_light", "settings", "2200")

    @Test
    @Config(qualifiers = "+night")
    fun settingsDark() = shot("settings_dark", "settings", "2200")

    @Test
    fun weight() = shot("weight_light", "weight", "76.8")

    @Test
    @Config(qualifiers = "+night")
    fun weightDark() = shot("weight_dark", "weight", "76.8")

    @Test
    fun fasting() = shot("fasting_light", "fasting", "Discard fast")

    @Test
    @Config(qualifiers = "+night")
    fun fastingDark() = shot("fasting_dark", "fasting", "Discard fast")
}
