package com.bissbilanz.wear

import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Shader
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import com.bissbilanz.wear.screens.HeadlinePage
import com.bissbilanz.wear.screens.LogDetailScreen
import com.bissbilanz.wear.screens.LogScreen
import com.bissbilanz.wear.screens.MealBreakdownPage
import com.bissbilanz.wear.screens.MealPicker
import com.bissbilanz.wear.screens.SleepScreen
import com.bissbilanz.wear.screens.WeightScreen
import com.bissbilanz.wear.ui.WearLedger
import com.bissbilanz.wear.ui.WearLedgerTheme
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * Renders every watch screen on a 192dp round display, in English and German, to PNGs for
 * design review. Opt-in: it runs only with `WEAR_RENDER_DIR` set to an output directory,
 * e.g. `WEAR_RENDER_DIR=$PWD/build/wear-renders ./gradlew :wearApp:testDebugUnitTest --tests '*WearRenderTest'`.
 * Each screen is drawn masked to the round face, and the lists once more in a tall window
 * so every item can be seen.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w192dp-h192dp-round-watch-xhdpi")
class WearRenderTest {
    @get:Rule
    val compose = createComposeRule()

    private val out = System.getenv("WEAR_RENDER_DIR")

    private val state =
        WearState(
            date = "2026-12-01",
            totals = WearMacros(calories = 1460.0, protein = 98.0, carbs = 182.0, fat = 51.0, fiber = 21.0),
            goals = WearMacros(calories = 2200.0, protein = 150.0, carbs = 250.0, fat = 70.0, fiber = 30.0),
            meals = listOf(WearMealTotal("Breakfast", 520.0), WearMealTotal("Lunch", 640.0), WearMealTotal("Dinner", 300.0)),
            mealTypes = listOf("Breakfast", "Lunch", "Dinner", "Snacks"),
            favorites =
                listOf(
                    WearFoodRef("a", "Greek yogurt", 146.0),
                    WearFoodRef("b", "Banana", 107.0),
                    WearFoodRef("c", "Chicken rice bowl", 561.0, isRecipe = true),
                ),
            recents = listOf(WearFoodRef("d", "Rolled oats", 187.0), WearFoodRef("e", "Whey protein shake", 114.0)),
            weight = WearWeightInfo(latestKg = 82.3, latestDate = "2026-12-01", delta7dKg = -0.4),
            sleep = WearSleepInfo(date = "2026-12-01", durationMinutes = 450, quality = 8.0),
        )

    private var screen by mutableStateOf<(@Composable () -> Unit)?>(null)

    @Test
    fun renderEnglish() = render("en", tall = false)

    @Test
    @Config(qualifiers = "de-w192dp-h192dp-round-watch-xhdpi")
    fun renderGerman() = render("de", tall = false)

    /** The lists once more in a tall window, so every item shows. */
    @Test
    @Config(qualifiers = "w192dp-h560dp-notround-watch-xhdpi")
    fun renderEnglishTall() = render("en", tall = true)

    @Test
    @Config(qualifiers = "de-w192dp-h560dp-notround-watch-xhdpi")
    fun renderGermanTall() = render("de", tall = true)

    private fun render(
        lang: String,
        tall: Boolean,
    ) {
        assumeTrue(out != null)
        compose.setContent {
            val current = screen
            WearLedgerTheme {
                Box(Modifier.fillMaxSize().background(WearLedger.ground)) {
                    current?.invoke()
                }
            }
        }
        val suffix = if (tall) "$lang-tall" else lang

        fun shot(
            name: String,
            content: @Composable () -> Unit,
        ) {
            screen = content
            compose.waitForIdle()
            val capture = compose.onRoot().captureToImage().asAndroidBitmap()
            save("$name-$suffix", if (tall) capture else round(capture))
            screen = null
            compose.waitForIdle()
        }
        shot("by-meal") { MealBreakdownPage(state) }
        shot("log") { LogScreen(state, LocalContext.current) }
        shot("log-detail") {
            LogDetailScreen(state.favorites[0], state.mealTypes, sending = false, onCancel = {}, onConfirm = { _, _ -> })
        }
        shot("meal-picker") { MealPicker(state.mealTypes, "Lunch") {} }
        shot("weight") { WeightScreen(state, LocalContext.current) }
        shot("sleep") { SleepScreen(state, LocalContext.current) }
        if (tall) return
        shot("today") { HeadlinePage(state) }
        shot("today-over") { HeadlinePage(state.copy(totals = state.totals.copy(calories = 2412.0))) }
        shot("by-meal-empty") { MealBreakdownPage(state.copy(meals = emptyList())) }
        shot("log-empty") { LogScreen(state.copy(favorites = emptyList(), recents = emptyList()), LocalContext.current) }
        shot("weight-none") { WeightScreen(state.copy(weight = null), LocalContext.current) }
        shot("waiting") { WearApp() }
    }

    /** The capture masked to the round face, on a grey bezel. */
    private fun round(source: Bitmap): Bitmap {
        val size = minOf(source.width, source.height)
        val result = Bitmap.createBitmap(size + 16, size + 16, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(result)
        canvas.drawColor(Color.rgb(0x6B, 0x72, 0x80))
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { shader = BitmapShader(source, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP) }
        canvas.translate(8f, 8f)
        canvas.drawCircle(size / 2f, size / 2f, size / 2f, paint)
        return result
    }

    private fun save(
        name: String,
        bitmap: Bitmap,
    ) {
        File(out).mkdirs()
        File(out, "$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }
}
