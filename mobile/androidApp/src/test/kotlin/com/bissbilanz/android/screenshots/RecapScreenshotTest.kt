package com.bissbilanz.android.screenshots

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.bissbilanz.android.navigation.AppNavigation
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.recap.RecapLoad
import com.bissbilanz.recap.RecapRepository
import com.bissbilanz.recap.RecapYear
import io.mockk.coEvery
import io.mockk.every
import io.mockk.spyk
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.koin.dsl.module
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The entry points of the yearly review, and what the app shows without one; the story itself is the web's. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [31], application = ScreenshotApp::class, qualifiers = PHONE)
class RecapScreenshotTest {
    @get:Rule(order = 0)
    val seeded =
        SeededApp(
            module {
                single<RecapRepository> {
                    spyk(RecapRepository(get(), get(), get(), get(), get(), get())) {
                        every { announcedYear } returns 2026
                        coEvery { years() } returns listOf(RecapYear(2027, preview = true), RecapYear(2026, preview = false))
                        coEvery { load(any()) } returns RecapLoad.Missing
                    }
                }
            },
        )

    @get:Rule(order = 1)
    val compose = createComposeRule()

    private fun open(
        screen: String,
        vararg expect: String,
    ) {
        seeded.open(screen)
        compose.setContent { BissbilanzTheme { AppNavigation() } }
        compose.settle(*expect)
    }

    @Test
    fun banner() {
        open("home", "Your 2026 is closed", "Salmon fillet")
        captureScreen("recap_banner_light")
    }

    @Test
    @Config(qualifiers = "+night")
    fun bannerDark() {
        open("home", "Your 2026 is closed", "Salmon fillet")
        captureScreen("recap_banner_dark")
    }

    @Test
    @Config(qualifiers = "+de")
    fun bannerGerman() {
        open("home", "Dein 2026 ist abgeschlossen", "kcal übrig")
        captureScreen("recap_banner_de_light")
    }

    @Test
    fun section() {
        open("insights", "Year in review", "kcal avg daily")
        captureScreen("recap_section_light")
    }

    @Test
    @Config(qualifiers = "+de")
    fun missingGerman() {
        open("insights", "Jahresbilanz", "Vorschau")
        compose.onNodeWithText("2026").performClick()
        compose.settle("Keine Jahresbilanz für dieses Jahr")
        captureScreen("recap_missing_de")
    }
}
