package com.bissbilanz.android.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.LocalTextSelectionColors
import androidx.compose.foundation.text.selection.TextSelectionColors
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance

/** The official Nutri-Score letter colours, A to E. */
val NutriScoreColors =
    listOf(Color(0xFF038141), Color(0xFF85BB2F), Color(0xFFFECB02), Color(0xFFEE8100), Color(0xFFE63E11))

/** The NOVA group colours, 1 to 4, as Open Food Facts draws them. */
val NovaColors = listOf(Color(0xFF038141), Color(0xFFFECB02), Color(0xFFEE8100), Color(0xFFE63E11))

/** Readable text on one of the scale colours above. */
fun onScaleColor(background: Color): Color = if (background.luminance() > 0.3f) LightLedgerColors.ink else Color.White

/**
 * Text-safe tones outside the Ledger tokens, resolved per theme. Water sits deliberately
 * outside the macro hues, so a water figure is never mistaken for calories or carbs; the
 * tone clears 4.5:1 against the ground of its own scheme.
 */
@Immutable
data class MacroPalette(
    val water: Color,
)

private val LightMacroPalette = MacroPalette(water = Color(0xFF0E7490))

private val DarkMacroPalette = MacroPalette(water = Color(0xFF22D3EE))

val LocalMacroPalette = staticCompositionLocalOf { LightMacroPalette }

/** True when the app is rendering its dark scheme, for call sites that must branch. */
val LocalIsDarkTheme = staticCompositionLocalOf { false }

object MacroColors {
    val current: MacroPalette
        @Composable
        @ReadOnlyComposable
        get() = LocalMacroPalette.current
}

/**
 * The Material roles derived from the Ledger tokens: ink on ground, no tonal surface
 * containers (every container is the ground, the highest one the raised fill), no
 * elevation tint, hairline dividers and ink outlines.
 */
private fun ledgerColorScheme(c: LedgerColors): ColorScheme {
    val other = if (c.isDark) LightLedgerColors else DarkLedgerColors
    val base = if (c.isDark) darkColorScheme() else lightColorScheme()
    return base.copy(
        primary = c.ink,
        onPrimary = c.onInk,
        primaryContainer = c.ink,
        onPrimaryContainer = c.onInk,
        inversePrimary = other.accent,
        secondary = c.secondary,
        onSecondary = c.onInk,
        secondaryContainer = c.hairline,
        onSecondaryContainer = c.ink,
        tertiary = c.positive,
        onTertiary = c.onInk,
        tertiaryContainer = c.hairline,
        onTertiaryContainer = c.ink,
        background = c.ground,
        onBackground = c.ink,
        surface = c.ground,
        onSurface = c.ink,
        surfaceVariant = c.raised,
        onSurfaceVariant = c.secondary,
        surfaceTint = Color.Transparent,
        inverseSurface = c.ink,
        inverseOnSurface = c.ground,
        error = c.destructive,
        onError = c.onInk,
        errorContainer = c.raised,
        onErrorContainer = c.destructiveOnRaised,
        outline = c.ink,
        outlineVariant = c.hairline,
        scrim = Color.Black,
        surfaceBright = c.ground,
        surfaceDim = c.raised,
        surfaceContainer = c.ground,
        surfaceContainerHigh = c.ground,
        surfaceContainerHighest = c.raised,
        surfaceContainerLow = c.ground,
        surfaceContainerLowest = c.ground,
        primaryFixed = c.ink,
        primaryFixedDim = c.ink,
        onPrimaryFixed = c.onInk,
        onPrimaryFixedVariant = c.onInk,
        secondaryFixed = c.hairline,
        secondaryFixedDim = c.hairline,
        onSecondaryFixed = c.ink,
        onSecondaryFixedVariant = c.ink,
        tertiaryFixed = c.hairline,
        tertiaryFixedDim = c.hairline,
        onTertiaryFixed = c.ink,
        onTertiaryFixedVariant = c.ink,
    )
}

private val LightColorScheme = ledgerColorScheme(LightLedgerColors)
private val DarkColorScheme = ledgerColorScheme(DarkLedgerColors)

private val Control = RoundedCornerShape(Dimens.ControlRadius)
private val Large = RoundedCornerShape(Dimens.LargeRadius)

/**
 * Radius 10 for controls (text fields, menus, chips, snackbars), 12 for everything larger
 * (sheets, dialogs, date pickers, FABs). Buttons and segmented buttons are pill-shaped in
 * Material regardless of this; [com.bissbilanz.android.ui.components.PrimaryButton] and
 * friends set their own.
 */
private val BissbilanzShapes =
    Shapes(
        extraSmall = Control,
        small = Control,
        medium = Large,
        large = Large,
        extraLarge = Large,
        largeIncreased = Large,
        extraLargeIncreased = Large,
        extraExtraLarge = Large,
    )

/** Cards are flat in Ledger: what used to be a card surface is the ground. */
val MaterialTheme.cardSurface: Color
    @Composable
    @ReadOnlyComposable
    get() = Ledger.colors.ground

val MaterialTheme.hairline: Color
    @Composable
    @ReadOnlyComposable
    get() = Ledger.colors.hairline

/**
 * The app theme. Dynamic (wallpaper) colour is deliberately not supported: the app looks the
 * same on every phone and matches iOS.
 */
@Composable
fun BissbilanzTheme(
    darkTheme: Boolean = isAppInDarkTheme(),
    content: @Composable () -> Unit,
) {
    val ledger = if (darkTheme) DarkLedgerColors else LightLedgerColors
    CompositionLocalProvider(
        LocalIsDarkTheme provides darkTheme,
        LocalMacroPalette provides if (darkTheme) DarkMacroPalette else LightMacroPalette,
        LocalLedgerColors provides ledger,
        LocalLedgerTypography provides LedgerTypography(),
    ) {
        MaterialTheme(
            colorScheme = if (darkTheme) DarkColorScheme else LightColorScheme,
            shapes = BissbilanzShapes,
            typography = BissbilanzTypography,
        ) {
            CompositionLocalProvider(
                LocalTextSelectionColors provides
                    TextSelectionColors(handleColor = ledger.ink, backgroundColor = ledger.accent.copy(alpha = 0.3f)),
                content = content,
            )
        }
    }
}
