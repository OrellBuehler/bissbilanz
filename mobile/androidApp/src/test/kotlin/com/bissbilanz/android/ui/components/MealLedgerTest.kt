package com.bissbilanz.android.ui.components

import android.app.Application
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.unit.Density
import com.bissbilanz.android.ui.screens.EntryListItem
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.model.Entry
import kotlinx.datetime.TimeZone
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import java.util.TimeZone as JavaTimeZone

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [31], application = MealLedgerTest.TestApp::class)
class MealLedgerTest {
    class TestApp : Application()

    @get:Rule
    val compose = createComposeRule()

    private val zone = JavaTimeZone.getDefault()

    @Before
    fun zurich() {
        JavaTimeZone.setDefault(JavaTimeZone.getTimeZone("Europe/Zurich"))
    }

    @After
    fun restoreZone() {
        JavaTimeZone.setDefault(zone)
    }

    private fun entry(
        id: String,
        name: String,
        calories: Double,
        eatenAt: String?,
        createdAt: String? = null,
    ) = Entry(
        id = id,
        mealType = "breakfast",
        servings = 1.0,
        date = "2026-11-30",
        quickName = name,
        quickCalories = calories,
        eatenAt = eatenAt,
        createdAt = createdAt,
    )

    private val oats = entry("e1", "Rolled oats", 224.0, "2026-11-30T06:10:00Z")
    private val espresso = entry("e2", "Espresso", 3.0, null)
    private val longName = "A very long food name that has to wrap onto a second line here"
    private val stew = entry("e3", longName, 1250.0, "2026-11-30T11:40:00.000Z")
    private val feast = entry("e6", "Feast", 12500.0, "2026-11-30T18:00:00Z")

    private fun show(
        fontScale: Float = 1f,
        content: @Composable () -> Unit,
    ) {
        compose.setContent {
            val density = LocalDensity.current
            CompositionLocalProvider(LocalDensity provides Density(density.density, fontScale)) {
                BissbilanzTheme { content() }
            }
        }
        compose.waitForIdle()
    }

    private fun bounds(text: String) = compose.onNodeWithText(text, useUnmergedTree = true).getUnclippedBoundsInRoot()

    @Test
    fun aRowShowsWhenTheEntryWasEatenBesideItsCaloriesAndSaysSo() {
        show { MealLedger("breakfast", listOf(oats, espresso), onEntryClick = {}, onAddClick = {}) }

        assertTrue(bounds("07:10").right <= bounds("224").left)
        compose
            .onNode(hasClickAction() and hasText("Rolled oats", substring = true))
            .assert(hasContentDescription("Eaten at 07:10"))
    }

    @Test
    fun anEntryWithoutATimeShowsNoneAndKeepsTheColumnsAligned() {
        show { MealLedger("breakfast", listOf(oats, espresso, stew), onEntryClick = {}, onAddClick = {}) }

        compose
            .onNode(
                hasClickAction() and hasText("Espresso", substring = true),
            ).assert(hasContentDescription("Eaten at", substring = true).not())
        assertEquals(bounds("224").right, bounds("3").right)
        assertEquals(bounds("224").right, bounds("1250").right)
        assertEquals(bounds("07:10").left, bounds("12:40").left)
        assertEquals(bounds("Rolled oats").right, bounds("Espresso").right)
    }

    @Test
    fun aFiveDigitCalorieValueDoesNotMoveTheTimeColumn() {
        show { MealLedger("breakfast", listOf(oats, feast), onEntryClick = {}, onAddClick = {}) }

        assertEquals(bounds("07:10").left, bounds("19:00").left)
        assertEquals(bounds("224").right, bounds("12500").right)
        assertTrue(bounds("19:00").right <= bounds("12500").left)
    }

    @Test
    fun anEntryEatenOnAnotherDayThanItIsLoggedForShowsNoTime() {
        val backdated = entry("e7", "Late snack", 120.0, "2026-12-01T09:00:00Z")
        show { MealLedger("breakfast", listOf(oats, backdated), onEntryClick = {}, onAddClick = {}) }

        compose.onNodeWithText("10:00", useUnmergedTree = true).assertDoesNotExist()
        compose
            .onNode(hasClickAction() and hasText("Late snack", substring = true))
            .assert(hasContentDescription("Eaten at", substring = true).not())
        assertEquals(bounds("224").right, bounds("120").right)
    }

    @Test
    fun theDayLogShowsTheTimeToo() {
        show { EntryListItem(oats, onClick = {}) }

        compose.onNode(hasClickAction() and hasText("Rolled oats", substring = true)).assert(hasContentDescription("Eaten at 07:10"))
    }

    @Test
    fun atTwiceTheFontSizeALongNameWrapsAndTheTimeAndCaloriesStayOnScreen() {
        show(fontScale = 2f) { Column { MealLedger("breakfast", listOf(stew, espresso), onEntryClick = {}, onAddClick = {}) } }

        val width = compose.onNode(isRoot()).getUnclippedBoundsInRoot().right
        assertTrue(bounds("1250").right <= width)
        assertTrue(bounds("12:40").right <= bounds("1250").left)
        assertTrue(bounds(longName).right <= bounds("12:40").left)
        assertEquals(bounds("1250").right, bounds("3").right)
    }

    @Test
    fun anEntryWithoutAnEatenTimeShowsWhenItWasLogged() {
        val zurich = TimeZone.of("Europe/Zurich")

        assertEquals("07:10", oats.eatenTime(zurich))
        assertEquals("18:05", entry("e4", "Tea", 2.0, null, createdAt = "2026-11-30T17:05:00Z").eatenTime(zurich))
        assertEquals("07:10", oats.copy(createdAt = "2026-11-30T17:05:00Z").eatenTime(zurich))
        assertNull(espresso.eatenTime(zurich))
        assertNull(entry("e5", "Tea", 2.0, "soon").eatenTime(zurich))
        assertNull(entry("e8", "Tea", 2.0, null, createdAt = "2026-12-01T07:00:00Z").eatenTime(zurich))
        assertEquals("00:30", entry("e9", "Tea", 2.0, "2026-11-29T23:30:00Z").eatenTime(zurich))
        assertNull(entry("e9", "Tea", 2.0, "2026-11-29T23:30:00Z").eatenTime(TimeZone.UTC))
    }
}
