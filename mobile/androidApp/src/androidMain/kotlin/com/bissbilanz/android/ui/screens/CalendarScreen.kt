package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.sync.RefreshManager
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.HeaderIconAction
import com.bissbilanz.android.ui.components.InlineSpinner
import com.bissbilanz.android.ui.components.LedgerProgressBar
import com.bissbilanz.android.ui.components.MacroColumn
import com.bissbilanz.android.ui.components.MacroColumns
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.ReviewSheetRequest
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.StrongRule
import com.bissbilanz.android.ui.components.calendarDayGoal
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.displayName
import com.bissbilanz.android.util.formatMonthYear
import com.bissbilanz.android.util.formatShortDate
import com.bissbilanz.model.CalendarDay
import com.bissbilanz.model.Goals
import com.bissbilanz.repository.GoalsRepository
import com.bissbilanz.repository.PreferencesRepository
import com.bissbilanz.repository.StatsRepository
import kotlinx.datetime.*
import org.koin.compose.koinInject
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.time.Clock

/** How a logged day compared with the calorie goal, drawn as the thin bar under its number. */
private enum class DayStatus { ON_TARGET, OVER, LOGGED }

/**
 * The month's days as a table: mono day numbers on a hairline grid, each logged day with
 * its calories and a thin bar saying how it went (goal met, over, logged), today ringed in
 * ink. A day opens its log. Under the grid, the legend and the month's figures.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CalendarScreen(
    navController: NavController,
    showBack: Boolean = false,
) {
    val statsRepo: StatsRepository = koinInject()
    val goalsRepo: GoalsRepository = koinInject()
    val prefsRepo: PreferencesRepository = koinInject()
    val prefsFlow = remember(prefsRepo) { prefsRepo.preferences() }
    val prefs by prefsFlow.collectAsStateWithLifecycle(initialValue = null)
    val refreshManager: RefreshManager = koinInject()
    val errorReporter: ErrorReporter = koinInject()
    var isLoading by remember { mutableStateOf(true) }
    var hasLoaded by remember { mutableStateOf(false) }
    var calendarDays by remember { mutableStateOf<List<CalendarDay>>(emptyList()) }
    var goals by remember { mutableStateOf<Goals?>(null) }

    val today = Clock.System.todayIn(TimeZone.currentSystemDefault())
    // Months since year 0, so the shown month survives rotation and steps across years.
    var monthIndex by rememberSaveable { mutableIntStateOf(today.year * 12 + today.month.number - 1) }
    val currentYear = monthIndex / 12
    val currentMonth = Month(monthIndex % 12 + 1)
    // Debug-only: the design review capture shows the previous, fully logged month.
    ReviewSheetRequest("calendar-previous") { monthIndex-- }

    // Results are applied only while their month is still the one shown, so a slow
    // response for a month the user already left can't overwrite the newer one.
    suspend fun fetchMonth(index: Int) {
        val monthStr = "%04d-%02d".format(index / 12, index % 12 + 1)
        val days =
            try {
                statsRepo.getCalendarStats(monthStr).also { goals = goalsRepo.goalsOnce() }
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                emptyList()
            }
        if (index == monthIndex) calendarDays = days
    }

    LaunchedEffect(monthIndex) {
        isLoading = true
        fetchMonth(monthIndex)
        isLoading = false
        hasLoaded = true
    }

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            AppTopBar(
                scrollBehavior = scrollBehavior,
                title = formatMonthYear(currentYear, currentMonth),
                eyebrow = stringResource(R.string.calendar_title),
                onBack = if (showBack) ({ navController.popBackStack() }) else null,
                actions = {
                    HeaderIconAction(
                        Icons.AutoMirrored.Filled.KeyboardArrowLeft,
                        stringResource(R.string.calendar_previous_month),
                        { monthIndex-- },
                    )
                    HeaderIconAction(
                        Icons.AutoMirrored.Filled.KeyboardArrowRight,
                        stringResource(R.string.calendar_next_month),
                        { monthIndex++ },
                    )
                },
            )
        },
    ) { padding ->
        PullToRefreshWrapper(
            onRefresh = {
                refreshManager.refreshAll()
                fetchMonth(monthIndex)
            },
            modifier = Modifier.fillMaxSize().padding(padding),
        ) {
            Column(
                modifier =
                    Modifier
                        .fillMaxSize()
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = Dimens.ScreenPadding)
                        .padding(top = 4.dp, bottom = Dimens.ScreenPadding * 2),
            ) {
                if (isLoading && !hasLoaded) {
                    Box(modifier = Modifier.fillMaxWidth().height(320.dp), contentAlignment = Alignment.Center) {
                        InlineSpinner(color = Ledger.colors.ink, size = 22.dp)
                    }
                } else {
                    Box(modifier = Modifier.fillMaxWidth().height(2.dp)) {
                        if (isLoading) LedgerProgressBar(progress = null)
                    }
                    Spacer(modifier = Modifier.height(8.dp))

                    // Day of week headers over a rule, like a section header.
                    Row(modifier = Modifier.fillMaxWidth().padding(bottom = Dimens.SectionRuleGap)) {
                        DayOfWeek.entries.map { it.displayName() }.forEach { day ->
                            Text(
                                day.uppercase(),
                                modifier = Modifier.weight(1f),
                                textAlign = TextAlign.Center,
                                style = Ledger.type.eyebrow,
                                color = Ledger.colors.secondary,
                                maxLines = 1,
                            )
                        }
                    }
                    StrongRule()

                    val weeks = remember(monthIndex) { monthWeeks(currentYear, currentMonth) }
                    val monthPrefix = remember(monthIndex) { "%04d-%02d".format(currentYear, currentMonth.number) }
                    // Days of the month being fetched are still the previous month's until it lands.
                    val monthDays = remember(calendarDays, monthPrefix) { calendarDays.filter { it.date.startsWith(monthPrefix) } }
                    val dayMap = remember(monthDays) { monthDays.associateBy { it.date } }
                    val todayStr = remember(today) { today.toString() }
                    val goalCalories = goals?.calorieGoal

                    weeks.forEachIndexed { weekIndex, week ->
                        Row(modifier = Modifier.fillMaxWidth().height(60.dp)) {
                            week.forEachIndexed { index, day ->
                                val calDay = day?.let { dayMap[it.dateStr] }
                                DayCell(
                                    day = day,
                                    calDay = calDay,
                                    status =
                                        calDay?.takeIf { it.hasEntries }?.let {
                                            dayStatus(it.calories, calendarDayGoal(it, goalCalories, prefs))
                                        },
                                    isToday = day?.dateStr == todayStr,
                                    divider = index < week.lastIndex,
                                    onClick = { day?.let { navController.navigate("daylog/${it.dateStr}") } },
                                    modifier = Modifier.weight(1f),
                                )
                            }
                        }
                        if (weekIndex != weeks.lastIndex) HairlineRule()
                    }

                    Spacer(modifier = Modifier.height(14.dp))
                    CalendarLegend()

                    // Summary stats
                    val daysWithEntries = monthDays.count { it.hasEntries }
                    val daysGoalMet =
                        monthDays.count { it.hasEntries && isOnTarget(it.calories, calendarDayGoal(it, goalCalories, prefs)) }
                    val avgCalories =
                        if (daysWithEntries > 0) {
                            monthDays.filter { it.hasEntries }.map { it.calories }.average()
                        } else {
                            0.0
                        }
                    Spacer(modifier = Modifier.height(Dimens.CardGap + 8.dp))
                    SectionHeader(formatMonthYear(currentYear, currentMonth))
                    Spacer(modifier = Modifier.height(12.dp))
                    MacroColumns(
                        columns =
                            listOf(
                                MacroColumn(stringResource(R.string.calendar_days_logged), "$daysWithEntries", "", Ledger.colors.ink),
                                MacroColumn(stringResource(R.string.calendar_goals_met), "$daysGoalMet", "", Ledger.colors.ink),
                                MacroColumn(
                                    stringResource(R.string.calendar_avg_cal),
                                    "${avgCalories.roundToInt()}",
                                    " " + stringResource(R.string.unit_kcal),
                                    Ledger.colors.ink,
                                ),
                            ),
                    )
                }
            }
        }
    }
}

@Composable
private fun DayCell(
    day: CalendarCell?,
    calDay: CalendarDay?,
    status: DayStatus?,
    isToday: Boolean,
    divider: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val hairline = Ledger.colors.hairline
    val cellModifier =
        modifier
            .fillMaxHeight()
            .drawBehind {
                if (divider) {
                    val x = size.width - 0.5.dp.toPx()
                    drawLine(hairline, Offset(x, 0f), Offset(x, size.height), strokeWidth = 1.dp.toPx())
                }
            }
    if (day == null) {
        Box(cellModifier)
        return
    }
    val description =
        listOfNotNull(
            formatShortDate(LocalDate.parse(day.dateStr)),
            calDay?.takeIf { it.hasEntries }?.let { "${it.calories.roundToInt()} ${stringResource(R.string.unit_kcal)}" },
            status?.let { stringResource(it.labelRes()) },
        ).joinToString(", ")
    Column(
        modifier =
            cellModifier
                .clickable(role = Role.Button, onClick = onClick)
                .semantics(mergeDescendants = true) { contentDescription = description }
                .padding(top = 6.dp, bottom = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(
            modifier =
                Modifier
                    .size(24.dp)
                    .then(if (isToday) Modifier.border(Dimens.StrongRule, Ledger.colors.ink, CircleShape) else Modifier),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                day.day.toString(),
                style = Ledger.type.rowValue,
                fontWeight = if (isToday) FontWeight.SemiBold else FontWeight.Normal,
                color = if (calDay?.hasEntries == true || isToday) Ledger.colors.ink else Ledger.colors.tertiary,
                maxLines = 1,
            )
        }
        Spacer(Modifier.weight(1f))
        if (calDay?.hasEntries == true) {
            Text(
                "${calDay.calories.roundToInt()}",
                style = Ledger.type.meta,
                color = Ledger.colors.secondary,
                maxLines = 1,
            )
            Spacer(Modifier.height(3.dp))
        }
        Box(
            modifier =
                Modifier
                    .fillMaxWidth(0.6f)
                    .height(3.dp)
                    .background(status?.color() ?: Color.Transparent, RoundedCornerShape(Dimens.BarRadius)),
        )
    }
}

/** The three bar colours of the grid with what they mean. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CalendarLegend() {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        DayStatus.entries.forEach { status ->
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Box(Modifier.width(14.dp).height(3.dp).background(status.color(), RoundedCornerShape(Dimens.BarRadius)))
                Text(stringResource(status.labelRes()), style = Ledger.type.label, color = Ledger.colors.secondary, maxLines = 1)
            }
        }
    }
}

@Composable
private fun DayStatus.color(): Color =
    when (this) {
        DayStatus.ON_TARGET -> Ledger.colors.positive
        DayStatus.OVER -> Ledger.colors.destructive
        DayStatus.LOGGED -> Ledger.colors.accent
    }

private fun DayStatus.labelRes(): Int =
    when (this) {
        DayStatus.ON_TARGET -> R.string.calendar_goal_met
        DayStatus.OVER -> R.string.calendar_heatmap_over
        DayStatus.LOGGED -> R.string.calendar_has_entries
    }

private fun dayStatus(
    calories: Double,
    goal: Double?,
): DayStatus =
    when {
        isOnTarget(calories, goal) -> DayStatus.ON_TARGET
        isOverTarget(calories, goal) -> DayStatus.OVER
        else -> DayStatus.LOGGED
    }

private data class CalendarCell(
    val day: Int,
    val dateStr: String,
)

private fun monthWeeks(
    year: Int,
    month: Month,
): List<List<CalendarCell?>> {
    val daysInMonth =
        when (month) {
            Month.FEBRUARY -> if (year % 4 == 0 && (year % 100 != 0 || year % 400 == 0)) 29 else 28
            Month.APRIL, Month.JUNE, Month.SEPTEMBER, Month.NOVEMBER -> 30
            else -> 31
        }
    // ISO: Monday=1
    val leadingBlanks = LocalDate(year, month, 1).dayOfWeek.isoDayNumber - 1
    val cells =
        List<CalendarCell?>(leadingBlanks) { null } +
            (1..daysInMonth).map { CalendarCell(it, "%04d-%02d-%02d".format(year, month.number, it)) }
    return cells.chunked(7).map { week -> week + List(7 - week.size) { null } }
}

/** Within 10 % of the goal either way — the band the Insights heatmap shows as on target. */
private fun isOnTarget(
    calories: Double,
    goal: Double?,
): Boolean = goal != null && goal > 0 && abs(1.0 - calories / goal) <= ON_TARGET_TOLERANCE

private fun isOverTarget(
    calories: Double,
    goal: Double?,
): Boolean = goal != null && goal > 0 && calories / goal > 1.0 + ON_TARGET_TOLERANCE

private const val ON_TARGET_TOLERANCE = 0.10
