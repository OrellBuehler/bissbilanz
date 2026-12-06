package com.bissbilanz.android.ui.components

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.EaseOutCubic
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import com.bissbilanz.analytics.adjustCalorieGoalForActivity
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.insights.ShadeSwatch
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.displayName
import com.bissbilanz.android.util.formatIsoDate
import com.bissbilanz.android.util.formatMonthYear
import com.bissbilanz.model.CalendarDay
import com.bissbilanz.model.Preferences
import kotlinx.datetime.DayOfWeek
import kotlinx.datetime.LocalDate
import kotlinx.datetime.Month
import java.time.format.TextStyle
import kotlin.math.roundToInt

/** Ink opacity of each heatmap step: under half the goal, under, on target (±10%), over. */
private val HeatAlphas = listOf(0.12f, 0.32f, 0.62f, 1f)

/** Which step a day's calories fall on against [goal], or null when it has nothing logged. */
internal fun heatStep(
    day: CalendarDay?,
    goal: Double,
): Int? {
    if (day == null || !day.hasEntries || goal <= 0) return null
    val ratio = day.calories / goal
    return when {
        ratio < 0.5 -> 0
        ratio < 0.9 -> 1
        ratio <= 1.1 -> 2
        else -> 3
    }
}

/**
 * The day's calorie goal raised by its activity when [prefs] switch the activity goal
 * adjustment on: the budget Today showed that day. The calendars judge a day against it,
 * like the goal adherence insight. Null without a goal.
 */
internal fun calendarDayGoal(
    day: CalendarDay?,
    calorieGoal: Double?,
    prefs: Preferences?,
): Double? =
    adjustCalorieGoalForActivity(
        calorieGoal,
        day?.activityCalories,
        enabled = prefs?.activityGoalAdjustment ?: false,
        creditPercent = prefs?.activityCreditPercent ?: 100,
    )

/**
 * A month of days, each filled with a step of ink by how its calories compare with the goal:
 * light under it, darker on target, solid ink over it. Days without entries stay empty.
 * Tapping a day shows its calories and share of the goal.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CalendarHeatmap(
    days: List<CalendarDay>,
    calorieGoal: Double,
    month: Int,
    year: Int,
    onPrevMonth: () -> Unit,
    onNextMonth: () -> Unit,
    onDayClick: (String) -> Unit,
    modifier: Modifier = Modifier,
    prefs: Preferences? = null,
) {
    val revealFraction = remember { Animatable(0f) }
    LaunchedEffect(month, year) {
        revealFraction.snapTo(0f)
        revealFraction.animateTo(1f, animationSpec = tween(400, easing = EaseOutCubic))
    }

    val monthLabel = formatMonthYear(year, Month(month))
    val ink = Ledger.colors.ink
    val onInk = Ledger.colors.onInk
    val secondary = Ledger.colors.secondary
    val tertiary = Ledger.colors.tertiary
    val headerStyle = Ledger.type.caption.copy(color = secondary)
    val dayStyle = Ledger.type.meta
    val measurer = rememberTextMeasurer()

    Column(modifier = modifier) {
        Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(monthLabel, style = Ledger.type.bodyStrong, color = ink, modifier = Modifier.weight(1f))
            HeaderIconAction(Icons.AutoMirrored.Filled.KeyboardArrowLeft, stringResource(R.string.calendar_previous_month), onPrevMonth)
            HeaderIconAction(Icons.AutoMirrored.Filled.KeyboardArrowRight, stringResource(R.string.calendar_next_month), onNextMonth)
        }

        Spacer(modifier = Modifier.height(6.dp))

        val dayMap = remember(days) { days.associateBy { it.date } }
        val firstOfMonth = LocalDate(year, month, 1)
        val daysInMonth =
            when (month) {
                2 -> if (year % 4 == 0 && (year % 100 != 0 || year % 400 == 0)) 29 else 28
                4, 6, 9, 11 -> 30
                else -> 31
            }
        val offset = (firstOfMonth.dayOfWeek.ordinal - DayOfWeek.MONDAY.ordinal + 7) % 7
        val steps =
            (1..daysInMonth).map {
                val day = dayMap[LocalDate(year, month, it).toString()]
                heatStep(day, calendarDayGoal(day, calorieGoal, prefs) ?: 0.0)
            }

        val density = LocalDensity.current
        val dayHeaders = DayOfWeek.entries.map { it.displayName(TextStyle.NARROW) }
        val totalRows = ((offset + daysInMonth + 6) / 7)
        val headerHeight = with(density) { 22.dp.toPx() }
        val cellPadding = with(density) { 2.dp.toPx() }
        val canvasHeight = with(density) { (headerHeight + (totalRows * (36.dp.toPx() + cellPadding))).toDp() }

        var containerSize by remember { mutableStateOf(IntSize.Zero) }
        var selectedDay by remember { mutableStateOf<String?>(null) }
        var tooltipOffset by remember { mutableStateOf(Offset.Zero) }

        LaunchedEffect(month, year) {
            selectedDay = null
        }

        val noDataText = stringResource(R.string.chart_no_data)
        val description =
            stringResource(
                R.string.insights_heatmap_description,
                monthLabel,
                steps.count { it == 2 },
                steps.count { it == 3 },
                steps.count { it == 0 || it == 1 },
            )

        Box(modifier = Modifier.fillMaxWidth().onSizeChanged { containerSize = it }) {
            Canvas(
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .height(canvasHeight)
                        .semantics { contentDescription = description }
                        .pointerInput(month, year) {
                            detectTapGestures { tapOffset ->
                                val cellW = size.width / 7f
                                val cellH = (size.height - headerHeight) / totalRows.toFloat()
                                val col = (tapOffset.x / cellW).toInt()
                                val row = ((tapOffset.y - headerHeight) / cellH).toInt()
                                if (row >= 0 && col in 0..6) {
                                    val dayNum = row * 7 + col - offset + 1
                                    if (dayNum in 1..daysInMonth) {
                                        val date = LocalDate(year, month, dayNum).toString()
                                        if (selectedDay == date) {
                                            selectedDay = null
                                        } else {
                                            selectedDay = date
                                            tooltipOffset = tapOffset
                                            onDayClick(date)
                                        }
                                    }
                                }
                            }
                        },
            ) {
                val cellW = size.width / 7f
                val cellH = (size.height - headerHeight) / totalRows.toFloat()
                val radius = CornerRadius(3.dp.toPx())
                val reveal = revealFraction.value

                dayHeaders.forEachIndexed { i, label ->
                    val text = measurer.measure(label, headerStyle)
                    drawText(text, topLeft = Offset(cellW * i + (cellW - text.size.width) / 2, 0f))
                }

                for (day in 1..daysInMonth) {
                    val idx = offset + day - 1
                    val x = (idx % 7) * cellW + cellPadding
                    val y = headerHeight + (idx / 7) * cellH + cellPadding
                    val w = cellW - cellPadding * 2
                    val h = cellH - cellPadding * 2
                    val step = steps[day - 1]
                    if (step != null) {
                        drawRoundRect(
                            color = ink.copy(alpha = HeatAlphas[step] * reveal),
                            topLeft = Offset(x, y),
                            size = Size(w, h),
                            cornerRadius = radius,
                        )
                    }
                    val textColor =
                        when {
                            step == null -> tertiary
                            step >= 2 -> onInk
                            else -> ink
                        }
                    val number = measurer.measure("$day", dayStyle.copy(color = textColor))
                    drawText(
                        number,
                        topLeft = Offset(x + (w - number.size.width) / 2, y + (h - number.size.height) / 2),
                    )
                }
            }

            val selDay = selectedDay
            val calDay = selDay?.let { dayMap[it] }
            ChartTooltip(
                visible = selDay != null,
                touchOffset = tooltipOffset,
                containerSize = containerSize,
            ) {
                if (selDay != null) {
                    Column {
                        Text(formatIsoDate(selDay))
                        if (calDay != null && calDay.hasEntries) {
                            Text(stringResource(R.string.chart_kcal_format, calDay.calories.roundToInt()), style = Ledger.type.labelStrong)
                            val dayGoal = calendarDayGoal(calDay, calorieGoal, prefs) ?: 0.0
                            if (dayGoal > 0) {
                                val pct = (calDay.calories / dayGoal * 100).roundToInt()
                                Text(stringResource(R.string.chart_percent_of_goal, pct))
                            }
                            val bonus = (dayGoal - calorieGoal).roundToInt()
                            if (calorieGoal > 0 && bonus > 0) {
                                Text(stringResource(R.string.day_activity_goal_bonus, bonus))
                            }
                        } else {
                            Text(noDataText)
                        }
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(10.dp))

        FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
            itemVerticalAlignment = Alignment.CenterVertically,
        ) {
            LegendKey(
                listOf(ink.copy(alpha = HeatAlphas[0]), ink.copy(alpha = HeatAlphas[1])),
                stringResource(R.string.calendar_heatmap_under),
            )
            LegendKey(listOf(ink.copy(alpha = HeatAlphas[2])), stringResource(R.string.calendar_heatmap_on_target))
            LegendKey(listOf(ink.copy(alpha = HeatAlphas[3])), stringResource(R.string.calendar_heatmap_over))
            LegendKey(emptyList(), noDataText)
        }
    }
}

@Composable
private fun LegendKey(
    shades: List<Color>,
    label: String,
) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
        if (shades.isEmpty()) {
            ShadeSwatch(Color.Transparent, outlined = true)
        } else {
            shades.forEach { ShadeSwatch(it) }
        }
        Text(label, style = Ledger.type.caption, color = Ledger.colors.secondary, modifier = Modifier.padding(start = 3.dp))
    }
}
