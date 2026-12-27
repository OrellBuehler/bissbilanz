package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.MoreHoriz
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.android.R
import com.bissbilanz.android.navigation.LocalBarRoutes
import com.bissbilanz.android.navigation.openShoppingList
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.CreateListSheet
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.HeaderIconAction
import com.bissbilanz.android.ui.components.HeroFigure
import com.bissbilanz.android.ui.components.HeroNumberBlock
import com.bissbilanz.android.ui.components.LedgerDropdownMenu
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.PlanTarget
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.RatingMark
import com.bissbilanz.android.ui.components.SecondaryButton
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.SectionIconAction
import com.bissbilanz.android.ui.components.ledgerMenuItemColors
import com.bissbilanz.android.ui.components.mealTypeDisplayName
import com.bissbilanz.android.ui.components.planDayLabel
import com.bissbilanz.android.ui.components.planNumber
import com.bissbilanz.android.ui.components.planRangeLabel
import com.bissbilanz.android.ui.components.planWeekday
import com.bissbilanz.android.ui.components.rememberPlanHost
import com.bissbilanz.android.ui.components.shortMealName
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.MealPlanViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.android.ui.viewmodels.WeekBalance
import com.bissbilanz.android.ui.viewmodels.WeekDayState
import com.bissbilanz.android.ui.viewmodels.WeekRow
import com.bissbilanz.android.ui.viewmodels.WeekState
import com.bissbilanz.util.formatAsInt
import com.bissbilanz.util.mealForCurrentTime
import com.bissbilanz.util.ratingOrNull
import org.koin.androidx.compose.koinViewModel
import kotlin.math.roundToInt

/** The week's menu plan: the planned calories per day, then each day's meals. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MealPlanScreen(
    navController: NavController,
    showBack: Boolean,
) {
    val viewModel: MealPlanViewModel = koinViewModel()
    val state by viewModel.state.collectAsStateWithLifecycle()
    val message by viewModel.message.collectAsStateWithLifecycle()
    val balance by viewModel.balance.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    val barRoutes = LocalBarRoutes.current
    var showMenu by remember { mutableStateOf(false) }
    var showCreate by rememberSaveable { mutableStateOf(false) }
    val plan = rememberPlanHost(navController, snackbarHostState)

    UiMessageSnackbar(message, snackbarHostState, viewModel::clearMessage)
    LaunchedEffect(viewModel) { viewModel.refresh() }

    val week = state?.week
    Scaffold(
        topBar = {
            AppTopBar(
                title = {
                    Text(
                        stringResource(R.string.meal_plan_title),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier =
                            if (state?.isCurrentWeek == false) {
                                Modifier.clickable(
                                    onClickLabel = stringResource(R.string.meal_plan_current_week),
                                    role = Role.Button,
                                    onClick = viewModel::currentWeek,
                                )
                            } else {
                                Modifier
                            },
                    )
                },
                eyebrow =
                    week?.let { stringResource(R.string.meal_plan_week, it.isoWeek, planRangeLabel(it.start, it.end, compact = true)) },
                onBack = if (showBack) ({ navController.popBackStack() }) else null,
                actions = {
                    HeaderIconAction(
                        Icons.AutoMirrored.Filled.KeyboardArrowLeft,
                        stringResource(R.string.meal_plan_previous_week),
                        viewModel::previousWeek,
                    )
                    HeaderIconAction(
                        Icons.AutoMirrored.Filled.KeyboardArrowRight,
                        stringResource(R.string.meal_plan_next_week),
                        viewModel::nextWeek,
                    )
                    HeaderIconAction(Icons.Default.MoreHoriz, stringResource(R.string.meal_plan_more), { showMenu = true })
                    LedgerDropdownMenu(expanded = showMenu, onDismissRequest = { showMenu = false }) {
                        listOf(
                            R.string.meal_plan_copy_next to viewModel::copyToNextWeek,
                            R.string.meal_plan_copy_last to viewModel::copyFromLastWeek,
                            R.string.meal_plan_open_list to { navController.openShoppingList(barRoutes) },
                        ).forEach { (label, action) ->
                            DropdownMenuItem(
                                text = { Text(stringResource(label)) },
                                onClick = {
                                    showMenu = false
                                    action()
                                },
                                colors = ledgerMenuItemColors(),
                            )
                        }
                    }
                },
            )
        },
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
    ) { padding ->
        val shown = state ?: return@Scaffold
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(padding).testTag("mealPlanList"),
            contentPadding =
                PaddingValues(start = Dimens.ScreenPadding, end = Dimens.ScreenPadding, bottom = Dimens.ScreenPadding * 2),
        ) {
            item(key = "summary") {
                WeekSummary(
                    shown,
                    onShoppingList = {
                        if (shown.hasOpenMeals) showCreate = true else navController.openShoppingList(barRoutes)
                    },
                    onCopyLast = viewModel::copyFromLastWeek,
                    balance = balance?.takeIf { it.week.start == shown.week.start },
                    onBalance = { navController.navigate("meal-plan/balance/${shown.week.start}") },
                    onFill = { navController.navigate("meal-plan/fill/${shown.week.start}") },
                )
            }
            items(shown.days, key = { it.day.date }) { day ->
                DaySection(
                    day,
                    onAdd = { meal -> plan.plan(PlanTarget(day.day.date, meal)) },
                    onOpen = plan.open,
                )
            }
        }
    }

    if (showCreate) {
        CreateListSheet(
            shownWeek = week?.start,
            onDismiss = { showCreate = false },
            onCreated = {
                showCreate = false
                navController.openShoppingList(barRoutes, created = true)
            },
        )
    }
}

@Composable
private fun WeekSummary(
    state: WeekState,
    onShoppingList: () -> Unit,
    onCopyLast: () -> Unit,
    balance: WeekBalance?,
    onBalance: () -> Unit,
    onFill: () -> Unit,
) {
    Column(modifier = Modifier.fillMaxWidth().padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        state.week.average?.let { average ->
            val calories = average.calories.roundToInt()
            val goal = state.goal?.roundToInt()
            val unit = stringResource(R.string.meal_plan_per_day)
            if (goal == null) {
                HeroFigure(value = calories.toString(), unit = unit, style = Ledger.type.display)
            } else {
                val left = goal - calories
                HeroNumberBlock(
                    value = calories.toString(),
                    unit = unit,
                    progress = calories.toFloat() / goal,
                    leftCaption =
                        stringResource(
                            if (left < 0) R.string.meal_plan_over else R.string.meal_plan_left,
                            kotlin.math.abs(left).toString(),
                        ),
                    rightCaption = stringResource(R.string.meal_plan_goal, goal.toString()),
                    progressLabel = stringResource(R.string.meal_plan_bar),
                )
            }
        }
        val groups = balance?.balance?.groups.orEmpty()
        if (balance != null && groups.isNotEmpty()) {
            LedgerRow(
                label = stringResource(R.string.balance_title),
                value = stringResource(R.string.balance_met, balance.balance.met, groups.size),
                onClick = onBalance,
                trailing = {
                    Icon(
                        Icons.AutoMirrored.Filled.KeyboardArrowRight,
                        contentDescription = null,
                        tint = Ledger.colors.secondary,
                        modifier = Modifier.size(18.dp),
                    )
                },
            )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            if (balance?.hasGaps == true) {
                SecondaryButton(stringResource(R.string.fill_title), onFill, Modifier.weight(1f), large = true)
            }
            PrimaryButton(stringResource(R.string.shopping_title), onShoppingList, Modifier.weight(1f), large = true)
        }
        if (state.isEmpty) {
            Text(stringResource(R.string.meal_plan_empty), style = Ledger.type.label, color = Ledger.colors.secondary)
            if (state.lastWeekHasMeals) {
                SecondaryButton(onClick = onCopyLast, modifier = Modifier.fillMaxWidth()) {
                    Text(stringResource(R.string.meal_plan_copy_last), maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
}

@Composable
private fun DaySection(
    state: WeekDayState,
    onAdd: (String) -> Unit,
    onOpen: (String) -> Unit,
) {
    val label = planDayLabel(state.day.date)
    val title = if (state.isToday) "${stringResource(R.string.weight_widget_today)} · $label" else label
    val add: @Composable () -> Unit = {
        SectionIconAction(
            Icons.Default.Add,
            stringResource(R.string.meal_plan_add_to_day, label),
            { onAdd(state.rows.firstOrNull { it is WeekRow.Empty }?.mealType ?: mealForCurrentTime()) },
            tint = Ledger.colors.accent,
        )
    }
    Column(modifier = Modifier.padding(top = 22.dp)) {
        if (state.day.meals == 0) {
            SectionHeader(title = title) { add() }
        } else {
            SectionHeader(title = title, value = state.day.calories.formatAsInt()) { add() }
        }
        var previous: String? = null
        state.rows.forEach { row ->
            val meal = shortMealName(row.mealType)
            val shownMeal = meal.takeIf { it != previous }.orEmpty()
            previous = meal
            when (row) {
                is WeekRow.Meal -> {
                    MealRow(shownMeal, row) { onOpen(row.meal.id) }
                }

                is WeekRow.Empty -> {
                    EmptySlot(shownMeal, mealTypeDisplayName(row.mealType)) { onAdd(row.mealType) }
                }
            }
        }
    }
}

private val MealColumn = 72.dp

@Composable
private fun EmptySlot(
    meal: String,
    fullName: String,
    onClick: () -> Unit,
) {
    Column {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = Dimens.TouchTarget)
                    .clickable(onClickLabel = fullName, role = Role.Button, onClick = onClick),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(meal, style = Ledger.type.label, color = Ledger.colors.secondary, modifier = Modifier.width(MealColumn))
            Text(stringResource(R.string.meal_plan_choose), style = Ledger.type.bodyDense, color = Ledger.colors.accent)
        }
        HairlineRule()
    }
}

@Composable
private fun MealRow(
    mealLabel: String,
    row: WeekRow.Meal,
    onClick: () -> Unit,
) {
    val meal = row.meal
    val caption = mealCaption(row)
    val ink = if (meal.logged) Ledger.colors.secondary else Ledger.colors.ink
    Column {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = Dimens.TouchTarget)
                    .clickable(onClick = onClick)
                    .padding(vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(mealLabel, style = Ledger.type.label, color = Ledger.colors.secondary, modifier = Modifier.width(MealColumn))
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        meal.name,
                        style = Ledger.type.bodyDense,
                        color = ink,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false),
                    )
                    ratingOrNull(meal.rating)?.let { RatingMark(it) }
                }
                if (caption.isNotEmpty()) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        if (meal.logged) {
                            Icon(
                                Icons.Default.Check,
                                contentDescription = null,
                                tint = Ledger.colors.secondary,
                                modifier = Modifier.size(14.dp),
                            )
                        }
                        Text(caption, style = Ledger.type.label, color = Ledger.colors.secondary)
                    }
                }
            }
            Text(
                meal.calories?.let { (it * meal.servings).formatAsInt() }.orEmpty(),
                style = Ledger.type.rowValue,
                color = Ledger.colors.secondary,
                textAlign = TextAlign.End,
                modifier = Modifier.padding(start = 12.dp),
            )
        }
        HairlineRule()
    }
}

@Composable
private fun mealCaption(row: WeekRow.Meal): String {
    val meal = row.meal
    val cooked = meal.cookedServings
    val parts = mutableListOf<String>()
    if (meal.servings != 1.0) parts += stringResource(R.string.meal_plan_servings, planNumber(meal.servings))
    if (meal.people > 1) parts += stringResource(R.string.meal_plan_people, meal.people)
    if (cooked != null && cooked > meal.servings * meal.people) {
        parts += stringResource(R.string.meal_plan_cooks, planNumber(cooked))
    }
    if (row.leftOver > 0) parts += stringResource(R.string.meal_plan_left_over, planNumber(row.leftOver))
    if (meal.leftoverOfId != null) {
        row.leftoverFrom?.let { parts += stringResource(R.string.meal_plan_leftovers_from, planWeekday(it)) }
    }
    if (meal.foodId == null && meal.recipeId == null && meal.quickCalories != null) {
        parts += stringResource(R.string.meal_plan_estimated)
    }
    if (meal.logged) parts += stringResource(R.string.meal_plan_logged)
    return parts.joinToString(", ")
}
