package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.analytics.GoalMacro
import com.bissbilanz.analytics.GoalRule
import com.bissbilanz.analytics.summarizeGoalAdherence
import com.bissbilanz.android.R
import com.bissbilanz.android.navigation.LocalBarRoutes
import com.bissbilanz.android.navigation.openDestination
import com.bissbilanz.android.sync.RefreshManager
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.CalendarHeatmap
import com.bissbilanz.android.ui.components.CollapsibleCard
import com.bissbilanz.android.ui.components.DialogAction
import com.bissbilanz.android.ui.components.DialogActionTone
import com.bissbilanz.android.ui.components.Eyebrow
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.HeaderIconAction
import com.bissbilanz.android.ui.components.LedgerAlertDialog
import com.bissbilanz.android.ui.components.LedgerLoadingRow
import com.bissbilanz.android.ui.components.LedgerProgressBar
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.MacroRadarChart
import com.bissbilanz.android.ui.components.MacroSource
import com.bissbilanz.android.ui.components.MacroSourcesSheet
import com.bissbilanz.android.ui.components.MacroSplitBar
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.RadarAxis
import com.bissbilanz.android.ui.components.RecapSection
import com.bissbilanz.android.ui.components.ScaleBar
import com.bissbilanz.android.ui.components.ScaleTick
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.SectionIconAction
import com.bissbilanz.android.ui.components.SectionStatus
import com.bissbilanz.android.ui.components.SegmentedRange
import com.bissbilanz.android.ui.components.SimpleLineChart
import com.bissbilanz.android.ui.components.SplitSegment
import com.bissbilanz.android.ui.components.UnderlineTabs
import com.bissbilanz.android.ui.components.insights.AdaptiveTDEECard
import com.bissbilanz.android.ui.components.insights.CaffeineSleepCard
import com.bissbilanz.android.ui.components.insights.CaloricLagCard
import com.bissbilanz.android.ui.components.insights.CalorieCyclingCard
import com.bissbilanz.android.ui.components.insights.CalorieFrontLoadingCard
import com.bissbilanz.android.ui.components.insights.DIIScoreCard
import com.bissbilanz.android.ui.components.insights.FoodDiversityCard
import com.bissbilanz.android.ui.components.insights.FoodSleepCard
import com.bissbilanz.android.ui.components.insights.InsightBarRow
import com.bissbilanz.android.ui.components.insights.InsightFigure
import com.bissbilanz.android.ui.components.insights.InsightGap
import com.bissbilanz.android.ui.components.insights.InsightNote
import com.bissbilanz.android.ui.components.insights.MacroImpactCard
import com.bissbilanz.android.ui.components.insights.MealRegularityCard
import com.bissbilanz.android.ui.components.insights.MealTimingWeightCard
import com.bissbilanz.android.ui.components.insights.NOVAScoreCard
import com.bissbilanz.android.ui.components.insights.NutrientAdequacyCard
import com.bissbilanz.android.ui.components.insights.NutrientSleepCard
import com.bissbilanz.android.ui.components.insights.OmegaRatioCard
import com.bissbilanz.android.ui.components.insights.PlateauDetectionCard
import com.bissbilanz.android.ui.components.insights.PreSleepWindowCard
import com.bissbilanz.android.ui.components.insights.ProteinDistributionCard
import com.bissbilanz.android.ui.components.insights.ShadeSwatch
import com.bissbilanz.android.ui.components.insights.SleepQualityScale
import com.bissbilanz.android.ui.components.insights.SodiumWeightCard
import com.bissbilanz.android.ui.components.insights.TEFCard
import com.bissbilanz.android.ui.components.insights.WeekdayWeekendCard
import com.bissbilanz.android.ui.components.insights.WeightForecastCard
import com.bissbilanz.android.ui.components.insights.inkShade
import com.bissbilanz.android.ui.components.insights.signedNumber
import com.bissbilanz.android.ui.components.mealTypeDisplayName
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.InsightsViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.android.util.formatDayRange
import com.bissbilanz.android.util.formatIsoDate
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.model.DailyStatsEntry
import com.bissbilanz.model.Goals
import com.bissbilanz.model.MealBreakdownEntry
import com.bissbilanz.model.Preferences
import com.bissbilanz.model.SleepEntry
import com.bissbilanz.model.SleepFoodCorrelationEntry
import com.bissbilanz.model.TopFoodEntry
import com.bissbilanz.util.formatAsInt
import kotlinx.datetime.TimeZone
import kotlinx.datetime.todayIn
import org.koin.androidx.compose.koinViewModel
import org.koin.compose.koinInject
import kotlin.math.roundToInt
import kotlin.time.Clock

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun InsightsScreen(
    navController: NavController,
    showBack: Boolean = false,
) {
    val viewModel: InsightsViewModel = koinViewModel()
    val barRoutes = LocalBarRoutes.current
    val refreshManager: RefreshManager = koinInject()
    val weeklyStats by viewModel.weeklyStats.collectAsStateWithLifecycle()
    val monthlyStats by viewModel.monthlyStats.collectAsStateWithLifecycle()
    val streaks by viewModel.streaks.collectAsStateWithLifecycle()
    val topFoods by viewModel.topFoods.collectAsStateWithLifecycle()
    val dailyStats by viewModel.dailyStats.collectAsStateWithLifecycle()
    val mealBreakdown by viewModel.mealBreakdown.collectAsStateWithLifecycle()
    val goals by viewModel.goals.collectAsStateWithLifecycle()
    val prefs by viewModel.prefs.collectAsStateWithLifecycle()
    val selectedRange by viewModel.selectedRange.collectAsStateWithLifecycle()
    val rangeDays = InsightsViewModel.RANGE_DAYS.getOrElse(selectedRange) { InsightsViewModel.RANGE_DAYS.last() }
    val calendarDays by viewModel.calendarDays.collectAsStateWithLifecycle()
    val calendarMonth by viewModel.calendarMonth.collectAsStateWithLifecycle()
    val calendarYear by viewModel.calendarYear.collectAsStateWithLifecycle()
    val selectedTab by viewModel.selectedTab.collectAsStateWithLifecycle()
    val nutritionLoading by viewModel.nutritionLoading.collectAsStateWithLifecycle()
    val weightLoading by viewModel.weightLoading.collectAsStateWithLifecycle()
    val sleepLoading by viewModel.sleepLoading.collectAsStateWithLifecycle()
    val referenceSet by viewModel.referenceSet.collectAsStateWithLifecycle()
    val referenceTable by viewModel.referenceTable.collectAsStateWithLifecycle()
    val referenceSex by viewModel.referenceSex.collectAsStateWithLifecycle()
    val snackbarMessage by viewModel.snackbarMessage.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }

    UiMessageSnackbar(snackbarMessage, snackbarHostState, viewModel::clearSnackbar)

    val isLocalMode = viewModel.isLocalMode
    val macroSourcesState by viewModel.macroSources.collectAsStateWithLifecycle()
    var macroSources by rememberSaveable { mutableStateOf<MacroSource?>(null) }

    val ranges =
        listOf(
            stringResource(R.string.insights_range_7_days),
            stringResource(R.string.insights_range_30_days),
            stringResource(R.string.insights_range_90_days),
        )
    val shortRanges =
        listOf(
            stringResource(R.string.insights_range_7_short),
            stringResource(R.string.insights_range_30_short),
            stringResource(R.string.insights_range_90_short),
        )

    // Nutrition, Weight and Sleep analytics are now computed on-device from the
    // local DB (AnalyticsRepository -> LocalAnalytics), so every tab works in both
    // modes. Pairs of (ViewModel tab index, title).
    val tabs =
        listOf(
            0 to stringResource(R.string.insights_tab_overview),
            1 to stringResource(R.string.insights_tab_nutrition),
            2 to stringResource(R.string.weight_widget_title),
            3 to stringResource(R.string.sleep_section_title),
        )

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()

    macroSources?.let { source ->
        LaunchedEffect(source) { viewModel.loadMacroSources(source.key) }
        MacroSourcesSheet(
            macro = source,
            days = rangeDays,
            dailyStats = dailyStats,
            state = macroSourcesState,
            onDismiss = { macroSources = null },
        )
    }

    Scaffold(
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            AppTopBar(
                stringResource(R.string.settings_nav_insights),
                scrollBehavior,
                onBack = if (showBack) ({ navController.popBackStack() }) else null,
                eyebrow = formatDayRange(Clock.System.todayIn(TimeZone.currentSystemDefault()), rangeDays),
            ) {
                SegmentedRange(
                    options = shortRanges,
                    descriptions = ranges,
                    selectedIndex = selectedRange,
                    onSelect = { viewModel.selectRange(it) },
                )
            }
        },
    ) { padding ->
        PullToRefreshWrapper(
            onRefresh = {
                refreshManager.refreshAll()
                viewModel.refresh()
            },
            modifier = Modifier.fillMaxSize().padding(padding),
        ) {
            Column(
                modifier =
                    Modifier
                        .fillMaxSize()
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = Dimens.ScreenPadding)
                        .padding(top = 4.dp, bottom = Dimens.ScreenPadding),
            ) {
                UnderlineTabs(
                    tabs = tabs.map { it.second },
                    selectedIndex = tabs.indexOfFirst { it.first == selectedTab }.coerceAtLeast(0),
                    onSelect = { viewModel.selectTab(tabs[it].first) },
                )
                Spacer(modifier = Modifier.height(Dimens.CardGap))

                when (selectedTab) {
                    0 -> {
                        RecapSection(koinInject(), onOpen = { navController.navigate("recap/$it") { launchSingleTop = true } })

                        // Streaks
                        streaks?.let { s ->
                            SectionHeader(stringResource(R.string.insights_streaks))
                            LedgerRow(
                                label = stringResource(R.string.insights_streaks_current),
                                value = "${s.currentStreak}",
                                valueColor = Ledger.colors.ink,
                                valueStyle = Ledger.type.rowValueLarge,
                            )
                            LedgerRow(
                                label = stringResource(R.string.insights_streaks_longest),
                                value = "${s.longestStreak}",
                                valueColor = Ledger.colors.ink,
                                valueStyle = Ledger.type.rowValueLarge,
                                divider = false,
                            )
                            Spacer(modifier = Modifier.height(Dimens.CardGap))
                        }

                        // 1. Trends
                        if (dailyStats.isNotEmpty()) {
                            TrendsSection(dailyStats)
                            Spacer(modifier = Modifier.height(Dimens.CardGap))
                        }

                        // 2. Goal Adherence
                        if (goals != null && dailyStats.isNotEmpty()) {
                            GoalAdherenceCard(dailyStats, goals!!, prefs)
                            Spacer(modifier = Modifier.height(Dimens.CardGap))
                        }

                        // 3. Calendar Heatmap
                        if (goals != null) {
                            CollapsibleCard(title = stringResource(R.string.insights_calendar_heatmap), sectionId = "calendar") {
                                CalendarHeatmap(
                                    days = calendarDays,
                                    calorieGoal = goals!!.calorieGoal,
                                    month = calendarMonth,
                                    year = calendarYear,
                                    onPrevMonth = { viewModel.prevMonth() },
                                    onNextMonth = { viewModel.nextMonth() },
                                    onDayClick = { },
                                    prefs = prefs,
                                )
                            }
                            Spacer(modifier = Modifier.height(Dimens.CardGap))
                        }

                        // 4. Macro Balance Radar
                        if (goals != null && dailyStats.isNotEmpty()) {
                            MacroBalanceSection(
                                dailyStats = dailyStats,
                                goals = goals!!,
                                // The radar says how far off a macro is, not why: each row
                                // lists the foods that contributed the most of it.
                                onSources = if (isLocalMode) null else ({ macroSources = it }),
                            )
                            Spacer(modifier = Modifier.height(Dimens.CardGap))
                        }

                        // 5. Meal Distribution
                        if (mealBreakdown.isNotEmpty()) {
                            val totalCalories = mealBreakdown.sumOf { it.calories }
                            if (totalCalories > 0 && totalCalories.isFinite()) {
                                MealDistributionSection(mealBreakdown, totalCalories)
                                Spacer(modifier = Modifier.height(Dimens.CardGap))
                            }
                        }

                        // 6. Top Foods
                        if (topFoods.isNotEmpty()) {
                            CollapsibleCard(title = stringResource(R.string.insights_top_foods), sectionId = "topfoods") {
                                topFoods.forEachIndexed { i, f -> TopFoodRow(rank = i + 1, food = f, divider = i != topFoods.lastIndex) }
                            }
                        }
                    }

                    1 -> {
                        val novaResult by viewModel.novaResult.collectAsStateWithLifecycle()
                        val omegaResult by viewModel.omegaResult.collectAsStateWithLifecycle()
                        val diiResult by viewModel.diiResult.collectAsStateWithLifecycle()
                        val tefResult by viewModel.tefResult.collectAsStateWithLifecycle()
                        val proteinDistResult by viewModel.proteinDistributionResult.collectAsStateWithLifecycle()
                        val frontLoadResult by viewModel.frontLoadingResult.collectAsStateWithLifecycle()
                        val calorieCyclingResult by viewModel.calorieCyclingResult.collectAsStateWithLifecycle()
                        val weekdayWeekendResult by viewModel.weekdayWeekendResult.collectAsStateWithLifecycle()
                        val mealRegularityResult by viewModel.mealRegularityResult.collectAsStateWithLifecycle()
                        val foodDiversityResult by viewModel.foodDiversityResult.collectAsStateWithLifecycle()
                        val hasNutritionContent =
                            listOf(
                                novaResult,
                                omegaResult,
                                diiResult,
                                tefResult,
                                proteinDistResult,
                                frontLoadResult,
                                calorieCyclingResult,
                                weekdayWeekendResult,
                                mealRegularityResult,
                                foodDiversityResult,
                            ).any { it != null }
                        AnalyticsLoadingIndicator(nutritionLoading, hasNutritionContent)
                        if (hasNutritionContent || !nutritionLoading) {
                            novaResult?.let {
                                NOVAScoreCard(it)
                                Spacer(Modifier.height(Dimens.CardGap))
                            }
                            omegaResult?.let {
                                OmegaRatioCard(it, referenceSet, referenceTable)
                                Spacer(Modifier.height(Dimens.CardGap))
                            }
                            diiResult?.let {
                                DIIScoreCard(it)
                                Spacer(Modifier.height(Dimens.CardGap))
                            }
                            tefResult?.let {
                                TEFCard(it)
                                Spacer(Modifier.height(Dimens.CardGap))
                            }
                            proteinDistResult?.let {
                                ProteinDistributionCard(it)
                                Spacer(Modifier.height(Dimens.CardGap))
                            }
                            frontLoadResult?.let {
                                CalorieFrontLoadingCard(it)
                                Spacer(Modifier.height(Dimens.CardGap))
                            }
                            calorieCyclingResult?.let {
                                CalorieCyclingCard(it)
                                Spacer(Modifier.height(Dimens.CardGap))
                            }
                            weekdayWeekendResult?.let {
                                WeekdayWeekendCard(it, rangeDays)
                                Spacer(Modifier.height(Dimens.CardGap))
                            }
                            mealRegularityResult?.let {
                                MealRegularityCard(it)
                                Spacer(Modifier.height(Dimens.CardGap))
                            }
                            foodDiversityResult?.let {
                                FoodDiversityCard(it, rangeDays)
                                Spacer(Modifier.height(Dimens.CardGap))
                            }
                        }
                    }

                    2 -> {
                        val tdeeResult by viewModel.tdeeResult.collectAsStateWithLifecycle()
                        val plateauResult by viewModel.plateauResult.collectAsStateWithLifecycle()
                        val weightForecastResult by viewModel.weightForecastResult.collectAsStateWithLifecycle()
                        val sodiumWeightResult by viewModel.sodiumWeightResult.collectAsStateWithLifecycle()
                        val caloricLagResult by viewModel.caloricLagResult.collectAsStateWithLifecycle()
                        val macroImpactResult by viewModel.macroImpactResult.collectAsStateWithLifecycle()
                        val mealTimingSummary by viewModel.mealTimingSummary.collectAsStateWithLifecycle()
                        val nutrientAdequacyResult by viewModel.nutrientAdequacyResult.collectAsStateWithLifecycle()
                        val nutrientAdequacyDays by viewModel.nutrientAdequacyDays.collectAsStateWithLifecycle()
                        val hasWeightContent =
                            listOf(tdeeResult, plateauResult, weightForecastResult, sodiumWeightResult, caloricLagResult, mealTimingSummary)
                                .any { it != null } ||
                                macroImpactResult.isNotEmpty() ||
                                nutrientAdequacyResult.isNotEmpty()
                        AnalyticsLoadingIndicator(weightLoading, hasWeightContent)
                        if (hasWeightContent || !weightLoading) {
                            tdeeResult?.let {
                                AdaptiveTDEECard(it, rangeDays)
                                Spacer(Modifier.height(Dimens.CardGap))
                            }
                            plateauResult?.let {
                                PlateauDetectionCard(it, rangeDays)
                                Spacer(Modifier.height(Dimens.CardGap))
                            }
                            weightForecastResult?.let { forecast ->
                                tdeeResult?.let { WeightForecastCard(forecast, it, rangeDays) }
                                Spacer(Modifier.height(Dimens.CardGap))
                            }
                            sodiumWeightResult?.let {
                                SodiumWeightCard(it, rangeDays)
                                Spacer(Modifier.height(Dimens.CardGap))
                            }
                            caloricLagResult?.let {
                                CaloricLagCard(it, rangeDays)
                                Spacer(Modifier.height(Dimens.CardGap))
                            }
                            if (macroImpactResult.isNotEmpty()) {
                                MacroImpactCard(macroImpactResult, rangeDays)
                                Spacer(Modifier.height(Dimens.CardGap))
                            }
                            MealTimingWeightCard(mealTimingSummary)
                            Spacer(Modifier.height(Dimens.CardGap))
                            if (nutrientAdequacyResult.isNotEmpty()) {
                                NutrientAdequacyCard(nutrientAdequacyResult, nutrientAdequacyDays, referenceSet, referenceSex)
                            }
                        }
                    }

                    3 -> {
                        val sleepEntries by viewModel.sleepEntries.collectAsStateWithLifecycle()
                        val sleepFoodCorrelation by viewModel.sleepFoodCorrelation.collectAsStateWithLifecycle()
                        var sleepEntryToDelete by remember { mutableStateOf<SleepEntry?>(null) }

                        SleepSection(
                            sleepEntries = sleepEntries,
                            onLogSleep = { navController.openDestination("sleep", barRoutes) },
                            onDelete = { sleepEntryToDelete = it },
                        )

                        // Sleep-Food Correlation
                        if (sleepFoodCorrelation.size >= 3) {
                            Spacer(modifier = Modifier.height(Dimens.CardGap))
                            EveningEatingSection(sleepFoodCorrelation)
                        }

                        Spacer(modifier = Modifier.height(Dimens.CardGap))

                        // Sleep analytics cards are now computed on-device from the local DB.
                        val foodSleepResult by viewModel.foodSleepResult.collectAsStateWithLifecycle()
                        val nutrientSleepCorrelations by viewModel.nutrientSleepCorrelations.collectAsStateWithLifecycle()
                        val preSleepTimingSummary by viewModel.preSleepTimingSummary.collectAsStateWithLifecycle()
                        val caffeineSleepResult by viewModel.caffeineSleepResult.collectAsStateWithLifecycle()
                        val hasSleepContent =
                            foodSleepResult != null ||
                                preSleepTimingSummary != null ||
                                caffeineSleepResult != null ||
                                nutrientSleepCorrelations.isNotEmpty()
                        AnalyticsLoadingIndicator(sleepLoading, hasSleepContent)
                        if (hasSleepContent || !sleepLoading) {
                            FoodSleepCard(foodSleepResult, rangeDays)
                            Spacer(Modifier.height(Dimens.CardGap))
                            NutrientSleepCard(nutrientSleepCorrelations, rangeDays)
                            Spacer(Modifier.height(Dimens.CardGap))
                            PreSleepWindowCard(preSleepTimingSummary)
                            Spacer(Modifier.height(Dimens.CardGap))
                            CaffeineSleepCard(caffeineSleepResult, rangeDays)
                        }

                        sleepEntryToDelete?.let { entry ->
                            LedgerAlertDialog(
                                onDismissRequest = { sleepEntryToDelete = null },
                                title = stringResource(R.string.sleep_delete_dialog_title),
                                text = stringResource(R.string.sleep_delete_dialog_text, formatIsoDate(entry.entryDate)),
                                confirmButton = {
                                    DialogAction(
                                        text = stringResource(R.string.action_delete),
                                        onClick = {
                                            viewModel.deleteSleepEntry(entry.id)
                                            sleepEntryToDelete = null
                                        },
                                        tone = DialogActionTone.Destructive,
                                    )
                                },
                                dismissButton = {
                                    DialogAction(
                                        stringResource(R.string.dialog_cancel),
                                        { sleepEntryToDelete = null },
                                        tone = DialogActionTone.Dismiss,
                                    )
                                },
                            )
                        }
                    }
                }

                if (isLocalMode) {
                    Spacer(modifier = Modifier.height(Dimens.CardGap))
                    Text(
                        stringResource(R.string.insights_more_with_account),
                        style = Ledger.type.label,
                        color = Ledger.colors.secondary,
                        modifier = Modifier.fillMaxWidth(),
                        textAlign = TextAlign.Center,
                    )
                }

                Spacer(modifier = Modifier.height(24.dp))
            }
        }
    }
}

/**
 * A spinner only while nothing has loaded yet; a reload over existing content keeps it on
 * screen under a thin progress bar so the tab does not shrink and clamp the scroll.
 */
@Composable
private fun AnalyticsLoadingIndicator(
    loading: Boolean,
    hasContent: Boolean,
) {
    if (loading && !hasContent) {
        LedgerLoadingRow(Modifier.padding(vertical = 8.dp))
    } else {
        Box(Modifier.fillMaxWidth().height(Dimens.MacroBarHeight)) {
            if (loading) LedgerProgressBar(progress = null)
        }
    }
}

/** A small secondary eyebrow that opens a sub-block inside a section ("Macro trends"). */
@Composable
private fun SubLabel(text: String) {
    Eyebrow(text, modifier = Modifier.padding(top = 18.dp, bottom = 8.dp))
}

/**
 * Trends: the average daily calories as the figure, their line over the range with its
 * highest and lowest day, then a small line per macro with its daily average.
 */
@Composable
private fun TrendsSection(dailyStats: List<DailyStatsEntry>) {
    val kcal = stringResource(R.string.insights_kcal_unit)
    CollapsibleCard(
        title = stringResource(R.string.insights_trends),
        sectionId = "trends",
        status = { SectionStatus(pluralStringResource(R.plurals.insights_days_count, dailyStats.size, dailyStats.size)) },
    ) {
        val calories = dailyStats.map { it.calories.toFloat() }
        InsightFigure(dailyStats.map { it.calories }.average().formatAsInt(), stringResource(R.string.insights_kcal_avg_daily))
        InsightGap(12.dp)
        SimpleLineChart(
            data = calories,
            color = Ledger.colors.accent,
            modifier = Modifier.fillMaxWidth().height(120.dp),
            unit = kcal,
            showRange = true,
            contentDescription = trendDescription(stringResource(R.string.insights_calorie_trend), calories, kcal),
        )
        SubLabel(stringResource(R.string.insights_macro_trends))
        MacroTrendRow(stringResource(R.string.macro_protein), dailyStats.map { it.protein.toFloat() }, Ledger.colors.protein)
        MacroTrendRow(stringResource(R.string.macro_carbs), dailyStats.map { it.carbs.toFloat() }, Ledger.colors.carbs)
        MacroTrendRow(stringResource(R.string.macro_fat), dailyStats.map { it.fat.toFloat() }, Ledger.colors.fat)
        MacroTrendRow(stringResource(R.string.macro_fiber), dailyStats.map { it.fiber.toFloat() }, Ledger.colors.fiber)
    }
}

@Composable
private fun trendDescription(
    label: String,
    data: List<Float>,
    unit: String,
): String {
    val suffix = if (unit.isEmpty()) "" else " $unit"
    val decimals = if ((data.maxOrNull() ?: 0f) < 20f) 1 else 0
    return stringResource(
        R.string.insights_trend_chart_description,
        label,
        data.size,
        formatLocalizedNumber(data.minOrNull()?.toDouble() ?: 0.0, decimals) + suffix,
        formatLocalizedNumber(data.maxOrNull()?.toDouble() ?: 0.0, decimals) + suffix,
    )
}

@Composable
private fun MacroTrendRow(
    label: String,
    data: List<Float>,
    color: androidx.compose.ui.graphics.Color,
) {
    val avg = if (data.isNotEmpty()) data.average() else 0.0
    Column(modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            val secondary = Ledger.colors.secondary
            val suffixSize = Ledger.type.label.fontSize
            val avgDaily = stringResource(R.string.insights_avg_daily)
            Text(
                buildAnnotatedString {
                    append(label)
                    append(" ")
                    withStyle(SpanStyle(fontSize = suffixSize, color = secondary)) { append(avgDaily) }
                },
                style = Ledger.type.bodyDense,
                color = Ledger.colors.ink,
                modifier = Modifier.weight(1f),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                stringResource(R.string.insights_grams_avg_value, avg.formatAsInt()),
                style = Ledger.type.rowValue,
                color = Ledger.colors.secondary,
                maxLines = 1,
            )
        }
        SimpleLineChart(
            data = data,
            color = color,
            modifier = Modifier.fillMaxWidth().height(36.dp),
            unit = "g",
            contentDescription = trendDescription(label, data, "g"),
        )
        // The sparkline's own hairline baseline closes the row.
        Spacer(Modifier.height(10.dp))
    }
}

/**
 * Meal distribution: the biggest meal's share as the figure, every meal's share of the
 * calories as a split bar in steps of ink, then each meal with its calories and share.
 */
@Composable
private fun MealDistributionSection(
    entries: List<MealBreakdownEntry>,
    totalCalories: Double,
) {
    val valid = entries.filter { it.calories.isFinite() && it.calories >= 0 }
    val shades = valid.indices.map { inkShade(it) }
    CollapsibleCard(title = stringResource(R.string.insights_meal_distribution), sectionId = "meals") {
        val biggest = valid.maxByOrNull { it.calories }
        if (biggest != null) {
            InsightFigure("${(biggest.calories / totalCalories * 100).roundToInt()}%", mealTypeDisplayName(biggest.mealType))
            InsightGap()
        }
        val description =
            valid
                .map {
                    stringResource(
                        R.string.insights_meal_split_item,
                        mealTypeDisplayName(it.mealType),
                        (it.calories / totalCalories * 100).roundToInt(),
                    )
                }.joinToString(", ")
        MacroSplitBar(
            segments = valid.mapIndexed { i, entry -> SplitSegment((entry.calories / totalCalories).toFloat(), shades[i]) },
            contentDescription = description,
        )
        InsightGap(8.dp)
        valid.forEachIndexed { index, entry ->
            LedgerRow(
                label = mealTypeDisplayName(entry.mealType),
                value =
                    stringResource(
                        R.string.insights_meal_pct_format,
                        entry.calories.formatAsInt(),
                        (entry.calories / totalCalories * 100).formatAsInt(),
                    ),
                minHeight = 36.dp,
                divider = index != valid.lastIndex,
                leading = { ShadeSwatch(shades[index]) },
            )
        }
    }
}

/**
 * Macro balance: the radar of each macro's average against its goal, then the same shares as
 * rows that open the foods behind them ([onSources] is null where that list is unavailable).
 */
@Composable
private fun MacroBalanceSection(
    dailyStats: List<DailyStatsEntry>,
    goals: Goals,
    onSources: ((MacroSource) -> Unit)?,
) {
    CollapsibleCard(title = stringResource(R.string.insights_macro_balance), sectionId = "radar") {
        val shares =
            MacroSource.entries.associateWith { source ->
                val goal =
                    when (source) {
                        MacroSource.PROTEIN -> goals.proteinGoal
                        MacroSource.CARBS -> goals.carbGoal
                        MacroSource.FAT -> goals.fatGoal
                        MacroSource.FIBER -> goals.fiberGoal
                    }
                (dailyStats.map { source.of(it) }.average() / goal.coerceAtLeast(1.0)).toFloat()
            }
        MacroRadarChart(axes = MacroSource.entries.map { RadarAxis(stringResource(it.label), shares.getValue(it), it.color) })
        InsightGap(8.dp)
        val sourcesLabel = stringResource(R.string.insights_macro_sources_title)
        MacroSource.entries.forEachIndexed { index, source ->
            LedgerRow(
                label = stringResource(source.label),
                suffix = stringResource(R.string.insights_of_goal),
                value = "${(shares.getValue(source) * 100).roundToInt()}%",
                valueColor = Ledger.colors.ink,
                minHeight = 40.dp,
                onClick = onSources?.let { { it(source) } },
                divider = index != MacroSource.entries.lastIndex,
                leading = { ShadeSwatch(source.color) },
                trailing =
                    onSources?.let {
                        {
                            Icon(
                                Icons.AutoMirrored.Filled.KeyboardArrowRight,
                                contentDescription = sourcesLabel,
                                tint = Ledger.colors.tertiary,
                                modifier = Modifier.size(18.dp),
                            )
                        }
                    },
            )
        }
    }
}

@Composable
private fun TopFoodRow(
    rank: Int,
    food: TopFoodEntry,
    divider: Boolean,
) {
    Column(modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier.fillMaxWidth().heightIn(min = Dimens.TouchTarget).padding(vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("$rank", style = Ledger.type.rowValue, color = Ledger.colors.secondary, modifier = Modifier.width(20.dp))
            Text(
                food.foodName,
                style = Ledger.type.bodyDense,
                color = Ledger.colors.ink,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Column(horizontalAlignment = Alignment.End) {
                Text(stringResource(R.string.insights_count_x, food.count), style = Ledger.type.rowTotal, color = Ledger.colors.ink)
                Text(
                    stringResource(R.string.format_kcal, food.calories.formatAsInt()),
                    style = Ledger.type.meta,
                    color = Ledger.colors.secondary,
                )
            }
        }
        if (divider) HairlineRule()
    }
}

/**
 * Goal adherence: the share of daily goal checks met as the figure on a 0 to 100 scale, then
 * each macro's days met as a bar in its colour with the rule it is held to and the misses.
 */
@Composable
private fun GoalAdherenceCard(
    dailyStats: List<DailyStatsEntry>,
    goals: Goals,
    prefs: Preferences?,
) {
    val daysWithEntries = dailyStats.count { it.calories > 0 }
    if (daysWithEntries == 0) return

    val rows =
        summarizeGoalAdherence(
            dailyStats,
            goals,
            activityAdjustment = prefs?.activityGoalAdjustment ?: false,
            activityCreditPercent = prefs?.activityCreditPercent ?: 100,
        )
    val metTotal = rows.sumOf { it.met }
    val eligibleTotal = rows.sumOf { it.eligible }
    val overallPct = if (eligibleTotal > 0) (metTotal * 100f / eligibleTotal).roundToInt() else 0

    CollapsibleCard(
        title = stringResource(R.string.insights_goal_adherence),
        sectionId = "goals",
        status = { SectionStatus(pluralStringResource(R.plurals.insights_days_with_entries, daysWithEntries, daysWithEntries)) },
    ) {
        InsightFigure("$overallPct%", stringResource(R.string.insights_goal_checks_met, metTotal, eligibleTotal))
        InsightGap()
        ScaleBar(
            marker = overallPct / 100f,
            ticks = listOf(ScaleTick(0f, "0%"), ScaleTick(0.5f, "50%"), ScaleTick(1f, "100%")),
            contentDescription = stringResource(R.string.insights_score_scale_description, "$overallPct"),
        )
        InsightGap(8.dp)

        rows.forEachIndexed { index, row ->
            val (label, color) =
                when (row.macro) {
                    GoalMacro.CALORIES -> stringResource(R.string.macro_calories) to Ledger.colors.accent
                    GoalMacro.PROTEIN -> stringResource(R.string.macro_protein) to Ledger.colors.protein
                    GoalMacro.CARBS -> stringResource(R.string.macro_carbs) to Ledger.colors.carbs
                    GoalMacro.FAT -> stringResource(R.string.macro_fat) to Ledger.colors.fat
                    GoalMacro.FIBER -> stringResource(R.string.macro_fiber) to Ledger.colors.fiber
                }
            val goalValue = row.macro.goalOf(goals)
            val goalText =
                if (row.macro == GoalMacro.CALORIES) {
                    "${goalValue.formatAsInt()} kcal"
                } else {
                    "${goalValue.formatAsInt()} g"
                }
            val ruleText =
                when (row.macro.rule) {
                    GoalRule.MINIMUM -> stringResource(R.string.insights_goal_rule_minimum, goalText)
                    GoalRule.MAXIMUM -> stringResource(R.string.insights_goal_rule_maximum, goalText)
                    GoalRule.RANGE -> stringResource(R.string.insights_goal_rule_range, goalText)
                }
            val misses =
                listOfNotNull(
                    if (row.below > 0) stringResource(R.string.insights_goal_days_below, row.below) else null,
                    if (row.above > 0) stringResource(R.string.insights_goal_days_above, row.above) else null,
                )
            InsightBarRow(
                label = label,
                suffix = ruleText,
                value = stringResource(R.string.insights_goal_days_met, row.met, row.eligible),
                progress = if (row.eligible > 0) row.met.toFloat() / row.eligible else 0f,
                color = color,
                caption = misses.takeIf { it.isNotEmpty() }?.joinToString(" · "),
                captionStyle = Ledger.type.caption,
                divider = index != rows.lastIndex,
            )
        }
        if (prefs?.activityGoalAdjustment == true) {
            InsightGap()
            Text(
                stringResource(R.string.insights_goal_activity_note),
                style = Ledger.type.label,
                color = Ledger.colors.secondary,
            )
        }
    }
}

/**
 * Sleep: the average duration as the figure, the average quality on its 0 to 10 scale, the
 * quality and duration lines once there are three nights, then the last five nights as a
 * ledger with a delete action each. The header's "+" logs a night.
 */
@Composable
private fun SleepSection(
    sleepEntries: List<SleepEntry>,
    onLogSleep: () -> Unit,
    onDelete: (SleepEntry) -> Unit,
) {
    val sleepByDate = remember(sleepEntries) { sleepEntries.sortedBy { it.entryDate } }
    val recentSleep = remember(sleepEntries) { sleepEntries.sortedByDescending { it.entryDate }.take(5) }
    val hours = stringResource(R.string.insights_hours_unit)
    CollapsibleCard(
        title = stringResource(R.string.sleep_section_title),
        sectionId = "sleep",
        status = {
            SectionIconAction(
                Icons.Default.Add,
                stringResource(R.string.sleep_log_content_desc),
                onLogSleep,
                tint = Ledger.colors.accent,
            )
        },
    ) {
        if (sleepEntries.isEmpty()) {
            InsightNote(stringResource(R.string.sleep_no_entries))
            return@CollapsibleCard
        }
        val avgQuality = sleepEntries.map { it.quality }.average()
        val avgDuration = sleepEntries.map { it.durationMinutes }.average()
        val qualityText = formatLocalizedNumber(avgQuality, 1, minDecimals = 1)
        InsightFigure(
            formatLocalizedNumber(avgDuration / 60.0, 1, minDecimals = 1),
            stringResource(R.string.insights_sleep_duration_figure_label),
        )
        InsightGap(8.dp)
        LedgerRow(
            label = stringResource(R.string.sleep_avg_quality),
            value = stringResource(R.string.insights_quality_out_of_10, qualityText),
            valueColor = Ledger.colors.ink,
            divider = false,
            minHeight = 32.dp,
        )
        SleepQualityScale(avgQuality, qualityText)

        if (sleepEntries.size >= 3) {
            SubLabel(stringResource(R.string.sleep_quality_trend))
            val quality = sleepByDate.map { it.quality.toFloat() }
            SimpleLineChart(
                data = quality,
                color = Ledger.colors.ink,
                modifier = Modifier.fillMaxWidth().height(72.dp),
                decimals = 1,
                showRange = true,
                contentDescription = trendDescription(stringResource(R.string.sleep_quality_trend), quality, ""),
            )
            SubLabel(stringResource(R.string.sleep_duration_trend))
            val duration = sleepByDate.map { it.durationMinutes.toFloat() / 60f }
            SimpleLineChart(
                data = duration,
                color = Ledger.colors.ink,
                modifier = Modifier.fillMaxWidth().height(72.dp),
                unit = hours,
                decimals = 1,
                showRange = true,
                contentDescription = trendDescription(stringResource(R.string.sleep_duration_trend), duration, hours),
            )
        }

        SubLabel(stringResource(R.string.sleep_recent))
        recentSleep.forEachIndexed { index, entry ->
            LedgerRow(
                label = formatIsoDate(entry.entryDate),
                labelStyle = Ledger.type.rowValueLarge,
                value =
                    stringResource(
                        R.string.insights_sleep_row_value,
                        formatLocalizedNumber(entry.durationMinutes / 60.0, 1, minDecimals = 1),
                        formatLocalizedNumber(entry.quality, 1),
                    ),
                minHeight = Dimens.TouchTarget,
                divider = index != recentSleep.lastIndex,
                trailing = {
                    HeaderIconAction(
                        Icons.Default.Delete,
                        stringResource(R.string.sleep_delete_content_desc),
                        { onDelete(entry) },
                        tint = Ledger.colors.secondary,
                    )
                },
            )
        }
    }
}

/**
 * Sleep and evening eating: how much better (or worse) nights were after a light evening as
 * the figure, then the light and heavy evenings' average quality as bars on the 0 to 10 scale.
 */
@Composable
private fun EveningEatingSection(correlation: List<SleepFoodCorrelationEntry>) {
    CollapsibleCard(title = stringResource(R.string.sleep_evening_eating_title), sectionId = "sleepfood") {
        InsightNote(stringResource(R.string.sleep_evening_eating_description))
        InsightGap()
        val withCalories = correlation.filter { it.eveningCalories != null }
        if (withCalories.size < 3) {
            InsightNote(stringResource(R.string.insights_need_more_evening_data))
            return@CollapsibleCard
        }
        val avgCalories = withCalories.map { it.eveningCalories!! }.average()
        val highCalDays = withCalories.filter { it.eveningCalories!! > avgCalories }
        val lowCalDays = withCalories.filter { it.eveningCalories!! <= avgCalories }
        val highCalAvgQuality = if (highCalDays.isNotEmpty()) highCalDays.map { it.sleepQuality }.average() else 0.0
        val lowCalAvgQuality = if (lowCalDays.isNotEmpty()) lowCalDays.map { it.sleepQuality }.average() else 0.0
        val delta = lowCalAvgQuality - highCalAvgQuality

        InsightFigure(signedNumber(delta, 1), stringResource(R.string.insights_evening_delta_label))
        InsightGap(8.dp)
        InsightBarRow(
            label = stringResource(R.string.sleep_light_evening),
            suffix = stringResource(R.string.insights_below_avg_cal, avgCalories.formatAsInt()),
            value = stringResource(R.string.insights_quality_out_of_10, formatLocalizedNumber(lowCalAvgQuality, 1, minDecimals = 1)),
            progress = (lowCalAvgQuality / 10.0).toFloat(),
        )
        InsightBarRow(
            label = stringResource(R.string.sleep_heavy_evening),
            suffix = stringResource(R.string.insights_above_avg_cal, avgCalories.formatAsInt()),
            value = stringResource(R.string.insights_quality_out_of_10, formatLocalizedNumber(highCalAvgQuality, 1, minDecimals = 1)),
            progress = (highCalAvgQuality / 10.0).toFloat(),
            divider = false,
        )
        if (kotlin.math.abs(delta) > 0.3) {
            InsightGap(8.dp)
            val message =
                if (delta > 0) {
                    stringResource(R.string.insights_lighter_evening_correlation).format(delta)
                } else {
                    stringResource(R.string.insights_heavier_evening_correlation).format(-delta)
                }
            InsightNote(message, color = Ledger.colors.ink)
        }
    }
}
