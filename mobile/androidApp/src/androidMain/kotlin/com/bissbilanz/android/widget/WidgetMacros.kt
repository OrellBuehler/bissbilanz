package com.bissbilanz.android.widget

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceModifier
import androidx.glance.layout.Alignment
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.width
import androidx.glance.text.Text
import androidx.glance.unit.ColorProvider
import com.bissbilanz.analytics.caloriesLeft
import com.bissbilanz.android.R
import com.bissbilanz.model.Goals
import com.bissbilanz.model.MacroTotals
import com.bissbilanz.util.DefaultGoals
import com.bissbilanz.util.formatAsInt

/** One column of the widgets' macro row: label, value with its "/goal", and a bar. */
internal data class WidgetMacro(
    val label: String,
    val value: String,
    val suffix: String?,
    val progress: Float,
    val color: ColorProvider,
    val valueColor: ColorProvider = WidgetColors.ink,
    /** Share of the row relative to the other columns; the calories column takes more. */
    val weight: Float = 1f,
)

/** The size a column's value is set at, and whether its "/goal" still fits beside it. */
internal data class FittedValue(
    val valueSp: Float,
    val showSuffix: Boolean,
)

internal const val VALUE_MAX_SP = 15f
internal const val VALUE_MIN_SP = 11f
internal const val SUFFIX_SP = 10f

/**
 * The largest value size from [maxSp] down to [VALUE_MIN_SP] at which the value, and its
 * suffix if any, fit [columnWidth]; below that the suffix goes (the bar still shows the
 * goal) and the value takes whatever size fits, like the app's auto-sized macro columns.
 */
internal fun fitValue(
    valueChars: Int,
    suffixChars: Int,
    columnWidth: Dp,
    fontScale: Float,
    maxSp: Float = VALUE_MAX_SP,
): FittedValue {
    fun fits(
        sp: Float,
        suffix: Boolean,
    ): Boolean {
        val suffixWidth = if (suffix) monoWidth(suffixChars, SUFFIX_SP, fontScale) else 0.dp
        return monoWidth(valueChars, sp, fontScale) + suffixWidth <= columnWidth
    }
    var sp = maxSp
    while (sp >= VALUE_MIN_SP) {
        if (fits(sp, suffixChars > 0)) return FittedValue(sp, suffixChars > 0)
        sp -= 1f
    }
    sp = maxSp
    while (sp > VALUE_MIN_SP && !fits(sp, false)) sp -= 1f
    return FittedValue(sp, false)
}

/** The widths of columns with these [weights], [gap] apart across [width]. */
internal fun columnWidths(
    width: Dp,
    weights: List<Float>,
    gap: Dp = WidgetDimens.ColumnGap,
): List<Dp> {
    if (weights.isEmpty()) return emptyList()
    val free = width - gap * (weights.size - 1)
    val total = weights.sum()
    return weights.map { free * (it / total) }
}

/**
 * The macro columns of Today: a label, the mono value with its secondary "/goal", and a 4dp
 * bar in the macro colour on a hairline track. [width] is the width the row is laid out in.
 */
@Composable
internal fun WidgetMacroColumns(
    context: Context,
    macros: List<WidgetMacro>,
    width: Dp,
    fontScale: Float,
    maxValueSp: Float = VALUE_MAX_SP,
) {
    val widths = columnWidths(width, macros.map { it.weight })
    Row(modifier = GlanceModifier.fillMaxWidth()) {
        macros.forEachIndexed { index, macro ->
            if (index > 0) Spacer(modifier = GlanceModifier.width(WidgetDimens.ColumnGap))
            val column = widths[index]
            val fitted = fitValue(macro.value.length, macro.suffix?.length ?: 0, column, fontScale, maxValueSp)
            Column(modifier = GlanceModifier.width(column)) {
                Text(text = macro.label, style = WidgetType.label(), maxLines = 1)
                Spacer(modifier = GlanceModifier.height(2.dp))
                Row(verticalAlignment = Alignment.Bottom) {
                    Text(text = macro.value, style = WidgetType.value(fitted.valueSp.sp, macro.valueColor), maxLines = 1)
                    if (fitted.showSuffix && macro.suffix != null) {
                        Text(
                            text = macro.suffix,
                            style = WidgetType.suffix(SUFFIX_SP.sp),
                            maxLines = 1,
                            modifier = GlanceModifier.padding(bottom = baselineLift(context, fitted.valueSp, SUFFIX_SP, smallMono = true)),
                        )
                    }
                }
                Spacer(modifier = GlanceModifier.height(6.dp))
                WidgetBar(progress = macro.progress, width = column, color = macro.color)
            }
        }
    }
}

/** Protein, carbs, fat and fiber against the day's goals, as the widgets show them. */
internal fun macroColumns(
    context: Context,
    totals: MacroTotals,
    goals: Goals?,
    showProtein: Boolean = true,
    showCarbs: Boolean = true,
    showFat: Boolean = true,
    showFiber: Boolean = true,
): List<WidgetMacro> =
    listOfNotNull(
        macro(context, R.string.widget_macro_protein, totals.protein, goals?.proteinGoal ?: DefaultGoals.PROTEIN, WidgetColors.protein)
            .takeIf { showProtein },
        macro(context, R.string.widget_macro_carbs, totals.carbs, goals?.carbGoal ?: DefaultGoals.CARBS, WidgetColors.carbs)
            .takeIf { showCarbs },
        macro(context, R.string.widget_macro_fat, totals.fat, goals?.fatGoal ?: DefaultGoals.FAT, WidgetColors.fat)
            .takeIf { showFat },
        macro(context, R.string.widget_macro_fiber, totals.fiber, goals?.fiberGoal ?: DefaultGoals.FIBER, WidgetColors.fiber)
            .takeIf { showFiber },
    )

private fun macro(
    context: Context,
    label: Int,
    current: Double,
    goal: Double,
    color: ColorProvider,
) = WidgetMacro(
    label = context.getString(label),
    value = current.formatAsInt(),
    suffix = "/${goal.formatAsInt()}",
    progress = progressOf(current, goal),
    color = color,
)

/** Share of [goal] reached, 0 when there is no goal. */
internal fun progressOf(
    current: Double,
    goal: Double,
): Float = if (goal > 0) (current / goal).toFloat().coerceIn(0f, 1f) else 0f

/**
 * Today's headline in the app's terms: calories left of the (activity-adjusted) goal, or by
 * how much it is exceeded, counted as Today counts them ([caloriesLeft]). The goal falls back
 * to the app's default, as on Today.
 */
internal data class CaloriesLeft(
    val eaten: Double,
    val goal: Double,
) {
    val left: Int get() = caloriesLeft(eaten, goal)
    val over: Boolean get() = left < 0
    val figure: String get() = kotlin.math.abs(left).toString()
    val progress: Float get() = progressOf(eaten, goal)

    companion object {
        fun of(
            totals: MacroTotals,
            goals: Goals?,
        ) = CaloriesLeft(totals.calories, goals?.calorieGoal ?: DefaultGoals.CALORIES)
    }
}

internal fun CaloriesLeft.unit(context: Context): String =
    context.getString(if (over) R.string.dashboard_kcal_over else R.string.dashboard_kcal_left)

internal fun CaloriesLeft.color(): ColorProvider = if (over) WidgetColors.destructive else WidgetColors.accent
