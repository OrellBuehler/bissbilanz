package com.bissbilanz.android.ui.screens

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import androidx.compose.animation.Crossfade
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Chat
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.CloudOff
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Today
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.navigation.NavController
import com.bissbilanz.analytics.caloriesLeft
import com.bissbilanz.analytics.todayHero
import com.bissbilanz.android.R
import com.bissbilanz.android.chat.ChatDataRefresher
import com.bissbilanz.android.chat.ViewedDiaryDay
import com.bissbilanz.android.navigation.LocalBarRoutes
import com.bissbilanz.android.navigation.LocalLogFood
import com.bissbilanz.android.navigation.NavTabs
import com.bissbilanz.android.navigation.openDestination
import com.bissbilanz.android.tips.AnchoredTip
import com.bissbilanz.android.tips.HelpSlugs
import com.bissbilanz.android.tips.HintCard
import com.bissbilanz.android.tips.TipIds
import com.bissbilanz.android.tips.TipStore
import com.bissbilanz.android.tips.openHelp
import com.bissbilanz.android.tips.rememberActiveTipId
import com.bissbilanz.android.ui.components.ActivityCard
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.CalorieTrendWidget
import com.bissbilanz.android.ui.components.DashboardSkeleton
import com.bissbilanz.android.ui.components.FastingCard
import com.bissbilanz.android.ui.components.FavoritesQuickLogWidget
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.HeaderIconAction
import com.bissbilanz.android.ui.components.LedgerNotice
import com.bissbilanz.android.ui.components.LinkAction
import com.bissbilanz.android.ui.components.MacroColumn
import com.bissbilanz.android.ui.components.MacroColumns
import com.bissbilanz.android.ui.components.MealBreakdownWidget
import com.bissbilanz.android.ui.components.MealLedger
import com.bissbilanz.android.ui.components.NotesCard
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.RatingPromptCard
import com.bissbilanz.android.ui.components.RecapBanner
import com.bissbilanz.android.ui.components.RecipeSuggestionsWidget
import com.bissbilanz.android.ui.components.SecondaryButton
import com.bissbilanz.android.ui.components.SleepWidget
import com.bissbilanz.android.ui.components.StillPlannedRow
import com.bissbilanz.android.ui.components.SupplementsWidget
import com.bissbilanz.android.ui.components.TodayHeadline
import com.bissbilanz.android.ui.components.ToggleRow
import com.bissbilanz.android.ui.components.TopFoodsWidget
import com.bissbilanz.android.ui.components.WaterCard
import com.bissbilanz.android.ui.components.WeightWidget
import com.bissbilanz.android.ui.components.rememberPlanHost
import com.bissbilanz.android.ui.components.training.TrainingWidget
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.rememberHaptic
import com.bissbilanz.android.ui.viewmodels.DashboardViewModel
import com.bissbilanz.android.ui.viewmodels.PlanningViewModel
import com.bissbilanz.android.ui.viewmodels.RatingPromptViewModel
import com.bissbilanz.android.ui.viewmodels.RatingQuestion
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.android.util.DashboardSection
import com.bissbilanz.android.util.dayLabel
import com.bissbilanz.android.util.displayName
import com.bissbilanz.android.util.formatHeaderDay
import com.bissbilanz.android.util.formatShortDate
import com.bissbilanz.android.util.millisUntilNextDay
import com.bissbilanz.android.util.resolveDashboardSections
import com.bissbilanz.android.util.showsRatingPrompt
import com.bissbilanz.android.widget.DayOverviewWidgetReceiver
import com.bissbilanz.chat.ChatDomain
import com.bissbilanz.mealplan.plannedCalories
import com.bissbilanz.mealplan.toPlan
import com.bissbilanz.mode.AppMode
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.util.DefaultGoals
import com.bissbilanz.util.formatAsInt
import com.bissbilanz.util.mealTypes
import com.bissbilanz.util.normalizeMealType
import com.bissbilanz.util.resolvedCalories
import com.bissbilanz.util.resolvedCarbs
import com.bissbilanz.util.resolvedFat
import com.bissbilanz.util.resolvedFiber
import com.bissbilanz.util.resolvedProtein
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.datetime.LocalDate
import kotlinx.datetime.TimeZone
import kotlinx.datetime.todayIn
import org.koin.androidx.compose.koinViewModel
import org.koin.compose.koinInject
import java.time.format.TextStyle
import kotlin.math.roundToInt
import kotlin.time.Clock

/**
 * Today: the big number the todayHeroFigure preference picks (calories left by default), the
 * four macros as columns, then the user's sections in their chosen order (meals as ledgers,
 * water, activity, notes, fasting and the optional widgets). Logging lives on the bar's "+"
 * and on each meal's own "+".
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DashboardScreen(navController: NavController) {
    val viewModel: DashboardViewModel = koinViewModel()
    val barRoutes = LocalBarRoutes.current
    val openLogFood = LocalLogFood.current
    val entries by viewModel.entries.collectAsStateWithLifecycle()
    val goals by viewModel.goals.collectAsStateWithLifecycle()
    val selectedDate by viewModel.selectedDate.collectAsStateWithLifecycle()
    val isLoading by viewModel.isLoading.collectAsStateWithLifecycle()
    val refreshFailed by viewModel.refreshFailed.collectAsStateWithLifecycle()
    val isFastingDay by viewModel.isFastingDay.collectAsStateWithLifecycle()
    val notes by viewModel.notes.collectAsStateWithLifecycle()
    val waterMl by viewModel.waterMl.collectAsStateWithLifecycle()
    val waterGoalMl by viewModel.waterGoalMl.collectAsStateWithLifecycle()
    val activityCalories by viewModel.activityCalories.collectAsStateWithLifecycle()
    val activityCaloriesSource by viewModel.activityCaloriesSource.collectAsStateWithLifecycle()
    val activityNote by viewModel.activityNote.collectAsStateWithLifecycle()
    val adjustedGoals by viewModel.adjustedGoals.collectAsStateWithLifecycle()

    val prefs by viewModel.prefs.collectAsStateWithLifecycle()
    val aiUnlocked by viewModel.aiUnlocked.collectAsStateWithLifecycle()
    val heroFigure by viewModel.heroFigure.collectAsStateWithLifecycle()
    val appModeManager: AppModeManager = koinInject()
    val appMode by appModeManager.mode.collectAsStateWithLifecycle()
    val isLocalMode = appMode == AppMode.LOCAL
    val snackbarMessage by viewModel.snackbarMessage.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    val haptic = rememberHaptic()

    UiMessageSnackbar(snackbarMessage, snackbarHostState, viewModel::clearSnackbar)
    val planning: PlanningViewModel = koinViewModel()
    val plan = rememberPlanHost(navController, snackbarHostState, onLogged = viewModel::loadData)
    val planned by remember(selectedDate) { planning.openMeals(selectedDate.toString()) }.collectAsStateWithLifecycle(emptyList())
    LaunchedEffect(selectedDate) { planning.refresh(selectedDate.toString()) }
    val ratingPrompt: RatingPromptViewModel = koinViewModel()
    val ratingQuestion by ratingPrompt.question.collectAsStateWithLifecycle()
    RatingAnswerSnackbar(ratingPrompt, snackbarHostState, onAddNote = { navController.navigate(it.route) })
    val loggedFormat = stringResource(R.string.dashboard_favorite_logged)

    // Re-checked on every resume and again at each midnight while the dashboard stays
    // on screen, so "today" follows the calendar instead of turning into yesterday.
    val lifecycleOwner = LocalLifecycleOwner.current
    LaunchedEffect(lifecycleOwner) {
        var firstResume = true
        lifecycleOwner.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            // Entries logged elsewhere (web, MCP, another device) only show up after a
            // refresh; the first resume is the initial load the view model already did.
            if (!firstResume) viewModel.loadData()
            firstResume = false
            viewModel.refreshPreferences()
            while (true) {
                viewModel.rollOverToToday()
                delay(millisUntilNextDay())
            }
        }
    }

    // The assistant chat refers to "this day" as the one on screen, and its changes to the
    // day's water, activity or notes are read here once, so they are reloaded when it reports them.
    // Log food opened from the bar logs to this day too.
    val viewedDiaryDay: ViewedDiaryDay = koinInject()
    DisposableEffect(selectedDate) {
        val day = selectedDate.toString()
        viewedDiaryDay.viewing(day)
        onDispose { viewedDiaryDay.left(day) }
    }
    val chatRefresher: ChatDataRefresher = koinInject()
    LaunchedEffect(chatRefresher) {
        chatRefresher.refreshed.collect { plan ->
            val day = plan[ChatDomain.DAY_PROPERTIES]
            if (day != null && (day.everything || viewModel.selectedDate.value.toString() in day.dates)) viewModel.loadData()
        }
    }

    val today = Clock.System.todayIn(TimeZone.currentSystemDefault())
    val asksForRating = prefs.showsRatingPrompt
    LaunchedEffect(today, asksForRating) { if (asksForRating) ratingPrompt.show(today) }

    val tipStore: TipStore = koinInject()
    val tipFoodLoggedCount by tipStore.foodLoggedCount.collectAsStateWithLifecycle()
    // Priority order: the layout editor nudge comes first on every fresh install, the widgets
    // nudge once the user has proven they log often enough to want a shortcut past the app.
    // The scanning tip sits on Log food's scan button.
    val activeTipId =
        rememberActiveTipId(
            listOf(
                TipIds.DASHBOARD_LAYOUT to !aiUnlocked,
                TipIds.WIDGETS to (tipFoodLoggedCount >= 10 && !aiUnlocked),
            ),
        )

    val totalCalories = remember(entries) { entries.sumOf { it.resolvedCalories() } }
    val totalProtein = remember(entries) { entries.sumOf { it.resolvedProtein() } }
    val totalCarbs = remember(entries) { entries.sumOf { it.resolvedCarbs() } }
    val totalFat = remember(entries) { entries.sumOf { it.resolvedFat() } }
    val totalFiber = remember(entries) { entries.sumOf { it.resolvedFiber() } }

    // Headline, remaining calories and macro targets all read the activity-adjusted goals
    // so a workout-credit day shows the raised targets everywhere at once.
    val effectiveGoals = adjustedGoals?.goals ?: goals
    val activityBonus = adjustedGoals?.activityBonus ?: 0

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            AppTopBar(
                title = {
                    Text(
                        dayLabel(selectedDate),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.testTag(DashboardTestTags.DAY_TITLE),
                    )
                },
                eyebrow = dayEyebrow(selectedDate),
                scrollBehavior = scrollBehavior,
                actions = {
                    // An icon rather than a text button: "Zu heute springen" left the title
                    // no room on a German phone.
                    if (selectedDate != today) {
                        HeaderIconAction(Icons.Default.Today, stringResource(R.string.dashboard_go_to_today), { viewModel.goToToday() })
                    }
                    HeaderIconAction(
                        Icons.AutoMirrored.Filled.KeyboardArrowLeft,
                        stringResource(R.string.dashboard_previous_day),
                        {
                            haptic(HapticFeedbackType.LongPress)
                            viewModel.previousDay()
                        },
                    )
                    HeaderIconAction(
                        Icons.AutoMirrored.Filled.KeyboardArrowRight,
                        stringResource(R.string.dashboard_next_day),
                        {
                            haptic(HapticFeedbackType.LongPress)
                            viewModel.nextDay()
                        },
                        enabled = selectedDate < today,
                    )
                    AnchoredTip(
                        tipId = TipIds.DASHBOARD_LAYOUT,
                        title = stringResource(R.string.tip_dashboard_layout_title),
                        text = stringResource(R.string.tip_dashboard_layout_text),
                        helpSlug = HelpSlugs.GETTING_STARTED,
                        eligible = activeTipId == TipIds.DASHBOARD_LAYOUT,
                    ) {
                        HeaderIconAction(
                            Icons.Outlined.Tune,
                            stringResource(R.string.dashboard_layout_title),
                            { navController.navigate("dashboard-layout") },
                        )
                    }
                },
            )
        },
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
    ) { padding ->
        PullToRefreshWrapper(
            onRefresh = { viewModel.refreshAll() },
            modifier = Modifier.fillMaxSize().padding(padding),
        ) {
            Column(
                modifier =
                    Modifier
                        .fillMaxSize()
                        .pointerInput(Unit) {
                            // Swipe right → previous day, swipe left → next day,
                            // for quick navigation between logged days.
                            var dragAmount = 0f
                            detectHorizontalDragGestures(
                                onDragStart = { dragAmount = 0f },
                                onDragEnd = {
                                    val threshold = 64.dp.toPx()
                                    when {
                                        dragAmount > threshold -> {
                                            haptic(HapticFeedbackType.LongPress)
                                            viewModel.previousDay()
                                        }

                                        dragAmount < -threshold -> {
                                            haptic(HapticFeedbackType.LongPress)
                                            viewModel.nextDay()
                                        }
                                    }
                                },
                                onHorizontalDrag = { _, delta -> dragAmount += delta },
                            )
                        }.verticalScroll(rememberScrollState())
                        .padding(horizontal = Dimens.ScreenPadding)
                        .padding(bottom = Dimens.ScreenPadding),
            ) {
                if (selectedDate == today) {
                    RecapBanner(koinInject(), tipStore, onOpen = { navController.navigate("recap/$it") { launchSingleTop = true } })
                }
                if (aiUnlocked) {
                    AiUnlockedNotice(
                        onOpen = { navController.openDestination("chat", barRoutes) },
                        onDismiss = viewModel::dismissAiUnlocked,
                    )
                    Spacer(modifier = Modifier.height(Dimens.CardGap))
                }
                TodayHeadline(
                    hero =
                        todayHero(
                            mode = heroFigure?.value,
                            eaten = totalCalories,
                            goal = effectiveGoals?.calorieGoal ?: DefaultGoals.CALORIES,
                            activityBonus = activityBonus,
                        ),
                    onSetGoal = { navController.openDestination(NavTabs.SETTINGS, barRoutes) },
                    modifier = if (heroFigure == null) Modifier.alpha(0f).clearAndSetSemantics {} else Modifier,
                )
                if (planned.isNotEmpty() && selectedDate >= today) {
                    Spacer(modifier = Modifier.height(10.dp))
                    HairlineRule()
                    val goal = effectiveGoals?.calorieGoal ?: DefaultGoals.CALORIES
                    StillPlannedRow(
                        planned = plannedCalories(planned.map { it.toPlan() }).toInt(),
                        caloriesLeft = caloriesLeft(totalCalories, goal).takeIf { goal.roundToInt() > 0 },
                        onClick = { navController.openDestination("meal-plan", barRoutes) },
                    )
                }
                val activity = activityCalories
                if (activity != null && activity > 0) {
                    Spacer(modifier = Modifier.height(6.dp))
                    val activityLine =
                        buildList {
                            add(stringResource(R.string.day_activity_summary, activity))
                            if (activityBonus > 0) add(stringResource(R.string.day_activity_goal_bonus, activityBonus))
                        }.joinToString(" · ")
                    Text(activityLine, style = Ledger.type.label, color = Ledger.colors.secondary)
                }
                Spacer(modifier = Modifier.height(22.dp))
                MacroColumns(
                    columns =
                        listOf(
                            macroColumn(
                                R.string.macro_protein,
                                totalProtein,
                                effectiveGoals?.proteinGoal ?: DefaultGoals.PROTEIN,
                                Ledger.colors.protein,
                            ),
                            macroColumn(
                                R.string.macro_carbs,
                                totalCarbs,
                                effectiveGoals?.carbGoal ?: DefaultGoals.CARBS,
                                Ledger.colors.carbs,
                            ),
                            macroColumn(R.string.macro_fat, totalFat, effectiveGoals?.fatGoal ?: DefaultGoals.FAT, Ledger.colors.fat),
                            macroColumn(
                                R.string.macro_fiber,
                                totalFiber,
                                effectiveGoals?.fiberGoal ?: DefaultGoals.FIBER,
                                Ledger.colors.fiber,
                            ),
                        ),
                )

                ratingQuestion?.takeIf { asksForRating && selectedDate == today }?.let { question ->
                    Spacer(modifier = Modifier.height(Dimens.CardGap))
                    RatingPromptCard(
                        question = question,
                        onRate = { ratingPrompt.rate(question, it) },
                        onDismiss = { ratingPrompt.dismiss(question) },
                        onOpen = { navController.navigate(question.route) },
                    )
                }

                if (activeTipId == TipIds.WIDGETS) {
                    Spacer(modifier = Modifier.height(Dimens.CardGap))
                    val widgetTipContext = LocalContext.current
                    val widgetManager = remember { AppWidgetManager.getInstance(widgetTipContext) }
                    HintCard(
                        title = stringResource(R.string.tip_widgets_title),
                        text = stringResource(R.string.tip_widgets_text),
                        onLearnMore = {
                            openHelp(widgetTipContext, HelpSlugs.MOBILE_EXTRAS)
                            tipStore.dismiss(TipIds.WIDGETS)
                        },
                        onDismiss = { tipStore.dismiss(TipIds.WIDGETS) },
                        action = {
                            if (widgetManager.isRequestPinAppWidgetSupported) {
                                LinkAction(stringResource(R.string.tip_widgets_add_widget), {
                                    widgetManager.requestPinAppWidget(
                                        ComponentName(widgetTipContext, DayOverviewWidgetReceiver::class.java),
                                        null,
                                        null,
                                    )
                                    tipStore.dismiss(TipIds.WIDGETS)
                                })
                            }
                        },
                    )
                }

                // Order and visibility come from prefs.widgetOrder; see DashboardSection
                // for the key-to-card mapping and the "prefs not loaded yet" fallback.
                val sections =
                    remember(prefs) { resolveDashboardSections(prefs?.widgetOrder, prefs) }

                Crossfade(targetState = isLoading && entries.isEmpty(), label = "dashboard") { loading ->
                    if (loading) {
                        Column {
                            Spacer(modifier = Modifier.height(Dimens.CardGap))
                            DashboardSkeleton()
                        }
                    } else {
                        Column {
                            val mealGroups = remember(entries) { entries.groupBy { normalizeMealType(it.mealType) } }

                            sections.forEach { section ->
                                key(section) {
                                    when (section) {
                                        DashboardSection.FASTING -> {
                                            if (selectedDate == today) {
                                                Spacer(modifier = Modifier.height(Dimens.CardGap))
                                                FastingCard(
                                                    onClick = { navController.openDestination("fasting", barRoutes) },
                                                    divider = totalCalories == 0.0 && !refreshFailed,
                                                )
                                            }

                                            if (totalCalories == 0.0 && !refreshFailed) {
                                                Spacer(modifier = Modifier.height(if (selectedDate == today) 4.dp else Dimens.CardGap))
                                                ToggleRow(
                                                    label = stringResource(R.string.fasting_day),
                                                    supportingText = stringResource(R.string.fasting_day_description),
                                                    checked = isFastingDay,
                                                    onCheckedChange = { viewModel.toggleFastingDay() },
                                                )
                                            }
                                        }

                                        // Keyed by day so a draft never carries over to the
                                        // next day, and a draft saved while switching days is
                                        // written to the day it was typed on.
                                        DashboardSection.WATER -> {
                                            Spacer(modifier = Modifier.height(Dimens.CardGap))
                                            key(selectedDate) {
                                                val day = selectedDate.toString()
                                                WaterCard(
                                                    waterMl = waterMl,
                                                    waterGoalMl = waterGoalMl,
                                                    onAddWater = { viewModel.addWater(it) },
                                                    onSetWater = { viewModel.setWater(it, day) },
                                                    onClearWater = { viewModel.setWater(null, day) },
                                                )
                                            }
                                        }

                                        DashboardSection.ACTIVITY -> {
                                            Spacer(modifier = Modifier.height(Dimens.CardGap))
                                            key(selectedDate) {
                                                val day = selectedDate.toString()
                                                ActivityCard(
                                                    activityCalories = activityCalories,
                                                    activityCaloriesSource = activityCaloriesSource,
                                                    activityNote = activityNote,
                                                    onSetActivity = { cal, note -> viewModel.setActivity(cal, note, day) },
                                                    onClearActivity = { viewModel.setActivity(null, null, day) },
                                                )
                                            }
                                        }

                                        DashboardSection.TRAINING -> {
                                            Spacer(modifier = Modifier.height(Dimens.CardGap))
                                            TrainingWidget(
                                                date = selectedDate.toString(),
                                                isToday = selectedDate == today,
                                                onViewAll = { navController.openDestination(NavTabs.TRAINING, barRoutes) },
                                                onOpenWorkout = {
                                                    navController.navigate("training/workout") { launchSingleTop = true }
                                                },
                                                onOpenSession = {
                                                    navController.navigate("training/session/$it") { launchSingleTop = true }
                                                },
                                            )
                                        }

                                        DashboardSection.NOTES -> {
                                            Spacer(modifier = Modifier.height(Dimens.CardGap))
                                            key(selectedDate) {
                                                val day = selectedDate.toString()
                                                NotesCard(
                                                    notes = notes,
                                                    onNotesChanged = { viewModel.setNotes(it, day) },
                                                )
                                            }
                                        }

                                        DashboardSection.DAYLOG -> {
                                            val plannedGroups = planned.groupBy { normalizeMealType(it.mealType) }
                                            val meals =
                                                (mealTypes + mealGroups.keys + plannedGroups.keys).distinct()
                                            meals.forEach { meal ->
                                                Spacer(modifier = Modifier.height(18.dp))
                                                MealLedger(
                                                    mealType = meal,
                                                    entries = mealGroups[meal].orEmpty(),
                                                    onEntryClick = { entry ->
                                                        navController.navigate("daylog/$selectedDate?entry=${entry.id}")
                                                    },
                                                    onAddClick = { openLogFood(meal, selectedDate.toString()) },
                                                    modifier = Modifier.testTag(DashboardTestTags.meal(meal)),
                                                    planned = plannedGroups[meal].orEmpty(),
                                                    onPlannedClick = { plan.open(it.id) },
                                                    onPlannedLog = plan.log,
                                                )
                                            }

                                            if (entries.isEmpty()) {
                                                Spacer(modifier = Modifier.height(Dimens.CardGap))
                                                if (refreshFailed) {
                                                    RefreshErrorState(onRetry = { viewModel.loadData() })
                                                } else {
                                                    SecondaryButton(
                                                        onClick = { viewModel.copyEntriesFromYesterday() },
                                                        modifier = Modifier.fillMaxWidth(),
                                                    ) {
                                                        Icon(
                                                            Icons.Default.ContentCopy,
                                                            contentDescription = null,
                                                            modifier = Modifier.size(18.dp),
                                                        )
                                                        Spacer(modifier = Modifier.width(8.dp))
                                                        Text(stringResource(R.string.dashboard_copy_from_yesterday), maxLines = 1)
                                                    }
                                                }
                                            }
                                        }

                                        DashboardSection.CHART -> {
                                            Spacer(modifier = Modifier.height(Dimens.CardGap))
                                            CalorieTrendWidget(date = selectedDate.toString(), entries = entries)
                                        }

                                        DashboardSection.FAVORITES -> {
                                            // Logging into a past day from a quick-log row would be a
                                            // surprise, so favourites only appear on today — same rule
                                            // as the web dashboard.
                                            if (selectedDate == today) {
                                                Spacer(modifier = Modifier.height(Dimens.CardGap))
                                                FavoritesQuickLogWidget(
                                                    date = selectedDate.toString(),
                                                    onViewAll = { navController.openDestination("favorites", barRoutes) },
                                                    onLogged = { name ->
                                                        scope.launch {
                                                            snackbarHostState.showSnackbar(loggedFormat.format(name))
                                                        }
                                                        viewModel.loadData()
                                                    },
                                                )
                                            }
                                        }

                                        DashboardSection.RECIPE_SUGGESTIONS -> {
                                            // Suggestions rank recipes against what's left of *today's*
                                            // goal, so — same as favourites — they only make sense on today.
                                            if (selectedDate == today) {
                                                Spacer(modifier = Modifier.height(Dimens.CardGap))
                                                RecipeSuggestionsWidget(
                                                    date = selectedDate.toString(),
                                                    entries = entries,
                                                    activityCalories = activityCalories,
                                                    onViewAll = { navController.openDestination("recipe-suggestions", barRoutes) },
                                                    onLogged = { name ->
                                                        scope.launch {
                                                            snackbarHostState.showSnackbar(loggedFormat.format(name))
                                                        }
                                                        viewModel.loadData()
                                                    },
                                                )
                                            }
                                        }

                                        DashboardSection.SUPPLEMENTS -> {
                                            Spacer(modifier = Modifier.height(Dimens.CardGap))
                                            SupplementsWidget(
                                                date = selectedDate.toString(),
                                                onViewAll = { navController.openDestination("supplements", barRoutes) },
                                            )
                                        }

                                        DashboardSection.WEIGHT -> {
                                            Spacer(modifier = Modifier.height(Dimens.CardGap))
                                            WeightWidget(
                                                date = selectedDate.toString(),
                                                onViewAll = { navController.openDestination("weight", barRoutes) },
                                                onError = { msg -> scope.launch { snackbarHostState.showSnackbar(msg) } },
                                            )
                                        }

                                        DashboardSection.SLEEP -> {
                                            Spacer(modifier = Modifier.height(Dimens.CardGap))
                                            SleepWidget(
                                                date = selectedDate.toString(),
                                                onViewAll = { navController.openDestination("sleep", barRoutes) },
                                            )
                                        }

                                        DashboardSection.MEAL_BREAKDOWN -> {
                                            Spacer(modifier = Modifier.height(Dimens.CardGap))
                                            MealBreakdownWidget(entries = entries)
                                        }

                                        DashboardSection.TOP_FOODS -> {
                                            Spacer(modifier = Modifier.height(Dimens.CardGap))
                                            TopFoodsWidget(entries = entries, isLocalMode = isLocalMode)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

object DashboardTestTags {
    const val DAY_TITLE = "dashboardDayTitle"

    fun meal(mealType: String) = "dashboardMeal-$mealType"
}

/** "MONDAY, 30 NOV" above "Today"; just the weekday when the title is already the date. */
@Composable
private fun dayEyebrow(date: LocalDate): String =
    if (dayLabel(date) == formatShortDate(date)) date.dayOfWeek.displayName(TextStyle.FULL) else formatHeaderDay(date)

@Composable
private fun AiUnlockedNotice(
    onOpen: () -> Unit,
    onDismiss: () -> Unit,
) {
    LedgerNotice(
        text = stringResource(R.string.chat_unlocked_text),
        title = stringResource(R.string.chat_unlocked_title),
        icon = Icons.AutoMirrored.Filled.Chat,
        onDismiss = onDismiss,
        dismissDescription = stringResource(R.string.tip_dismiss),
    ) {
        LinkAction(stringResource(R.string.chat_unlocked_open), onOpen)
    }
}

@Composable
private fun macroColumn(
    labelRes: Int,
    current: Double,
    goal: Double,
    color: Color,
) = MacroColumn(
    label = stringResource(labelRes),
    value = current.formatAsInt(),
    suffix = "/${goal.formatAsInt()}",
    color = color,
    progress = if (goal > 0) (current / goal).toFloat() else 0f,
)

/**
 * Shown when the entries refresh failed and the day has nothing cached, so a
 * swallowed network error isn't mistaken for a day with no food logged.
 */
@Composable
private fun RefreshErrorState(onRetry: () -> Unit) {
    Column(
        modifier = Modifier.fillMaxWidth().padding(vertical = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Icon(Icons.Default.CloudOff, contentDescription = null, tint = Ledger.colors.secondary)
        Text(
            stringResource(R.string.dashboard_refresh_failed_title),
            style = Ledger.type.bodyStrong,
            color = Ledger.colors.ink,
        )
        Text(
            stringResource(R.string.dashboard_refresh_failed_body),
            style = Ledger.type.label,
            color = Ledger.colors.secondary,
        )
        SecondaryButton(onClick = onRetry) {
            Text(stringResource(R.string.dashboard_retry))
        }
    }
}

/** "Every Curry: 4 of 5 stars", with the way to add a note while the meal is still in mind. */
@Composable
private fun RatingAnswerSnackbar(
    viewModel: RatingPromptViewModel,
    snackbarHostState: SnackbarHostState,
    onAddNote: (RatingQuestion) -> Unit,
) {
    val answer by viewModel.answer.collectAsStateWithLifecycle()
    val addNote = stringResource(R.string.rating_add_note)
    val message =
        answer?.let {
            val stars = it.stars
            if (stars ==
                null
            ) {
                stringResource(R.string.rating_save_failed)
            } else {
                stringResource(R.string.rating_saved, it.question.name, stars)
            }
        }
    LaunchedEffect(answer) {
        val shown = answer ?: return@LaunchedEffect
        val result =
            snackbarHostState.showSnackbar(
                message.orEmpty(),
                actionLabel = addNote.takeIf { shown.stars != null },
                duration = SnackbarDuration.Long,
            )
        viewModel.clearAnswer()
        if (result == SnackbarResult.ActionPerformed) onAddNote(shown.question)
    }
}
