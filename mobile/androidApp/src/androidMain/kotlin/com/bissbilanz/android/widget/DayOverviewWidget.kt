package com.bissbilanz.android.widget

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.LocalSize
import androidx.glance.action.actionStartActivity
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.text.Text
import com.bissbilanz.analytics.adjustGoalsForActivity
import com.bissbilanz.android.MainActivity
import com.bissbilanz.android.R
import com.bissbilanz.android.util.formatHeaderDay
import com.bissbilanz.model.Entry
import com.bissbilanz.model.Goals
import com.bissbilanz.model.MacroTotals
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.GoalsRepository
import com.bissbilanz.repository.PreferencesRepository
import com.bissbilanz.util.formatAsInt
import com.bissbilanz.util.mealTypes
import com.bissbilanz.util.normalizeMealType
import com.bissbilanz.util.resolvedCalories
import com.bissbilanz.util.totalMacros
import kotlinx.coroutines.flow.first
import kotlinx.datetime.LocalDate
import kotlinx.datetime.TimeZone
import kotlinx.datetime.todayIn
import kotlin.time.Clock

internal data class MealCalories(
    val mealType: String,
    val calories: Double,
)

/**
 * The large counterpart to [MacroWidget]: Today on the home screen — calories left with
 * their bar, the macro columns, calories per meal and a one-tap route into logging —
 * matching the iOS `DayOverviewWidget`. Sized exactly, so the bars can be drawn to scale.
 */
class DayOverviewWidget : GlanceAppWidget() {
    override val sizeMode = SizeMode.Exact

    override suspend fun provideGlance(
        context: Context,
        id: GlanceId,
    ) {
        provideWidgetData(context, id, { loadDayOverview() }) { data ->
            if (data == null) SignedOutWidgetContent() else DayOverviewContent(data)
        }
    }

    companion object {
        suspend fun updateAllWidgets(context: Context) = refreshWidgets(context, DayOverviewWidget())
    }
}

internal data class DayOverviewData(
    val date: LocalDate,
    val meals: List<MealCalories>,
    val totals: MacroTotals,
    val goals: Goals?,
)

/** Null when signed out. */
private suspend fun loadDayOverview(): DayOverviewData? {
    if (!widgetsSignedIn()) return null
    val koin =
        org.koin.java.KoinJavaComponent
            .getKoin()
    val entryRepo = koin.get<EntryRepository>()
    val goalsRepo = koin.get<GoalsRepository>()
    val prefsRepo = koin.get<PreferencesRepository>()

    val date = Clock.System.todayIn(TimeZone.currentSystemDefault())
    val today = date.toString()
    val entries = entryRepo.entriesByDateOnce(today)
    val rawGoals = goalsRepo.goalsOnce()
    val dayProperties = entryRepo.localDayProperties(today)
    val prefs = prefsRepo.preferences().first()
    val goals =
        adjustGoalsForActivity(
            rawGoals,
            dayProperties?.activityCalories,
            enabled = prefs?.activityGoalAdjustment ?: false,
            creditPercent = prefs?.activityCreditPercent ?: 100,
        )?.goals ?: rawGoals
    return DayOverviewData(date, mealBreakdown(entries), entries.totalMacros(), goals)
}

/** What fits a Day overview of a given height, most important first. */
internal data class DayOverviewPlan(
    val heroSp: Int,
    val macros: Boolean,
    val button: Boolean,
    val mealRows: Int,
)

// Heights in dp at the default font size; the text-driven parts grow with the font scale.
// Measured on a rendered widget (API 35): padding 28 and the bar with its gaps 22; the
// eyebrow, a figure line and the caption line follow the text size.
private const val FIXED_DP = 52f
private const val EYEBROW_DP = 15f
private const val FIGURE_LINE = 1.33f
private const val CAPTION_DP = 16f
private const val MACROS_FIXED_DP = 26f
private const val MACROS_TEXT_DP = 36f
private const val BUTTON_DP = 52f
private const val MEALS_GAP_DP = 12f
private const val MEAL_ROW_FIXED_DP = 13f
private const val MEAL_ROW_TEXT_DP = 17f

/**
 * The headline always shows; then the macro columns, the "Log food" button and as many
 * meal rows as the rest of the height holds. A smaller figure buys the macros room on a
 * short widget.
 */
internal fun planDayOverview(
    heightDp: Float,
    fontScale: Float,
    mealCount: Int,
): DayOverviewPlan {
    val heroSp = if (heightDp < 220f) 32 else 40
    var left = heightDp - FIXED_DP - (EYEBROW_DP + heroSp * FIGURE_LINE + CAPTION_DP) * fontScale
    val macrosDp = MACROS_FIXED_DP + MACROS_TEXT_DP * fontScale
    val macros = left >= macrosDp
    if (macros) left -= macrosDp
    val button = macros && left >= BUTTON_DP
    if (button) left -= BUTTON_DP
    val rowDp = MEAL_ROW_FIXED_DP + MEAL_ROW_TEXT_DP * fontScale
    val rows = if (macros) ((left - MEALS_GAP_DP) / rowDp).toInt().coerceIn(0, mealCount) else 0
    return DayOverviewPlan(heroSp, macros, button, rows)
}

/**
 * The four default meals always show, at zero when nothing was logged, so the layout
 * doesn't jump around during the day. Custom meal types only appear once they hold
 * something, sorted by name so their order is stable across refreshes.
 */
internal fun mealBreakdown(entries: List<Entry>): List<MealCalories> {
    val byType =
        entries
            .groupBy { normalizeMealType(it.mealType) }
            .mapValues { (_, logged) -> logged.sumOf { it.resolvedCalories() } }
    val standard = mealTypes.map { MealCalories(it, byType[it] ?: 0.0) }
    val custom =
        byType.keys
            .filterNot { it in mealTypes }
            .sorted()
            .map { MealCalories(it, byType.getValue(it)) }
    return standard + custom
}

@Composable
internal fun DayOverviewContent(data: DayOverviewData) {
    val context = localizedContext()
    val size = LocalSize.current
    val fontScale = context.resources.configuration.fontScale
    val plan = planDayOverview(size.height.value, fontScale, data.meals.size)
    val inner = size.width - WidgetDimens.PaddingH * 2
    val calories = CaloriesLeft.of(data.totals, data.goals)
    val locale = context.resources.configuration.locales[0]

    // Grouped into blocks: Glance keeps at most ten children per row or column and silently
    // drops the rest.
    WidgetSurface(
        onClick = actionStartActivity<MainActivity>(),
        modifier = GlanceModifier.padding(horizontal = WidgetDimens.PaddingH, vertical = WidgetDimens.PaddingV),
    ) {
        Column(modifier = GlanceModifier.fillMaxWidth()) {
            WidgetEyebrow(context, formatHeaderDay(data.date, data.date, locale))
            Spacer(modifier = GlanceModifier.height(2.dp))
            WidgetHeroFigure(context, calories.figure, calories.unit(context), plan.heroSp.sp, calories.color())
            Spacer(modifier = GlanceModifier.height(10.dp))
            WidgetBar(progress = calories.progress, width = inner, color = calories.color(), height = WidgetDimens.HeroBar)
            Spacer(modifier = GlanceModifier.height(6.dp))
            Row(modifier = GlanceModifier.fillMaxWidth()) {
                Text(
                    text = context.getString(R.string.dashboard_kcal_eaten, calories.eaten.formatAsInt()),
                    style = WidgetType.label(),
                    maxLines = 1,
                    modifier = GlanceModifier.defaultWeight(),
                )
                Text(
                    text = context.getString(R.string.dashboard_kcal_goal, calories.goal.formatAsInt()),
                    style = WidgetType.label(),
                    maxLines = 1,
                )
            }
        }

        if (plan.macros) {
            Column(modifier = GlanceModifier.fillMaxWidth().padding(top = 14.dp)) {
                WidgetMacroColumns(context, macroColumns(context, data.totals, data.goals), inner, fontScale)
            }
        }

        if (plan.mealRows > 0) {
            Column(modifier = GlanceModifier.fillMaxWidth().padding(top = MEALS_GAP_DP.dp)) {
                WidgetHairline()
                data.meals.take(plan.mealRows).forEach { meal -> MealRow(meal, context) }
            }
        }

        Spacer(modifier = GlanceModifier.defaultWeight())

        if (plan.button) {
            WidgetButton(
                text = context.getString(R.string.day_overview_log_food),
                onClick = actionStartActivity(openAppIntent(context, WidgetRoutes.FOODS)),
                modifier = GlanceModifier.fillMaxWidth(),
            )
        }
    }
}

/** A ledger row: the meal on the left, its calories in mono on the right, a hairline below. */
@Composable
private fun MealRow(
    meal: MealCalories,
    context: Context,
) {
    val logged = meal.calories > 0
    Column(modifier = GlanceModifier.fillMaxWidth()) {
        Row(modifier = GlanceModifier.fillMaxWidth().padding(vertical = 6.dp)) {
            Text(
                text = mealLabel(context, meal.mealType),
                style = WidgetType.body(if (logged) WidgetColors.ink else WidgetColors.secondary).copy(fontSize = 13.sp),
                maxLines = 1,
                modifier = GlanceModifier.defaultWeight(),
            )
            Text(
                text = if (logged) meal.calories.formatAsInt() else context.getString(R.string.day_overview_meal_empty),
                style = WidgetType.rowValue(),
                maxLines = 1,
            )
        }
        WidgetHairline()
    }
}

/**
 * Glance has no Compose `stringResource`, so the localized meal names come off the
 * context directly. Custom meal types stay as the user typed them, matching
 * `mealTypeDisplayName` in the app UI.
 */
private fun mealLabel(
    context: Context,
    mealType: String,
): String =
    when (mealType.lowercase()) {
        "breakfast" -> context.getString(R.string.meal_type_breakfast)
        "lunch" -> context.getString(R.string.meal_type_lunch)
        "dinner" -> context.getString(R.string.meal_type_dinner)
        "snack", "snacks" -> context.getString(R.string.meal_type_snack)
        else -> mealType.replaceFirstChar { it.uppercase() }
    }
