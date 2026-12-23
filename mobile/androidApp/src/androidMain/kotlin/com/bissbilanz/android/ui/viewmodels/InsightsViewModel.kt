package com.bissbilanz.android.ui.viewmodels

import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.bissbilanz.ErrorReporter
import com.bissbilanz.analytics.*
import com.bissbilanz.android.BuildConfig
import com.bissbilanz.android.R
import com.bissbilanz.android.StoreScreenshots
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.model.*
import com.bissbilanz.repository.AnalyticsRepository
import com.bissbilanz.repository.GoalsRepository
import com.bissbilanz.repository.PreferencesRepository
import com.bissbilanz.repository.SleepRepository
import com.bissbilanz.repository.StatsRepository
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.datetime.*
import kotlin.time.Clock

class InsightsViewModel(
    private val statsRepo: StatsRepository,
    private val goalsRepo: GoalsRepository,
    private val sleepRepo: SleepRepository,
    private val errorReporter: ErrorReporter,
    private val analyticsRepo: AnalyticsRepository,
    appModeManager: AppModeManager,
    private val savedStateHandle: SavedStateHandle,
    private val prefsRepo: PreferencesRepository,
) : ViewModel() {
    /**
     * True when the app runs in anonymous Local mode. Server-only insights (weekly/monthly
     * stats, streaks, top foods, meal breakdown and all AnalyticsRepository-backed cards)
     * are skipped and their UI is hidden; locally computable data (daily stats, calendar,
     * goals, sleep log) keeps working. Constant for the lifetime of this ViewModel — mode
     * changes recreate the whole navigation graph.
     */
    val isLocalMode: Boolean = appModeManager.isLocal

    private val _weeklyStats = MutableStateFlow<MacroTotals?>(null)
    val weeklyStats: StateFlow<MacroTotals?> = _weeklyStats.asStateFlow()

    private val _monthlyStats = MutableStateFlow<MacroTotals?>(null)
    val monthlyStats: StateFlow<MacroTotals?> = _monthlyStats.asStateFlow()

    private val _streaks = MutableStateFlow<StreaksResponse?>(null)
    val streaks: StateFlow<StreaksResponse?> = _streaks.asStateFlow()

    private val _topFoods = MutableStateFlow<List<TopFoodEntry>>(emptyList())
    val topFoods: StateFlow<List<TopFoodEntry>> = _topFoods.asStateFlow()

    private val _macroSources = MutableStateFlow<MacroSourcesState>(MacroSourcesState.Loading)
    val macroSources: StateFlow<MacroSourcesState> = _macroSources.asStateFlow()
    private var macroSourcesJob: Job? = null

    private val _dailyStats = MutableStateFlow<List<DailyStatsEntry>>(emptyList())
    val dailyStats: StateFlow<List<DailyStatsEntry>> = _dailyStats.asStateFlow()

    private val _mealBreakdown = MutableStateFlow<List<MealBreakdownEntry>>(emptyList())
    val mealBreakdown: StateFlow<List<MealBreakdownEntry>> = _mealBreakdown.asStateFlow()

    val goals: StateFlow<Goals?> =
        goalsRepo
            .goals()
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    val prefs: StateFlow<Preferences?> =
        prefsRepo
            .preferences()
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    private val _snackbarMessage = MutableStateFlow<UiMessage?>(null)
    val snackbarMessage: StateFlow<UiMessage?> = _snackbarMessage.asStateFlow()

    // Range, tab and calendar position are backed by SavedStateHandle so they
    // survive process death. The range opens on 30 days, as on the web and iOS.
    val selectedRange: StateFlow<Int> =
        savedStateHandle.getStateFlow(KEY_SELECTED_RANGE, RANGE_DAYS.indexOf(INSIGHTS_DEFAULT_RANGE_DAYS))

    private val _calendarDays = MutableStateFlow<List<CalendarDay>>(emptyList())
    val calendarDays: StateFlow<List<CalendarDay>> = _calendarDays.asStateFlow()

    val calendarMonth: StateFlow<Int> =
        savedStateHandle.getStateFlow(
            KEY_CALENDAR_MONTH,
            Clock.System
                .todayIn(TimeZone.currentSystemDefault())
                .month.number,
        )

    val calendarYear: StateFlow<Int> =
        savedStateHandle.getStateFlow(
            KEY_CALENDAR_YEAR,
            Clock.System.todayIn(TimeZone.currentSystemDefault()).year,
        )

    // Sleep
    val sleepEntries: StateFlow<List<SleepEntry>> =
        sleepRepo
            .entries()
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), emptyList())

    private val _sleepFoodCorrelation = MutableStateFlow<List<SleepFoodCorrelationEntry>>(emptyList())
    val sleepFoodCorrelation: StateFlow<List<SleepFoodCorrelationEntry>> = _sleepFoodCorrelation.asStateFlow()

    // Tab navigation
    val selectedTab: StateFlow<Int> = savedStateHandle.getStateFlow(KEY_SELECTED_TAB, 0)

    // Loading
    private val _nutritionLoading = MutableStateFlow(false)
    val nutritionLoading: StateFlow<Boolean> = _nutritionLoading.asStateFlow()
    private val _weightLoading = MutableStateFlow(false)
    val weightLoading: StateFlow<Boolean> = _weightLoading.asStateFlow()
    private val _sleepLoading = MutableStateFlow(false)
    val sleepLoading: StateFlow<Boolean> = _sleepLoading.asStateFlow()

    // Nutrition results (10)
    private val _novaResult = MutableStateFlow<NOVAResult?>(null)
    val novaResult: StateFlow<NOVAResult?> = _novaResult.asStateFlow()
    private val _omegaResult = MutableStateFlow<OmegaResult?>(null)
    val omegaResult: StateFlow<OmegaResult?> = _omegaResult.asStateFlow()
    private val _diiResult = MutableStateFlow<DIIResult?>(null)
    val diiResult: StateFlow<DIIResult?> = _diiResult.asStateFlow()
    private val _tefResult = MutableStateFlow<TEFResult?>(null)
    val tefResult: StateFlow<TEFResult?> = _tefResult.asStateFlow()
    private val _proteinDistributionResult = MutableStateFlow<ProteinDistributionResult?>(null)
    val proteinDistributionResult: StateFlow<ProteinDistributionResult?> = _proteinDistributionResult.asStateFlow()
    private val _frontLoadingResult = MutableStateFlow<FrontLoadingResult?>(null)
    val frontLoadingResult: StateFlow<FrontLoadingResult?> = _frontLoadingResult.asStateFlow()
    private val _calorieCyclingResult = MutableStateFlow<CalorieCyclingResult?>(null)
    val calorieCyclingResult: StateFlow<CalorieCyclingResult?> = _calorieCyclingResult.asStateFlow()
    private val _weekdayWeekendResult = MutableStateFlow<WeekdayWeekendResult?>(null)
    val weekdayWeekendResult: StateFlow<WeekdayWeekendResult?> = _weekdayWeekendResult.asStateFlow()
    private val _mealRegularityResult = MutableStateFlow<MealRegularityResult?>(null)
    val mealRegularityResult: StateFlow<MealRegularityResult?> = _mealRegularityResult.asStateFlow()
    private val _foodDiversityResult = MutableStateFlow<FoodDiversityResult?>(null)
    val foodDiversityResult: StateFlow<FoodDiversityResult?> = _foodDiversityResult.asStateFlow()

    // Weight results (8)
    private val _tdeeResult = MutableStateFlow<TDEEResult?>(null)
    val tdeeResult: StateFlow<TDEEResult?> = _tdeeResult.asStateFlow()
    private val _plateauResult = MutableStateFlow<PlateauResult?>(null)
    val plateauResult: StateFlow<PlateauResult?> = _plateauResult.asStateFlow()
    private val _weightForecastResult = MutableStateFlow<WeightForecast?>(null)
    val weightForecastResult: StateFlow<WeightForecast?> = _weightForecastResult.asStateFlow()
    private val _sodiumWeightResult = MutableStateFlow<SodiumWeightResult?>(null)
    val sodiumWeightResult: StateFlow<SodiumWeightResult?> = _sodiumWeightResult.asStateFlow()
    private val _caloricLagResult = MutableStateFlow<CaloricLagResult?>(null)
    val caloricLagResult: StateFlow<CaloricLagResult?> = _caloricLagResult.asStateFlow()
    private val _macroImpactResult = MutableStateFlow<List<NutrientCorrelation>>(emptyList())
    val macroImpactResult: StateFlow<List<NutrientCorrelation>> = _macroImpactResult.asStateFlow()
    private val _mealTimingSummary = MutableStateFlow<MealTimingSummary?>(null)
    val mealTimingSummary: StateFlow<MealTimingSummary?> = _mealTimingSummary.asStateFlow()
    private val _nutrientAdequacyResult = MutableStateFlow<List<NutrientAdequacyItem>>(emptyList())
    val nutrientAdequacyResult: StateFlow<List<NutrientAdequacyItem>> = _nutrientAdequacyResult.asStateFlow()
    private val _nutrientAdequacyDays = MutableStateFlow(0)
    val nutrientAdequacyDays: StateFlow<Int> = _nutrientAdequacyDays.asStateFlow()
    private val _referenceSet = MutableStateFlow(DEFAULT_NUTRIENT_REFERENCE_SET)
    val referenceSet: StateFlow<String> = _referenceSet.asStateFlow()
    private val _referenceTable = MutableStateFlow(RDA_VALUES)
    val referenceTable: StateFlow<List<RdaEntry>> = _referenceTable.asStateFlow()
    private val _referenceSex = MutableStateFlow<String?>(null)
    val referenceSex: StateFlow<String?> = _referenceSex.asStateFlow()

    // Sleep results (4)
    private val _foodSleepResult = MutableStateFlow<FoodSleepResult?>(null)
    val foodSleepResult: StateFlow<FoodSleepResult?> = _foodSleepResult.asStateFlow()
    private val _nutrientSleepCorrelations = MutableStateFlow<List<NutrientCorrelation>>(emptyList())
    val nutrientSleepCorrelations: StateFlow<List<NutrientCorrelation>> = _nutrientSleepCorrelations.asStateFlow()
    private val _preSleepTimingSummary = MutableStateFlow<MealTimingSummary?>(null)
    val preSleepTimingSummary: StateFlow<MealTimingSummary?> = _preSleepTimingSummary.asStateFlow()
    private val _caffeineSleepResult = MutableStateFlow<CaffeineSleepResult?>(null)
    val caffeineSleepResult: StateFlow<CaffeineSleepResult?> = _caffeineSleepResult.asStateFlow()

    // A tab only counts as loaded once its bundle arrived, so a failed load retries the
    // next time the tab is opened. Each tab's job is cancelled when the range changes so a
    // slower load for the old range never publishes over the new one.
    private val loadedTabs = mutableSetOf<Int>()
    private val tabJobs = mutableMapOf<Int, Job>()
    private val tabLoadIds = mutableMapOf<Int, Int>()
    private var nextTabLoadId = 0
    private var dataJob: Job? = null
    private var calendarJob: Job? = null

    /** The omega card judges each fatty acid against the adequate intake for the user's sex. */
    private data class InsightsKey(
        val range: Pair<String, String>,
        val references: InsightsReferences,
    )

    private data class InsightsReferences(
        val biologicalSex: String?,
        val referenceSet: String,
        val customReferences: Map<String, Double>?,
    )

    private fun referencesOf(prefs: Preferences?): InsightsReferences {
        val set = nutrientReferenceSet(prefs?.nutrientReferenceSet)
        return InsightsReferences(
            biologicalSex = prefs?.biologicalSex?.value,
            referenceSet = set,
            customReferences = prefs?.customNutrientReferences?.takeIf { set == "custom" },
        )
    }

    private var cachedInsights: Pair<InsightsKey, InsightsBundle>? = null
    private var inFlightInsights: Pair<InsightsKey, Deferred<InsightsBundle?>>? = null

    /**
     * All three analytics tabs read the same bundle; compute it once per range. Tabs
     * opened while it is still computing wait for the same computation.
     */
    private suspend fun getInsights(): InsightsBundle? {
        val key = InsightsKey(dateRange(), referencesOf(prefsRepo.preferences().first()))
        cachedInsights?.let { (cachedKey, bundle) -> if (cachedKey == key) return bundle }
        val deferred =
            inFlightInsights?.takeIf { it.first == key }?.second
                ?: viewModelScope
                    .async {
                        analyticsRepo.getInsights(
                            key.range.first,
                            key.range.second,
                            TimeZone.currentSystemDefault().id,
                            key.references.biologicalSex,
                            key.references.referenceSet,
                            key.references.customReferences,
                        )
                    }.also { inFlightInsights = key to it }
        return try {
            deferred.await()?.also { cachedInsights = key to it }
        } finally {
            if (inFlightInsights?.second === deferred && deferred.isCompleted) inFlightInsights = null
        }
    }

    init {
        // Debug-only: the store screenshot run opens Insights on a chosen tab, over 30 days
        // unless it asks for another range.
        if (BuildConfig.DEBUG) {
            StoreScreenshots.takeInsightsTab()?.let {
                val rangeDays = StoreScreenshots.takeInsightsRangeDays() ?: INSIGHTS_DEFAULT_RANGE_DAYS
                savedStateHandle[KEY_SELECTED_TAB] = it
                savedStateHandle[KEY_SELECTED_RANGE] = RANGE_DAYS.indexOf(rangeDays).takeIf { i -> i >= 0 } ?: 1
            }
        }
        loadData()
        loadCalendarStats()
        loadSleepData()
        // After process death the restored tab's analytics have not been loaded
        // in this instance yet — re-trigger its load.
        loadTabIfNeeded(selectedTab.value)
        // A changed biological sex or reference set changes the references the cards compare with.
        viewModelScope.launch {
            prefsRepo
                .preferences()
                .map { referencesOf(it) }
                .distinctUntilChanged()
                .drop(1)
                .collect {
                    invalidateAnalytics()
                    loadTabIfNeeded(selectedTab.value)
                }
        }
    }

    fun selectTab(index: Int) {
        savedStateHandle[KEY_SELECTED_TAB] = index
        loadTabIfNeeded(index)
    }

    private fun loadTabIfNeeded(index: Int) {
        if (index in loadedTabs || tabJobs[index]?.isActive == true) return
        when (index) {
            1 -> loadNutritionAnalytics()
            2 -> loadWeightAnalytics()
            3 -> loadSleepAnalytics()
        }
    }

    fun selectRange(index: Int) {
        savedStateHandle[KEY_SELECTED_RANGE] = index
        invalidateAnalytics()
        loadData()
        loadTabIfNeeded(selectedTab.value)
    }

    /** Pull-to-refresh: drops the cached analytics and reloads everything on screen. */
    fun refresh() {
        invalidateAnalytics()
        loadData()
        loadCalendarStats()
        loadSleepData()
        loadTabIfNeeded(selectedTab.value)
    }

    private fun invalidateAnalytics() {
        tabJobs.values.forEach { it.cancel() }
        tabJobs.clear()
        loadedTabs.clear()
        cachedInsights = null
        inFlightInsights?.second?.cancel()
        inFlightInsights = null
    }

    /**
     * The selected range as exactly N days ending today, as on the web and iOS. The
     * analytics load reaches further back on their own for insights that need more
     * days than the range holds (see LocalAnalytics.insights).
     */
    private fun dateRange(): Pair<String, String> {
        val today = Clock.System.todayIn(TimeZone.currentSystemDefault())
        val days = RANGE_DAYS.getOrElse(selectedRange.value) { RANGE_DAYS.last() }
        val startDate = today.minus(days - 1, DateTimeUnit.DAY).toString()
        val endDate = today.toString()
        return Pair(startDate, endDate)
    }

    fun prevMonth() {
        var m = calendarMonth.value - 1
        var y = calendarYear.value
        if (m < 1) {
            m = 12
            y--
        }
        savedStateHandle[KEY_CALENDAR_MONTH] = m
        savedStateHandle[KEY_CALENDAR_YEAR] = y
        loadCalendarStats()
    }

    fun nextMonth() {
        var m = calendarMonth.value + 1
        var y = calendarYear.value
        if (m > 12) {
            m = 1
            y++
        }
        savedStateHandle[KEY_CALENDAR_MONTH] = m
        savedStateHandle[KEY_CALENDAR_YEAR] = y
        loadCalendarStats()
    }

    fun loadCalendarStats() {
        calendarJob?.cancel()
        calendarJob =
            viewModelScope.launch {
                val monthStr = "%04d-%02d".format(calendarYear.value, calendarMonth.value)
                try {
                    val days = statsRepo.getCalendarStats(monthStr)
                    if (monthStr == "%04d-%02d".format(calendarYear.value, calendarMonth.value)) _calendarDays.value = days
                } catch (e: Exception) {
                    if (e is kotlinx.coroutines.CancellationException) throw e
                    errorReporter.captureException(e)
                    _calendarDays.value = emptyList()
                }
            }
    }

    fun loadSleepData() {
        viewModelScope.launch {
            val today = Clock.System.todayIn(TimeZone.currentSystemDefault())
            val startDate = today.minus(59, DateTimeUnit.DAY).toString()
            val endDate = today.toString()
            try {
                coroutineScope {
                    launch { sleepRepo.refresh(startDate, endDate) }
                    launch {
                        _sleepFoodCorrelation.value = sleepRepo.getSleepFoodCorrelation(startDate, endDate)
                    }
                }
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
            }
        }
    }

    fun createSleepEntry(entry: SleepCreate) {
        viewModelScope.launch {
            try {
                sleepRepo.createEntry(entry)
                _snackbarMessage.value = UiMessage(R.string.sleep_logged)
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                _snackbarMessage.value = UiMessage(R.string.sleep_log_failed)
            }
        }
    }

    fun deleteSleepEntry(id: String) {
        viewModelScope.launch {
            try {
                sleepRepo.deleteEntry(id)
                _snackbarMessage.value = UiMessage(R.string.sleep_deleted)
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                _snackbarMessage.value = UiMessage(R.string.sleep_delete_failed)
            }
        }
    }

    fun loadData() {
        dataJob?.cancel()
        dataJob =
            viewModelScope.launch {
                val days = RANGE_DAYS.getOrElse(selectedRange.value) { RANGE_DAYS.last() }
                val (startDate, endDate) = dateRange()

                try {
                    coroutineScope {
                        // Weekly/monthly stats, streaks, top foods and meal breakdown are
                        // server-only; in Local mode they stay empty and their cards are hidden.
                        val weeklyDeferred =
                            async {
                                if (isLocalMode) return@async null
                                try {
                                    statsRepo.getWeeklyStats().stats
                                } catch (e: Exception) {
                                    if (e is kotlinx.coroutines.CancellationException) throw e
                                    errorReporter.captureException(e)
                                    null
                                }
                            }
                        val monthlyDeferred =
                            async {
                                if (isLocalMode) return@async null
                                try {
                                    statsRepo.getMonthlyStats().stats
                                } catch (e: Exception) {
                                    if (e is kotlinx.coroutines.CancellationException) throw e
                                    errorReporter.captureException(e)
                                    null
                                }
                            }
                        val streaksDeferred =
                            async {
                                if (isLocalMode) return@async null
                                try {
                                    statsRepo.getStreaks()
                                } catch (e: Exception) {
                                    if (e is kotlinx.coroutines.CancellationException) throw e
                                    errorReporter.captureException(e)
                                    null
                                }
                            }
                        val topFoodsDeferred =
                            async {
                                if (isLocalMode) return@async emptyList()
                                try {
                                    statsRepo.getTopFoods(days).data
                                } catch (e: Exception) {
                                    if (e is kotlinx.coroutines.CancellationException) throw e
                                    errorReporter.captureException(e)
                                    null
                                }
                            }
                        val dailyStatsDeferred =
                            async {
                                try {
                                    statsRepo.getDailyStats(startDate, endDate).data
                                } catch (e: Exception) {
                                    if (e is kotlinx.coroutines.CancellationException) throw e
                                    errorReporter.captureException(e)
                                    null
                                }
                            }
                        val mealBreakdownDeferred =
                            async {
                                if (isLocalMode) return@async emptyList()
                                try {
                                    statsRepo.getMealBreakdown(startDate, endDate).data
                                } catch (e: Exception) {
                                    if (e is kotlinx.coroutines.CancellationException) throw e
                                    errorReporter.captureException(e)
                                    null
                                }
                            }
                        val goalsDeferred =
                            async {
                                try {
                                    goalsRepo.refresh()
                                } catch (e: Exception) {
                                    if (e is kotlinx.coroutines.CancellationException) throw e
                                    errorReporter.captureException(e)
                                }
                            }

                        // A failed request keeps the value already on screen instead
                        // of blanking its card.
                        _weeklyStats.value = weeklyDeferred.await() ?: _weeklyStats.value
                        _monthlyStats.value = monthlyDeferred.await() ?: _monthlyStats.value
                        _streaks.value = streaksDeferred.await() ?: _streaks.value
                        _topFoods.value = topFoodsDeferred.await() ?: _topFoods.value
                        _dailyStats.value = dailyStatsDeferred.await() ?: _dailyStats.value
                        _mealBreakdown.value = mealBreakdownDeferred.await() ?: _mealBreakdown.value
                        goalsDeferred.await()
                    }
                } catch (e: Exception) {
                    if (e is kotlinx.coroutines.CancellationException) throw e
                    errorReporter.captureException(e)
                    _snackbarMessage.value = UiMessage(R.string.insights_load_failed)
                }
            }
    }

    fun loadNutritionAnalytics() {
        loadTab(1, _nutritionLoading) { b ->
            _novaResult.value = b.nova
            _omegaResult.value = b.omega
            _diiResult.value = b.dii
            _tefResult.value = b.tef
            _proteinDistributionResult.value = b.proteinDistribution
            _frontLoadingResult.value = b.frontLoading
            _calorieCyclingResult.value = b.calorieCycling
            _weekdayWeekendResult.value = b.weekdayWeekend
            _mealRegularityResult.value = b.mealRegularity
            _foodDiversityResult.value = b.foodDiversity
            publishReferences(b)
        }
    }

    fun loadWeightAnalytics() {
        loadTab(2, _weightLoading) { b ->
            _tdeeResult.value = b.tdee
            _plateauResult.value = b.plateau
            _weightForecastResult.value = b.weightForecast
            _sodiumWeightResult.value = b.sodiumWeight
            _caloricLagResult.value = b.caloricLag
            _macroImpactResult.value = b.macroImpact
            _mealTimingSummary.value = b.mealTiming
            _nutrientAdequacyResult.value = b.nutrientAdequacy
            _nutrientAdequacyDays.value = b.nutrientAdequacyDays
            publishReferences(b)
        }
    }

    private fun publishReferences(bundle: InsightsBundle) {
        _referenceSet.value = bundle.nutrientReferenceSet
        _referenceTable.value = bundle.nutrientReferences
        _referenceSex.value = bundle.biologicalSex
    }

    fun loadSleepAnalytics() {
        loadTab(3, _sleepLoading) { b ->
            _foodSleepResult.value = b.foodSleep
            _nutrientSleepCorrelations.value = b.nutrientSleep
            _preSleepTimingSummary.value = b.preSleepTiming
            _caffeineSleepResult.value = b.caffeineSleep
        }
    }

    /**
     * Computes the insights bundle once per range and hands it to [publish], which
     * fans it out to one tab's flows. The bundle is memoised, so switching tabs
     * within a range costs nothing.
     */
    private fun loadTab(
        tab: Int,
        loading: MutableStateFlow<Boolean>,
        publish: (InsightsBundle) -> Unit,
    ) {
        tabJobs[tab]?.cancel()
        val loadId = ++nextTabLoadId
        tabLoadIds[tab] = loadId
        tabJobs[tab] =
            viewModelScope.launch {
                loading.value = true
                try {
                    val bundle = getInsights()
                    if (bundle != null) {
                        publish(bundle)
                        loadedTabs.add(tab)
                    } else {
                        _snackbarMessage.value = UiMessage(R.string.insights_load_failed)
                    }
                } catch (e: Exception) {
                    if (e is kotlinx.coroutines.CancellationException) throw e
                    errorReporter.captureException(e)
                    _snackbarMessage.value = UiMessage(R.string.insights_load_failed)
                } finally {
                    // A cancelled load must not clear the spinner of the load that replaced it.
                    if (tabLoadIds[tab] == loadId) loading.value = false
                }
            }
    }

    fun clearSnackbar() {
        _snackbarMessage.value = null
    }

    /** Foods that contributed the most of [sort] (a macro key) over the selected range. */
    fun loadMacroSources(sort: String) {
        macroSourcesJob?.cancel()
        macroSourcesJob =
            viewModelScope.launch {
                _macroSources.value = MacroSourcesState.Loading
                val days =
                    when (selectedRange.value) {
                        0 -> 7
                        1 -> 30
                        else -> 90
                    }
                _macroSources.value =
                    try {
                        MacroSourcesState.Loaded(statsRepo.getTopFoods(days, 10, sort).data)
                    } catch (e: Exception) {
                        if (e is kotlinx.coroutines.CancellationException) throw e
                        errorReporter.captureException(e)
                        MacroSourcesState.Failed
                    }
            }
    }

    companion object {
        /** The range control's options, in days. */
        val RANGE_DAYS = listOf(7, 30, 90)
        private const val KEY_SELECTED_RANGE = "selectedRange"
        private const val KEY_SELECTED_TAB = "selectedTab"
        private const val KEY_CALENDAR_MONTH = "calendarMonth"
        private const val KEY_CALENDAR_YEAR = "calendarYear"
    }
}

sealed interface MacroSourcesState {
    data object Loading : MacroSourcesState

    data class Loaded(
        val foods: List<TopFoodEntry>,
    ) : MacroSourcesState

    data object Failed : MacroSourcesState
}
