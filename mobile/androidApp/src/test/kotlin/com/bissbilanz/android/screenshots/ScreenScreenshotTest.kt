package com.bissbilanz.android.screenshots

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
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
 * `scripts/android/store-screenshots.sh` opens it. [shot]'s texts only show together once that
 * screen's data has loaded. Screens that scroll are shot whole in light (`_full`, a [TALL] or
 * [TALLEST] window, checked by [assertWhole]) and at phone height in dark. Log food searches, as
 * the store shot does: its Recent tab orders foods last logged on the same day by their random ids.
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
        vararg expect: String,
        query: String? = null,
        insightsTab: String? = null,
        whole: Boolean = false,
        tap: String? = null,
    ) {
        seeded.open(screen, query, insightsTab)
        compose.setContent { BissbilanzTheme { AppNavigation() } }
        tap?.let {
            compose.settle(it)
            compose.onNodeWithText(it).performClick()
        }
        compose.settle(*expect)
        if (whole) compose.assertWhole()
        captureScreen(name)
    }

    @Test
    @Config(qualifiers = TALL)
    fun today() = shot("today_full_light", "home", "kcal left", "Salmon fillet", whole = true)

    @Test
    @Config(qualifiers = "+night")
    fun todayDark() = shot("today_dark", "home", "kcal left", "Salmon fillet")

    @Test
    @Config(qualifiers = "+de")
    fun todayGerman() = shot("today_de_light", "home", "kcal übrig", "Lachsfilet")

    @Test
    fun dayLog() = shot("day_log_light", "daylog", "Search entries", "Salmon fillet")

    @Test
    @Config(qualifiers = "+night")
    fun dayLogDark() = shot("day_log_dark", "daylog", "Search entries", "Salmon fillet")

    @Test
    fun foods() = shot("foods_light", "foods", "Search foods", "Almonds")

    @Test
    @Config(qualifiers = "+night")
    fun foodsDark() = shot("foods_dark", "foods", "Search foods", "Almonds")

    @Test
    fun logFood() = shot("log_food_light", "log-food", "Chicken rice bowl", query = "rice")

    @Test
    @Config(qualifiers = "+night")
    fun logFoodDark() = shot("log_food_dark", "log-food", "Chicken rice bowl", query = "rice")

    @Test
    @Config(qualifiers = "+de")
    fun logFoodGerman() = shot("log_food_de_light", "log-food", "Poulet-Reis-Bowl", query = "reis")

    @Test
    @Config(qualifiers = TALL)
    fun foodDetail() = shot("food_detail_full_light", "nutrients", "Omega-3", "Salmon fillet", whole = true)

    @Test
    @Config(qualifiers = "+night")
    fun foodDetailDark() = shot("food_detail_dark", "nutrients", "Omega-3", "Salmon fillet")

    @Test
    @Config(qualifiers = "+de")
    fun foodDetailGerman() = shot("food_detail_de_light", "nutrients", "Omega-3", "Lachsfilet")

    @Test
    @Config(qualifiers = TALL)
    fun insights() = shot("insights_overview_full_light", "insights", "kcal avg daily", whole = true)

    @Test
    @Config(qualifiers = "+night")
    fun insightsDark() = shot("insights_dark", "insights", "kcal avg daily")

    @Test
    @Config(qualifiers = "+de")
    fun insightsGerman() = shot("insights_de_light", "insights", "kcal Ø täglich")

    @Test
    @Config(qualifiers = TALL)
    fun insightsNutrition() =
        shot("insights_nutrition_full_light", "insights", "ultra-processed", "FAO/WHO 2010", insightsTab = "nutrition", whole = true)

    @Test
    @Config(qualifiers = TALL)
    fun insightsWeight() =
        shot("insights_weight_full_light", "insights", "Weight forecast", "Nutrient adequacy", insightsTab = "weight", whole = true)

    @Test
    @Config(qualifiers = TALL)
    fun insightsSleep() =
        shot("insights_sleep_full_light", "insights", "h avg sleep", "Pre-sleep eating window", insightsTab = "sleep", whole = true)

    @Test
    @Config(qualifiers = TALLEST)
    fun settings() = shot("settings_full_light", "settings", "Daily goals", "2200", whole = true)

    @Test
    @Config(qualifiers = "+night")
    fun settingsDark() = shot("settings_dark", "settings", "Daily goals", "2200")

    @Test
    @Config(qualifiers = "de-$TALLEST")
    fun settingsGerman() = shot("settings_de_full_light", "settings", "Tagesziele", "2200", whole = true)

    @Test
    fun weight() = shot("weight_light", "weight", "Weight target", "76.8")

    @Test
    @Config(qualifiers = "+night")
    fun weightDark() = shot("weight_dark", "weight", "Weight target", "76.8")

    @Test
    @Config(qualifiers = TALL)
    fun maintenance() = shot("maintenance_full_light", "maintenance", "Likely between", "End weight", whole = true, tap = "Calculate")

    @Test
    @Config(qualifiers = "de-w412dp-h3600dp-night-hdpi")
    fun maintenanceGermanDark() =
        shot(
            "maintenance_de_full_dark",
            "maintenance",
            "Wahrscheinlich zwischen",
            "Endgewicht",
            whole = true,
            tap = "Berechnen",
        )

    @Test
    fun fasting() = shot("fasting_light", "fasting", "Discard fast", "End fast")

    @Test
    @Config(qualifiers = "+night")
    fun fastingDark() = shot("fasting_dark", "fasting", "Discard fast", "End fast")

    @Test
    @Config(qualifiers = "+de")
    fun fastingGerman() = shot("fasting_de_light", "fasting", "Fasten verwerfen", "Fasten beenden")
}
