package com.bissbilanz.android.widget

import android.app.Application
import android.content.Context
import androidx.compose.ui.graphics.toArgb
import androidx.test.core.app.ApplicationProvider
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.DarkLedgerColors
import com.bissbilanz.android.ui.theme.LedgerColors
import com.bissbilanz.android.ui.theme.LightLedgerColors
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import kotlin.test.assertEquals

/**
 * The widgets' XML parts (picker previews, loading layouts, button shapes) read the Ledger
 * tokens from colour resources, since XML cannot reach Ledger.kt. This keeps the copies equal
 * to the tokens in both themes.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = WidgetColorResourcesTest.TestApp::class)
class WidgetColorResourcesTest {
    class TestApp : Application()

    private val context: Context get() = ApplicationProvider.getApplicationContext()

    @Test
    fun lightResourcesMatchTheLightTokens() = assertMatches(LightLedgerColors)

    @Test
    @Config(qualifiers = "night")
    fun nightResourcesMatchTheDarkTokens() = assertMatches(DarkLedgerColors)

    private fun assertMatches(tokens: LedgerColors) {
        val pairs =
            mapOf(
                R.color.widget_ground to tokens.ground,
                R.color.widget_ink to tokens.ink,
                R.color.widget_on_ink to tokens.onInk,
                R.color.widget_secondary to tokens.secondary,
                R.color.widget_hairline to tokens.hairline,
                R.color.widget_raised to tokens.raised,
                R.color.widget_accent to tokens.accent,
                R.color.widget_protein to tokens.protein,
                R.color.widget_carbs to tokens.carbs,
                R.color.widget_fat to tokens.fat,
                R.color.widget_fiber to tokens.fiber,
            )
        pairs.forEach { (resource, token) ->
            assertEquals(token.toArgb(), context.getColor(resource), context.resources.getResourceEntryName(resource))
        }
    }
}
