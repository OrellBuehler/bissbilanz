package com.bissbilanz.android.ui.theme

import androidx.compose.material3.Typography
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.sp

private fun style(
    family: FontFamily,
    size: Int,
    weight: FontWeight,
    lineHeight: Int,
    tracking: TextUnit = 0.sp,
) = TextStyle(
    fontFamily = family,
    fontSize = size.sp,
    fontWeight = weight,
    lineHeight = lineHeight.sp,
    letterSpacing = tracking,
    lineHeightStyle = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None),
)

/**
 * Material's type roles mapped onto the Ledger scale, so stock components (top bars, dialogs,
 * buttons, list items, text fields, tabs) render in Geist without being touched. The display
 * roles are only ever used for big numbers in this app, so they map to Geist Mono figures.
 */
val BissbilanzTypography =
    Typography(
        displayLarge = style(GeistMono, 72, FontWeight.Medium, 72, (-4).sp),
        displayMedium = style(GeistMono, 56, FontWeight.Medium, 58, (-3).sp),
        displaySmall = style(GeistMono, 44, FontWeight.Medium, 46, (-2).sp),
        headlineLarge = style(Geist, 30, FontWeight.SemiBold, 36, (-0.8).sp),
        headlineMedium = style(Geist, 26, FontWeight.SemiBold, 32, (-0.6).sp),
        headlineSmall = style(Geist, 22, FontWeight.SemiBold, 28, (-0.4).sp),
        titleLarge = style(Geist, 22, FontWeight.SemiBold, 28, (-0.4).sp),
        titleMedium = style(Geist, 16, FontWeight.SemiBold, 22),
        titleSmall = style(Geist, 14, FontWeight.SemiBold, 20),
        bodyLarge = style(Geist, 16, FontWeight.Normal, 22),
        bodyMedium = style(Geist, 15, FontWeight.Normal, 20),
        bodySmall = style(Geist, 13, FontWeight.Normal, 18),
        labelLarge = style(Geist, 15, FontWeight.SemiBold, 20),
        labelMedium = style(Geist, 13, FontWeight.Medium, 18),
        labelSmall = style(Geist, 12, FontWeight.Medium, 16),
    )
