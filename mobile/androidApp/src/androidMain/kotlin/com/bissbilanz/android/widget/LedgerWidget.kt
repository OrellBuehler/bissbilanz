package com.bissbilanz.android.widget

import android.content.Context
import android.graphics.Paint
import android.graphics.Typeface
import android.util.TypedValue
import android.widget.RemoteViews
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.ColorFilter
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.action.Action
import androidx.glance.action.clickable
import androidx.glance.appwidget.AndroidRemoteViews
import androidx.glance.appwidget.appWidgetBackground
import androidx.glance.appwidget.cornerRadius
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.ColumnScope
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.FontFamily
import androidx.glance.text.Text
import androidx.glance.text.TextAlign
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.DarkLedgerColors
import com.bissbilanz.android.ui.theme.LedgerColors
import com.bissbilanz.android.ui.theme.LightLedgerColors
import androidx.glance.color.ColorProvider as dayNight

/**
 * The Ledger tokens for the home-screen widgets: each one the app's light and dark value
 * as a pair the launcher switches with the system theme, so a widget matches the app
 * instead of taking the wallpaper's dynamic colours.
 */
internal object WidgetColors {
    val ground = token { ground }
    val ink = token { ink }
    val onInk = token { onInk }
    val secondary = token { secondary }
    val hairline = token { hairline }
    val accent = token { accent }
    val protein = token { protein }
    val carbs = token { carbs }
    val fat = token { fat }
    val fiber = token { fiber }
    val positive = token { positive }
    val destructive = token { destructive }

    private fun token(pick: LedgerColors.() -> Color): ColorProvider =
        dayNight(day = LightLedgerColors.pick(), night = DarkLedgerColors.pick())
}

/**
 * The Ledger type scale at widget size.
 *
 * A widget is drawn by the launcher from RemoteViews, and a RemoteViews text can only name a
 * platform font family: the launcher loads layouts in a restricted context that ignores font
 * resources, and Glance passes the family as a name. So the bundled Geist faces cannot be
 * used here. Figures take the platform monospace (Droid Sans Mono, tabular like Geist Mono)
 * and text the platform sans, at the Ledger sizes scaled to the widget; "sans-serif-medium"
 * stands in for Geist's 500/600, since Glance draws its own Medium weight as bold.
 */
internal object WidgetType {
    private val Medium = FontFamily("sans-serif-medium")

    /** Average advance of a platform monospace digit, in em. */
    const val MONO_ADVANCE = 0.6f

    fun figure(
        size: TextUnit,
        color: ColorProvider = WidgetColors.accent,
    ) = TextStyle(color = color, fontSize = size, fontFamily = FontFamily.Monospace)

    /** "kcal left" on the hero number's baseline. */
    fun unit(size: TextUnit = 14.sp) = TextStyle(color = WidgetColors.ink, fontSize = size, fontFamily = Medium)

    /** Macro column values and row figures. */
    fun value(
        size: TextUnit = 15.sp,
        color: ColorProvider = WidgetColors.ink,
    ) = TextStyle(color = color, fontSize = size, fontFamily = FontFamily.Monospace)

    /** The secondary "/150" after a value. */
    fun suffix(size: TextUnit = 10.sp) = TextStyle(color = WidgetColors.secondary, fontSize = size, fontFamily = FontFamily.Monospace)

    /** Right-aligned numbers in a row: mono, secondary. */
    fun rowValue(color: ColorProvider = WidgetColors.secondary) =
        TextStyle(color = color, fontSize = 13.sp, fontFamily = FontFamily.Monospace)

    /** Row labels. */
    fun body(color: ColorProvider = WidgetColors.ink) = TextStyle(color = color, fontSize = 14.sp)

    /** Captions, column labels and bar legends. */
    fun label(
        color: ColorProvider = WidgetColors.secondary,
        align: TextAlign = TextAlign.Start,
    ) = TextStyle(color = color, fontSize = 12.sp, textAlign = align)

    fun button() = TextStyle(color = WidgetColors.onInk, fontSize = 14.sp, fontFamily = Medium, textAlign = TextAlign.Center)
}

internal object WidgetDimens {
    val PaddingH = 16.dp
    val PaddingV = 14.dp
    val HeroBar = 6.dp
    val MacroBar = 4.dp
    val ColumnGap = 10.dp
    val ButtonHeight = 40.dp
    val SmallButton = 36.dp
    val Glyph = 20.dp
}

/**
 * The widget's own surface: the ground colour, edge to edge, with the launcher's corner
 * radius. [onClick] makes the whole widget a tap target.
 */
@Composable
internal fun WidgetSurface(
    onClick: Action?,
    modifier: GlanceModifier = GlanceModifier,
    horizontalAlignment: Alignment.Horizontal = Alignment.Start,
    verticalAlignment: Alignment.Vertical = Alignment.Top,
    content: @Composable ColumnScope.() -> Unit,
) {
    val base =
        GlanceModifier
            .fillMaxSize()
            .appWidgetBackground()
            .cornerRadius(R.dimen.widget_corner_radius)
            .background(WidgetColors.ground)
    Column(
        modifier = (if (onClick != null) base.clickable(onClick) else base).then(modifier),
        horizontalAlignment = horizontalAlignment,
        verticalAlignment = verticalAlignment,
        content = content,
    )
}

/**
 * Upper-case, tracked caption: the line above a widget's headline. Glance's own text has no
 * letter spacing, so this one is a small RemoteViews layout with the Ledger tracking.
 */
@Composable
internal fun WidgetEyebrow(
    context: Context,
    text: String,
    modifier: GlanceModifier = GlanceModifier,
) {
    val locale = context.resources.configuration.locales[0]
    val views =
        RemoteViews(context.packageName, R.layout.widget_eyebrow).apply {
            setTextViewText(R.id.widget_eyebrow_text, text.uppercase(locale))
        }
    // In its own row: placed straight into a full-size column, the embedded view took the
    // column's whole height and pushed everything after it out of the widget.
    Row(modifier = modifier) {
        AndroidRemoteViews(views)
    }
}

/** A 1dp hairline across the widget. */
@Composable
internal fun WidgetHairline() {
    Spacer(modifier = GlanceModifier.fillMaxWidth().height(1.dp).background(WidgetColors.hairline))
}

/**
 * A thin progress bar: hairline track and [color] fill with rounded ends. Glance has no
 * fractional width, so the track is [width] wide and the fill a share of it; callers pass the
 * width they lay out with (the widgets that draw bars use exact sizes).
 */
@Composable
internal fun WidgetBar(
    progress: Float,
    width: Dp,
    color: ColorProvider,
    height: Dp = WidgetDimens.MacroBar,
) {
    val fill = width * progress.coerceIn(0f, 1f)
    Box(
        modifier =
            GlanceModifier
                .width(width)
                .height(height)
                .cornerRadius(height / 2)
                .background(WidgetColors.hairline),
    ) {
        if (fill >= 1.dp) {
            Spacer(
                modifier =
                    GlanceModifier
                        .width(fill)
                        .height(height)
                        .cornerRadius(height / 2)
                        .background(color),
            )
        }
    }
}

/**
 * The hero figure with its unit set on the same baseline: "740 kcal left". Glance cannot align
 * baselines, so both sit on the bottom and the unit is lifted by the difference between the
 * two faces' descents.
 */
@Composable
internal fun WidgetHeroFigure(
    context: Context,
    value: String,
    unit: String,
    size: TextUnit,
    color: ColorProvider,
    unitSize: TextUnit = 14.sp,
) {
    Row(verticalAlignment = Alignment.Bottom) {
        Text(text = value, style = WidgetType.figure(size, color), maxLines = 1)
        Spacer(modifier = GlanceModifier.width(8.dp))
        Text(
            text = unit,
            style = WidgetType.unit(unitSize),
            maxLines = 1,
            modifier = GlanceModifier.padding(bottom = baselineLift(context, size.value, unitSize.value)).defaultWeight(),
        )
    }
}

/**
 * How far a [smallSp] text standing on the bottom of a row must be lifted so its baseline
 * meets that of a [bigSp] monospace figure beside it. Text views keep the font's full bottom
 * extent below the baseline, which grows with the size. The small text is the medium sans of
 * a unit, or with [smallMono] the monospace of a "/goal" suffix.
 */
internal fun baselineLift(
    context: Context,
    bigSp: Float,
    smallSp: Float,
    smallMono: Boolean = false,
): Dp {
    val metrics = context.resources.displayMetrics

    fun bottomPx(
        typeface: Typeface,
        sp: Float,
    ): Float =
        Paint()
            .apply {
                this.typeface = typeface
                textSize = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp, metrics)
            }.fontMetrics.bottom
    val small = if (smallMono) Typeface.MONOSPACE else Typeface.create("sans-serif-medium", Typeface.NORMAL)
    val lift = bottomPx(Typeface.MONOSPACE, bigSp) - bottomPx(small, smallSp)
    return (lift / metrics.density).coerceAtLeast(0f).dp
}

/** Ledger's primary button: solid ink, on-ink text, radius 10 like the app's inline buttons. */
@Composable
internal fun WidgetButton(
    text: String,
    onClick: Action,
    modifier: GlanceModifier = GlanceModifier,
) {
    Box(
        modifier =
            modifier
                .height(WidgetDimens.ButtonHeight)
                .background(ImageProvider(R.drawable.widget_button_primary))
                .cornerRadius(10.dp)
                .clickable(onClick),
        contentAlignment = Alignment.Center,
    ) {
        Text(text = text, style = WidgetType.button(), maxLines = 1)
    }
}

/** A square icon button in the primary (solid ink) or secondary (ink outline) look. */
@Composable
internal fun WidgetIconButton(
    icon: Int,
    contentDescription: String?,
    size: Dp,
    primary: Boolean,
    radius: Dp = 10.dp,
    glyph: Dp = WidgetDimens.Glyph,
) {
    Box(
        modifier =
            GlanceModifier
                .size(size)
                .background(ImageProvider(if (primary) R.drawable.widget_button_primary_large else R.drawable.widget_button_secondary))
                .cornerRadius(radius),
        contentAlignment = Alignment.Center,
    ) {
        Image(
            provider = ImageProvider(icon),
            contentDescription = contentDescription,
            colorFilter = ColorFilter.tint(if (primary) WidgetColors.onInk else WidgetColors.ink),
            modifier = GlanceModifier.size(glyph),
        )
    }
}

/** What a data widget shows after a logout, or with nothing to show: one quiet line. */
@Composable
internal fun WidgetMessage(
    text: String,
    onClick: Action,
) {
    WidgetSurface(
        onClick = onClick,
        modifier = GlanceModifier.padding(horizontal = WidgetDimens.PaddingH, vertical = WidgetDimens.PaddingV),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(text = text, style = WidgetType.label(align = TextAlign.Center).copy(fontSize = 13.sp), maxLines = 3)
    }
}

/** Width of [chars] platform monospace characters at [sp], for fitting figures into a column. */
internal fun monoWidth(
    chars: Int,
    sp: Float,
    fontScale: Float,
): Dp = (chars * WidgetType.MONO_ADVANCE * sp * fontScale).dp
