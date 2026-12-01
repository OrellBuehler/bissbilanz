package com.bissbilanz.wear.ui

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material.Colors
import androidx.wear.compose.material.MaterialTheme
import androidx.wear.compose.material.Shapes
import androidx.wear.compose.material.Typography
import com.bissbilanz.wear.R

/**
 * The Ledger design on the watch: always the dark tokens of the phone app's Ledger.kt, on
 * true black, the ground a watch expects for battery and burn-in. Colour is as rare as on the
 * phone: the accent marks the calorie figure, macro colours only fill thin bars.
 */
object WearLedger {
    val ground = Color.Black
    val ink = Color(0xFFF2F4F6)
    val onInk = Color(0xFF0C0E11)
    val secondary = Color(0xFF9BA4AF)
    val tertiary = Color(0xFF5D6672)
    val hairline = Color(0xFF252A31)
    val raised = Color(0xFF171B20)
    val accent = Color(0xFF7CA8FF)
    val protein = Color(0xFFF87171)
    val carbs = Color(0xFFFB923C)
    val fat = Color(0xFFFACC15)
    val fiber = Color(0xFF4ADE80)
    val positive = Color(0xFF4ADE80)
    val destructive = Color(0xFFF87171)
}

val Geist =
    FontFamily(
        Font(R.font.geist_regular, FontWeight.Normal),
        Font(R.font.geist_medium, FontWeight.Medium),
        Font(R.font.geist_semibold, FontWeight.SemiBold),
    )

val GeistMono =
    FontFamily(
        Font(R.font.geist_mono_regular, FontWeight.Normal),
        Font(R.font.geist_mono_medium, FontWeight.Medium),
    )

private fun geist(
    size: Int,
    weight: FontWeight,
    lineHeight: Int,
    tracking: TextUnit = 0.sp,
) = TextStyle(fontFamily = Geist, fontSize = size.sp, fontWeight = weight, lineHeight = lineHeight.sp, letterSpacing = tracking)

private fun mono(
    size: Int,
    weight: FontWeight,
    lineHeight: Int,
    tracking: TextUnit = 0.sp,
) = TextStyle(fontFamily = GeistMono, fontSize = size.sp, fontWeight = weight, lineHeight = lineHeight.sp, letterSpacing = tracking)

/**
 * The Ledger type scale at watch size: Geist for text, Geist Mono for every number. Sizes are
 * in sp, so they follow the watch's font size setting.
 */
object WearType {
    /** The calories-left figure. */
    val hero = mono(40, FontWeight.Medium, 40, (-1.6).sp)

    /** The headline number of the weight and sleep pages. */
    val figure = mono(30, FontWeight.Medium, 34, (-1).sp)

    /** Stepper values. */
    val stepper = mono(18, FontWeight.Medium, 22)

    /** Macro values under the hero. */
    val value = mono(13, FontWeight.Medium, 16)

    /** Right-aligned and secondary numbers in rows: "520", "146 kcal". */
    val rowValue = mono(13, FontWeight.Normal, 16)

    /** "1460 / 2200 kcal", "−0.3 kg / 7d". */
    val meta = mono(12, FontWeight.Normal, 16)

    /** A food's name at the top of its log page. */
    val title = geist(16, FontWeight.SemiBold, 20, (-0.2).sp)

    /** Row labels. */
    val body = geist(15, FontWeight.Normal, 19)

    /** The unit beside or under a figure: "kcal left". */
    val unit = geist(13, FontWeight.Medium, 16)

    /** Captions and status lines. */
    val label = geist(12, FontWeight.Normal, 16)

    /** The P / C / F / Fb over the macro bars of the Today page. */
    val macroLabel = geist(11, FontWeight.Normal, 13)

    /** Section headers and the line above a page's figure; render through [WearEyebrow]. */
    val eyebrow = geist(11, FontWeight.SemiBold, 14, 1.1.sp)

    /** Chip and button labels. */
    val button = geist(15, FontWeight.SemiBold, 19)
}

private val LedgerColors =
    Colors(
        primary = WearLedger.ink,
        primaryVariant = WearLedger.ink,
        secondary = WearLedger.accent,
        secondaryVariant = WearLedger.accent,
        background = WearLedger.ground,
        surface = WearLedger.raised,
        error = WearLedger.destructive,
        onPrimary = WearLedger.onInk,
        onSecondary = WearLedger.onInk,
        onBackground = WearLedger.ink,
        onSurface = WearLedger.ink,
        onSurfaceVariant = WearLedger.secondary,
        onError = WearLedger.onInk,
    )

private val LedgerTypography =
    Typography(
        defaultFontFamily = Geist,
        display1 = WearType.hero,
        display2 = mono(34, FontWeight.Medium, 38, (-1.2).sp),
        display3 = WearType.figure,
        title1 = geist(20, FontWeight.SemiBold, 24, (-0.3).sp),
        title2 = geist(17, FontWeight.SemiBold, 21),
        title3 = WearType.title,
        body1 = WearType.body,
        body2 = geist(14, FontWeight.Normal, 18),
        button = WearType.button,
        caption1 = geist(13, FontWeight.Medium, 17),
        caption2 = WearType.label,
        caption3 = geist(11, FontWeight.Medium, 14),
    )

/** Radius 10 for small controls, 12 for chips and the stepper, as on the phone. */
private val LedgerShapes =
    Shapes(
        small = RoundedCornerShape(10.dp),
        medium = RoundedCornerShape(12.dp),
        large = RoundedCornerShape(12.dp),
    )

/** The Wear Material theme with the Ledger colours, type and shapes. */
@Composable
fun WearLedgerTheme(content: @Composable () -> Unit) {
    MaterialTheme(colors = LedgerColors, typography = LedgerTypography, shapes = LedgerShapes, content = content)
}
