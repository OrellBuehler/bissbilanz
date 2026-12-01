package com.bissbilanz.android.widget

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.LocalSize
import androidx.glance.action.actionStartActivity
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.SizeMode
import androidx.glance.currentState
import androidx.glance.layout.Alignment
import androidx.glance.layout.Spacer
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.state.PreferencesGlanceStateDefinition
import com.bissbilanz.analytics.adjustGoalsForActivity
import com.bissbilanz.android.MainActivity
import com.bissbilanz.model.Goals
import com.bissbilanz.model.MacroTotals
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.GoalsRepository
import com.bissbilanz.repository.PreferencesRepository
import com.bissbilanz.util.totalMacros
import kotlinx.coroutines.flow.first
import kotlinx.datetime.TimeZone
import kotlinx.datetime.todayIn
import kotlin.time.Clock

/**
 * Today's macros as the app's macro columns: calories left first (when shown), then each
 * macro against its goal on a thin bar. Sized exactly, so the bars are drawn to scale.
 */
class MacroWidget : GlanceAppWidget() {
    override val stateDefinition = PreferencesGlanceStateDefinition

    override val sizeMode = SizeMode.Exact

    override suspend fun provideGlance(
        context: Context,
        id: GlanceId,
    ) {
        provideWidgetData(context, id, { loadMacroData() }) { data ->
            if (data == null) SignedOutWidgetContent() else MacroWidgetContent(data.totals, data.goals)
        }
    }

    companion object {
        val ShowCaloriesKey = booleanPreferencesKey("show_calories")
        val ShowProteinKey = booleanPreferencesKey("show_protein")
        val ShowCarbsKey = booleanPreferencesKey("show_carbs")
        val ShowFatKey = booleanPreferencesKey("show_fat")
        val ShowFiberKey = booleanPreferencesKey("show_fiber")

        suspend fun updateAllWidgets(context: Context) = refreshWidgets(context, MacroWidget())
    }
}

private data class MacroData(
    val totals: MacroTotals,
    val goals: Goals?,
)

/** Null when signed out. */
private suspend fun loadMacroData(): MacroData? {
    if (!widgetsSignedIn()) return null
    val koin =
        org.koin.java.KoinJavaComponent
            .getKoin()
    val entryRepo = koin.get<EntryRepository>()
    val goalsRepo = koin.get<GoalsRepository>()
    val prefsRepo = koin.get<PreferencesRepository>()

    val today = Clock.System.todayIn(TimeZone.currentSystemDefault()).toString()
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
    return MacroData(entries.totalMacros(), goals)
}

/** How the macro widget lays out: calories left as a headline above the columns, or as a column. */
internal enum class MacroLayout { HEADLINE, COLUMNS }

/**
 * The calories get the headline when the widget is tall enough for it above a row of
 * columns, or when they are all it shows; otherwise they are the first column.
 */
internal fun macroLayout(
    heightDp: Float,
    fontScale: Float,
    showCalories: Boolean,
    otherColumns: Int,
): MacroLayout =
    when {
        !showCalories -> MacroLayout.COLUMNS
        otherColumns == 0 -> MacroLayout.HEADLINE
        heightDp >= 64f + 95f * fontScale -> MacroLayout.HEADLINE
        else -> MacroLayout.COLUMNS
    }

@Composable
internal fun MacroWidgetContent(
    totals: MacroTotals,
    goals: Goals?,
) {
    val context = localizedContext()
    val prefs = currentState<Preferences>()
    val size = LocalSize.current
    val fontScale = context.resources.configuration.fontScale
    val inner = size.width - WidgetDimens.PaddingH * 2
    val showCalories = prefs[MacroWidget.ShowCaloriesKey] ?: true
    val calories = CaloriesLeft.of(totals, goals)
    val macros =
        macroColumns(
            context,
            totals,
            goals,
            showProtein = prefs[MacroWidget.ShowProteinKey] ?: true,
            showCarbs = prefs[MacroWidget.ShowCarbsKey] ?: true,
            showFat = prefs[MacroWidget.ShowFatKey] ?: true,
            showFiber = prefs[MacroWidget.ShowFiberKey] ?: true,
        )
    val layout = macroLayout(size.height.value, fontScale, showCalories, macros.size)

    WidgetSurface(
        onClick = actionStartActivity<MainActivity>(),
        modifier = GlanceModifier.padding(horizontal = WidgetDimens.PaddingH, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        when (layout) {
            MacroLayout.HEADLINE -> {
                val figureSp = if (macros.isEmpty() && size.height.value >= 110f) 36 else 28
                WidgetHeroFigure(context, calories.figure, calories.unit(context), figureSp.sp, calories.color(), unitSize = 13.sp)
                Spacer(modifier = GlanceModifier.height(8.dp))
                WidgetBar(progress = calories.progress, width = inner, color = calories.color(), height = WidgetDimens.HeroBar)
                if (macros.isNotEmpty()) {
                    Spacer(modifier = GlanceModifier.height(14.dp))
                    WidgetMacroColumns(context, macros, inner, fontScale)
                }
            }

            MacroLayout.COLUMNS -> {
                val columns =
                    if (showCalories) {
                        listOf(
                            WidgetMacro(
                                label = calories.unit(context),
                                value = calories.figure,
                                suffix = null,
                                progress = calories.progress,
                                color = calories.color(),
                                valueColor = calories.color(),
                                weight = 1.4f,
                            ),
                        ) + macros
                    } else {
                        macros
                    }
                WidgetMacroColumns(context, columns, inner, fontScale)
            }
        }
    }
}
