package com.bissbilanz.android.screenshots

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.ChevronLeft
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.MoreHoriz
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.outlined.Search
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.todayHero
import com.bissbilanz.android.ui.components.BottomActionBar
import com.bissbilanz.android.ui.components.CalorieSplitBar
import com.bissbilanz.android.ui.components.ChoiceRow
import com.bissbilanz.android.ui.components.DestructiveButton
import com.bissbilanz.android.ui.components.EmptyState
import com.bissbilanz.android.ui.components.ExpandedBlock
import com.bissbilanz.android.ui.components.GramsMacroColumns
import com.bissbilanz.android.ui.components.HeaderIconAction
import com.bissbilanz.android.ui.components.HeaderTextAction
import com.bissbilanz.android.ui.components.HeroFigure
import com.bissbilanz.android.ui.components.HeroNumberBlock
import com.bissbilanz.android.ui.components.LedgerBar
import com.bissbilanz.android.ui.components.LedgerDetailRow
import com.bissbilanz.android.ui.components.LedgerFilterChip
import com.bissbilanz.android.ui.components.LedgerNotice
import com.bissbilanz.android.ui.components.LedgerPickRow
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.LedgerSearchField
import com.bissbilanz.android.ui.components.LedgerTextField
import com.bissbilanz.android.ui.components.MacroColumn
import com.bissbilanz.android.ui.components.MacroColumns
import com.bissbilanz.android.ui.components.MacroSplitBar
import com.bissbilanz.android.ui.components.MealLedger
import com.bissbilanz.android.ui.components.NoticeTone
import com.bissbilanz.android.ui.components.NumberFieldRow
import com.bissbilanz.android.ui.components.PickerRow
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.ScaleBar
import com.bissbilanz.android.ui.components.ScaleTick
import com.bissbilanz.android.ui.components.ScreenHeader
import com.bissbilanz.android.ui.components.SecondaryButton
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.SectionIconAction
import com.bissbilanz.android.ui.components.SectionStatus
import com.bissbilanz.android.ui.components.SectionTextAction
import com.bissbilanz.android.ui.components.SegmentedRange
import com.bissbilanz.android.ui.components.SettingNavRow
import com.bissbilanz.android.ui.components.SettingToggleRow
import com.bissbilanz.android.ui.components.ShareCaption
import com.bissbilanz.android.ui.components.SplitSegment
import com.bissbilanz.android.ui.components.Stepper
import com.bissbilanz.android.ui.components.TertiaryButton
import com.bissbilanz.android.ui.components.TodayHeadline
import com.bissbilanz.android.ui.components.UnderlineTabs
import com.bissbilanz.android.ui.components.horizontalBleed
import com.bissbilanz.android.ui.components.insights.InsightBarRow
import com.bissbilanz.android.ui.components.insights.InsightFigure
import com.bissbilanz.android.ui.components.macroLine
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.model.Entry
import com.github.takahirom.roborazzi.captureRoboImage
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.util.TimeZone as JavaTimeZone

/**
 * The Ledger building blocks (the Compose twins of the web's `$lib/components/ledger/`), one
 * gallery per group, in the light and the dark theme. A golden is as tall as its gallery; the
 * [TALL] window leaves room for blocks added later instead of clipping them.
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [31], application = ScreenshotApp::class, qualifiers = TALL)
class LedgerComponentsScreenshotTest(
    private val theme: String,
) {
    private fun gallery(
        name: String,
        content: @Composable ColumnScope.() -> Unit,
    ) {
        captureRoboImage("components/${name}_$theme.png") {
            BissbilanzTheme(darkTheme = theme == "dark") {
                Column(
                    modifier =
                        Modifier
                            .fillMaxWidth()
                            .background(Ledger.colors.ground)
                            .padding(horizontal = Dimens.ScreenPadding, vertical = 20.dp),
                    verticalArrangement = Arrangement.spacedBy(20.dp),
                    content = content,
                )
            }
        }
    }

    @Test
    fun headers() =
        gallery("headers") {
            ScreenHeader(title = "Today", eyebrow = "Monday, 30 Nov") {
                HeaderIconAction(Icons.Default.ChevronLeft, "Previous day", {})
                HeaderIconAction(Icons.Default.ChevronRight, "Next day", {}, enabled = false)
                HeaderTextAction("Edit", {})
            }
            ScreenHeader(title = "Dinner", eyebrow = "Log to") {
                HeaderIconAction(Icons.Default.MoreHoriz, "More", {})
                HeaderTextAction("Close", {}, dismiss = true)
            }
            SectionHeader("Breakfast", "541") {
                SectionIconAction(Icons.Default.Add, "Add to breakfast", {}, tint = Ledger.colors.accent)
            }
            SectionHeader("Goal adherence") { SectionStatus("31 days with entries") }
            SectionHeader("Omega ratio") { SectionStatus("Optimal", color = Ledger.colors.positive) }
            SectionHeader("Favorites") { SectionTextAction("View all", {}) }
            UnderlineTabs(listOf("Overview", "Nutrition", "Weight", "Sleep"), selectedIndex = 0, onSelect = {})
        }

    @Test
    fun rows() =
        gallery("rows") {
            Column {
                LedgerRow("Rolled oats", value = "224", suffix = "1.2×")
                LedgerRow("Greek yogurt", value = "146", suffix = "Alpenhof")
                LedgerRow("A very long food name that has to wrap onto a second line here", value = "1 250")
                PickerRow("Started", "06:48", {})
                ChoiceRow("Meal", "Dinner", listOf("Breakfast" to 0, "Dinner" to 1), onSelect = {})
                LedgerDetailRow(
                    "11/29/2026",
                    subtitle = "18:30 – 10:54 · 16h target",
                    value = "16:24:00",
                    valueColor = Ledger.colors.positive,
                )
                LedgerPickRow(
                    name = "Greek yogurt",
                    brand = "Alpenhof",
                    meta = macroLine(14.0, 6.0, 8.0),
                    calories = "146",
                    onClick = {},
                    onAdd = {},
                    addDescription = "Log",
                )
                LedgerPickRow(
                    name = "Basmati rice",
                    meta = macroLine(6.0, 58.0, 1.0),
                    calories = "263",
                    onClick = {},
                    onAdd = {},
                    enabled = false,
                )
                SettingNavRow("Reminders", {}, value = "3")
                SettingToggleRow("Show fasting card", checked = true, onCheckedChange = {}, supportingText = "On the Today screen")
                NumberFieldRow("Calories", "2200", {}, suffix = "kcal")
            }
        }

    private fun entry(
        id: String,
        name: String,
        calories: Double,
        eatenAt: String?,
        servings: Double = 1.0,
    ) = Entry(
        id = id,
        mealType = "breakfast",
        servings = servings,
        date = "2026-11-30",
        quickName = name,
        quickCalories = calories,
        eatenAt = eatenAt,
    )

    @Test
    fun entries() {
        val zone = JavaTimeZone.getDefault()
        JavaTimeZone.setDefault(JavaTimeZone.getTimeZone("Europe/Zurich"))
        try {
            gallery("entries") {
                MealLedger(
                    mealType = "breakfast",
                    entries =
                        listOf(
                            entry("e1", "Rolled oats", 186.67, "2026-11-30T06:10:00Z", servings = 1.2),
                            entry("e2", "Greek yogurt", 146.0, "2026-11-30T06:12:00Z"),
                            entry("e3", "Espresso", 3.0, null),
                            entry("e4", "A very long food name that has to wrap onto a second line here", 1250.0, "2026-11-30T11:40:00Z"),
                        ),
                    onEntryClick = {},
                    onAddClick = {},
                )
            }
        } finally {
            JavaTimeZone.setDefault(zone)
        }
    }

    @Test
    fun figures() =
        gallery("figures") {
            HeroNumberBlock("199", "kcal left", 0.91f, "2001 eaten", "2200 goal")
            MacroColumns(
                listOf(
                    MacroColumn("Protein", "134", "/150", Ledger.colors.protein, 134f / 150),
                    MacroColumn("Carbs", "201", "/240", Ledger.colors.carbs, 201f / 240),
                    MacroColumn("Fat", "67", "/70", Ledger.colors.fat, 67f / 70),
                    MacroColumn("Fiber", "31", "/30", Ledger.colors.fiber, 1f),
                ),
            )
            HeroFigure("260", "kcal", style = Ledger.type.display)
            CalorieSplitBar(protein = 25.0, carbs = 0.0, fat = 17.5)
            GramsMacroColumns(protein = 25.0, carbs = 0.0, fat = 17.5, fiber = 0.0)
            MacroSplitBar(
                listOf(
                    SplitSegment(0.27f, Ledger.colors.protein),
                    SplitSegment(0.40f, Ledger.colors.carbs),
                    SplitSegment(0.33f, Ledger.colors.fat),
                ),
                contentDescription = "Protein 27%, carbs 40%, fat 33%",
            )
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                ShareCaption("Protein", "27%")
                ShareCaption("Carbs", "40%")
                ShareCaption("Fat", "33%")
            }
            ScaleBar(
                marker = 0.62f,
                contentDescription = "Score 62",
                bandStart = 0.5f,
                bandEnd = 0.8f,
                ticks = listOf(ScaleTick(0f, "0"), ScaleTick(0.5f, "50"), ScaleTick(1f, "100")),
            )
            LedgerBar(progress = 0.4f, color = Ledger.colors.ink)
            InsightFigure("61%", "95 of 155 daily goals met", aside = listOf("ω-3 2.4 g/day"))
            Column {
                InsightBarRow("Protein", "134 g", 0.89f, caption = "27 of 31 days", color = Ledger.colors.protein)
                InsightBarRow("Fiber", "31 g", 1f, suffix = "avg daily", color = Ledger.colors.fiber, divider = false)
            }
        }

    /** Today's big number in each mode, over the goal and under it, and without a goal. */
    @Test
    fun todayHeadline() =
        gallery("today_headline") {
            TodayHeadline(todayHero(mode = "remaining", eaten = 2350.0, goal = 2000.0, activityBonus = 0), onSetGoal = {})
            TodayHeadline(todayHero(mode = "eaten", eaten = 2350.0, goal = 2000.0, activityBonus = 0), onSetGoal = {})
            TodayHeadline(todayHero(mode = "budget", eaten = 2350.0, goal = 2000.0, activityBonus = 0), onSetGoal = {})
            TodayHeadline(todayHero(mode = "budget", eaten = 1500.0, goal = 2000.0, activityBonus = 0), onSetGoal = {})
            TodayHeadline(todayHero(mode = "remaining", eaten = 1234.0, goal = null, activityBonus = 0), onSetGoal = {})
        }

    @Test
    fun controls() =
        gallery("controls") {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                PrimaryButton("Save", {})
                SecondaryButton("Cancel", {})
                TertiaryButton("Skip", {})
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                DestructiveButton("Delete", {})
                PrimaryButton("Disabled", {}, enabled = false)
            }
            Stepper("1.5", {}, {}, "Fewer servings", "More servings", suffix = " ×")
            SegmentedRange(listOf("7d", "30d", "90d"), selectedIndex = 1, onSelect = {})
            val wide = Modifier.fillMaxWidth()
            LedgerSearchField("", {}, placeholder = "Search foods…", leadingIcon = Icons.Outlined.Search, modifier = wide)
            LedgerSearchField("rice", {}, placeholder = "Search foods…", leadingIcon = Icons.Outlined.Search, modifier = wide)
            LedgerTextField("Salmon fillet", {}, label = "Name", modifier = wide)
            LedgerTextField("", {}, label = "Brand", placeholder = "Optional", supportingText = "Shown under the name", modifier = wide)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                LedgerFilterChip(selected = true, onClick = {}, label = "Favorites", count = "6")
                LedgerFilterChip(selected = false, onClick = {}, label = "Recipes", count = "2")
            }
            BottomActionBar(Modifier.horizontalBleed(Dimens.ScreenPadding)) {
                Stepper("125", {}, {}, "Less", "More", height = Dimens.BarButtonHeight, suffix = " g")
                PrimaryButton("Log to Dinner", {}, modifier = Modifier.weight(1f), large = true)
            }
        }

    @Test
    fun feedback() =
        gallery("feedback") {
            LedgerNotice("Logged on another device while you were offline.", title = "Sync conflict", tone = NoticeTone.Problem)
            LedgerNotice("Health Connect has no weight for today yet.", icon = Icons.Outlined.Info, tone = NoticeTone.Warning)
            LedgerNotice("Long-press a food to add it to your favorites.", onDismiss = {}, dismissDescription = "Dismiss")
            ExpandedBlock {
                LedgerRow("Calendar", value = "30 Nov", divider = false)
                Stepper("1", {}, {}, "Fewer servings", "More servings", suffix = " ×")
            }
            Box(Modifier.height(220.dp)) {
                EmptyState("Nothing logged for this day yet.", icon = Icons.Outlined.Restaurant)
            }
            Box(Modifier.height(200.dp)) {
                EmptyState("No reminders", icon = Icons.Default.CalendarMonth) { TertiaryButton("Add reminder", {}) }
            }
        }

    companion object {
        @JvmStatic
        @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
        fun themes() = listOf(arrayOf("light"), arrayOf("dark"))
    }
}
