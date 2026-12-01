package com.bissbilanz.android.ui.theme

import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.sp
import com.bissbilanz.android.R

/**
 * The Ledger design language: the one token source for colours and text styles.
 *
 * Screens read `Ledger.colors.ink`, `Ledger.type.hero` and so on; the Material colour
 * scheme, typography and shapes in [BissbilanzTheme] are derived from the same values,
 * so stock Material components pick up the look without being touched.
 */
val Geist =
    FontFamily(
        Font(R.font.geist_regular, FontWeight.Normal),
        Font(R.font.geist_medium, FontWeight.Medium),
        Font(R.font.geist_semibold, FontWeight.SemiBold),
        Font(R.font.geist_bold, FontWeight.Bold),
    )

val GeistMono =
    FontFamily(
        Font(R.font.geist_mono_regular, FontWeight.Normal),
        Font(R.font.geist_mono_medium, FontWeight.Medium),
        Font(R.font.geist_mono_semibold, FontWeight.SemiBold),
    )

@Immutable
data class LedgerColors(
    /** Screen, bars and sheets. */
    val ground: Color,
    /** Primary text, strong rules, solid buttons. */
    val ink: Color,
    /** Text and icons on a solid ink button. */
    val onInk: Color,
    val secondary: Color,
    /** Disabled text and tertiary icons. */
    val tertiary: Color,
    /** Row dividers, bar tracks, the tab bar's top border. */
    val hairline: Color,
    /** The one filled surface: the expanded row, and a text field fill where one is needed. */
    val raised: Color,
    /** The calorie figure, add icons and links. */
    val accent: Color,
    val protein: Color,
    val carbs: Color,
    val fat: Color,
    val fiber: Color,
    val positive: Color,
    /** The "good" zone of a scale bar. */
    val positiveBand: Color,
    val warning: Color,
    val destructive: Color,
    /** Destructive text on [raised] (an error banner), which needs more contrast than on [ground]. */
    val destructiveOnRaised: Color,
    val isDark: Boolean,
)

val LightLedgerColors =
    LedgerColors(
        ground = Color(0xFFFFFFFF),
        ink = Color(0xFF0E1116),
        onInk = Color(0xFFFFFFFF),
        secondary = Color(0xFF5B6470),
        tertiary = Color(0xFF9AA2AC),
        hairline = Color(0xFFE6E9ED),
        raised = Color(0xFFF3F5F7),
        accent = Color(0xFF1D4ED8),
        protein = Color(0xFFDC2626),
        carbs = Color(0xFFEA580C),
        fat = Color(0xFFEAB308),
        fiber = Color(0xFF16A34A),
        positive = Color(0xFF15803D),
        positiveBand = Color(0xFFBBF7D0),
        warning = Color(0xFFB45309),
        destructive = Color(0xFFDC2626),
        destructiveOnRaised = Color(0xFFB91C1C),
        isDark = false,
    )

val DarkLedgerColors =
    LedgerColors(
        ground = Color(0xFF0C0E11),
        ink = Color(0xFFF2F4F6),
        onInk = Color(0xFF0C0E11),
        secondary = Color(0xFF9BA4AF),
        tertiary = Color(0xFF5D6672),
        hairline = Color(0xFF252A31),
        raised = Color(0xFF171B20),
        accent = Color(0xFF7CA8FF),
        protein = Color(0xFFF87171),
        carbs = Color(0xFFFB923C),
        fat = Color(0xFFFACC15),
        fiber = Color(0xFF4ADE80),
        positive = Color(0xFF4ADE80),
        positiveBand = Color(0xFF14532D),
        warning = Color(0xFFFBBF24),
        destructive = Color(0xFFF87171),
        destructiveOnRaised = Color(0xFFF87171),
        isDark = true,
    )

private val Trimmed =
    LineHeightStyle(alignment = LineHeightStyle.Alignment.Center, trim = LineHeightStyle.Trim.None)

private fun geist(
    size: Int,
    weight: FontWeight,
    lineHeight: Int,
    tracking: TextUnit = 0.sp,
) = TextStyle(
    fontFamily = Geist,
    fontSize = size.sp,
    fontWeight = weight,
    lineHeight = lineHeight.sp,
    letterSpacing = tracking,
    lineHeightStyle = Trimmed,
)

private fun mono(
    size: Int,
    weight: FontWeight,
    lineHeight: Int,
    tracking: TextUnit = 0.sp,
) = TextStyle(
    fontFamily = GeistMono,
    fontSize = size.sp,
    fontWeight = weight,
    lineHeight = lineHeight.sp,
    letterSpacing = tracking,
    lineHeightStyle = Trimmed,
)

/**
 * The Ledger type scale. Every numeric value (calories, grams, percentages, ratios, times,
 * stepper values, ranges like 7d/30d) uses one of the mono styles. Sizes are in sp, so they
 * follow the user's font size setting.
 */
@Immutable
data class LedgerTypography(
    /** The one headline number of a screen (kcal left). Mono 92/500. */
    val hero: TextStyle = mono(92, FontWeight.Medium, 84, (-5).sp),
    /** Headline number of a detail screen. Mono 72/500. */
    val display: TextStyle = mono(72, FontWeight.Medium, 66, (-4).sp),
    /** Section headline numbers (insights). Mono 44/500. */
    val figure: TextStyle = mono(44, FontWeight.Medium, 46, (-2).sp),
    /** The unit or label set on the baseline next to [hero], [display] or [figure]. Geist 17/500. */
    val heroUnit: TextStyle = geist(17, FontWeight.Medium, 22),
    /** Entity name on a detail screen. Geist 30/600. */
    val titleLarge: TextStyle = geist(30, FontWeight.SemiBold, 36, (-0.8).sp),
    /** Screen title. Geist 22/600. */
    val title: TextStyle = geist(22, FontWeight.SemiBold, 28, (-0.4).sp),
    /** Macro column values. Mono 20/500, paired with [valueSuffix]. */
    val value: TextStyle = mono(20, FontWeight.Medium, 26, (-0.5).sp),
    /** The secondary "/150" or " g" after a [value]. Mono 12/500. */
    val valueSuffix: TextStyle = mono(12, FontWeight.Medium, 16),
    /** The calorie figure of an expanded row. Mono 22/500. */
    val emphasis: TextStyle = mono(22, FontWeight.Medium, 28),
    /** Row labels in pickers and lists. Geist 16/400. */
    val body: TextStyle = geist(16, FontWeight.Normal, 22),
    /** Row labels in dense ledgers. Geist 15/400. */
    val bodyDense: TextStyle = geist(15, FontWeight.Normal, 20),
    /** A row label that leads (an expanded row's name). Geist 16/600. */
    val bodyStrong: TextStyle = geist(16, FontWeight.SemiBold, 22),
    /** Right-aligned numbers in dense rows. Mono 14/400. */
    val rowValue: TextStyle = mono(14, FontWeight.Normal, 20),
    /** Right-aligned numbers in picker rows. Mono 15/400. */
    val rowValueLarge: TextStyle = mono(15, FontWeight.Normal, 20),
    /** Section totals. Mono 14/600. */
    val rowTotal: TextStyle = mono(14, FontWeight.SemiBold, 20),
    /** Captions and bar legends. Geist 13/400. */
    val label: TextStyle = geist(13, FontWeight.Normal, 18),
    /** Tab bar items and emphasised captions. Geist 13/500. */
    val labelMedium: TextStyle = geist(13, FontWeight.Medium, 18),
    /** The selected tab bar item. Geist 13/600. */
    val labelStrong: TextStyle = geist(13, FontWeight.SemiBold, 18),
    /** Macro column labels and section statuses. Geist 12/400. */
    val caption: TextStyle = geist(12, FontWeight.Normal, 16),
    /** "P 34 · C 0 · F 2" lines and scale tick labels. Mono 12/400. */
    val meta: TextStyle = mono(12, FontWeight.Normal, 16),
    /** Section headers and the line above a screen title; render through [Eyebrow] for the upper case. Geist 12/600. */
    val eyebrow: TextStyle = geist(12, FontWeight.SemiBold, 16, 1.2.sp),
    /** In-screen underline tabs. Geist 14/500. */
    val tab: TextStyle = geist(14, FontWeight.Medium, 20),
    /** The selected underline tab. Geist 14/600. */
    val tabSelected: TextStyle = geist(14, FontWeight.SemiBold, 20),
    /** Header text actions ("Close", "Edit"). Geist 15/500. */
    val headerAction: TextStyle = geist(15, FontWeight.Medium, 20),
    /** Inline buttons. Geist 15/600. */
    val button: TextStyle = geist(15, FontWeight.SemiBold, 20),
    /** Bottom bar buttons. Geist 16/600. */
    val buttonLarge: TextStyle = geist(16, FontWeight.SemiBold, 22),
    /** Stepper values. Mono 15/500. */
    val stepper: TextStyle = mono(15, FontWeight.Medium, 20),
    /** Segmented range labels (7d, 30d). Mono 13/400; the selected one is drawn at 600. */
    val segment: TextStyle = mono(13, FontWeight.Normal, 18),
)

val LocalLedgerColors = staticCompositionLocalOf { LightLedgerColors }
val LocalLedgerTypography = staticCompositionLocalOf { LedgerTypography() }

object Ledger {
    val colors: LedgerColors
        @Composable
        @ReadOnlyComposable
        get() = LocalLedgerColors.current

    val type: LedgerTypography
        @Composable
        @ReadOnlyComposable
        get() = LocalLedgerTypography.current
}

/**
 * The Ledger tone of one of the app's fixed graphic colours ([ProteinRed], [CaloriesBlue]...),
 * for bars and charts that still receive those constants. Anything else is returned unchanged.
 */
@Composable
@ReadOnlyComposable
fun Color.ledgerTone(): Color {
    val c = Ledger.colors
    return when (this) {
        CaloriesBlue, WeightBlue -> c.accent
        ProteinRed -> c.protein
        CarbsOrange -> c.carbs
        FatYellow -> c.fat
        FiberGreen, TrendGreen -> c.fiber
        else -> this
    }
}
