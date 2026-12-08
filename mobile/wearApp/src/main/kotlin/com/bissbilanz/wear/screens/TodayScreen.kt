package com.bissbilanz.wear.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.pager.VerticalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.wear.compose.foundation.hierarchicalFocusGroup
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.items
import androidx.wear.compose.foundation.lazy.rememberScalingLazyListState
import androidx.wear.compose.material.Text
import com.bissbilanz.wear.R
import com.bissbilanz.wear.WearState
import com.bissbilanz.wear.mealName
import com.bissbilanz.wear.ui.WearBar
import com.bissbilanz.wear.ui.WearEyebrow
import com.bissbilanz.wear.ui.WearLedger
import com.bissbilanz.wear.ui.WearType
import com.bissbilanz.wear.ui.WearValueRow
import com.bissbilanz.wear.wearString
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * The watch's glance: calories left with today's macros on thin bars, and a swipe down for
 * where the calories went. Two vertical pages, matching the Apple Watch app's Insights tab.
 */
@Composable
fun TodayScreen(state: WearState) {
    val pagerState = rememberPagerState { 2 }
    VerticalPager(state = pagerState, modifier = Modifier.fillMaxSize()) { page ->
        Box(Modifier.fillMaxSize().hierarchicalFocusGroup(active = page == pagerState.currentPage)) {
            if (page == 0) HeadlinePage(state) else MealBreakdownPage(state)
        }
    }
}

/** The bar and the macro row: as wide as the bezel allows at the bottom of a 192dp face. */
private val MacroRowWidth = 120.dp

/**
 * Today's headline as on the phone: the calories left of the goal in the accent (or by how
 * much it is exceeded, in the destructive colour) over a 6dp bar of what is eaten, then the
 * four macros as label, value and a thin bar in the macro colour. Narrow enough to clear the
 * round bezel at the bottom of a 192dp watch.
 */
@Composable
internal fun HeadlinePage(state: WearState) {
    val left = caloriesLeft(state.totals.calories, state.goals.calories)
    val over = left < 0
    val figureColor = if (over) WearLedger.destructive else WearLedger.accent
    Column(
        modifier = Modifier.fillMaxSize().padding(horizontal = 20.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text(abs(left).toString(), style = WearType.hero, color = figureColor, maxLines = 1)
        Text(
            wearString(if (over) R.string.kcal_over else R.string.kcal_left),
            style = WearType.unit,
            color = WearLedger.ink,
            maxLines = 1,
        )
        Spacer(modifier = Modifier.height(6.dp))
        WearBar(progress(state.totals.calories, state.goals.calories), figureColor, Modifier.width(MacroRowWidth), height = 6.dp)
        Spacer(modifier = Modifier.height(4.dp))
        Text(
            wearString(R.string.calorie_progress, state.totals.calories.roundToInt(), state.goals.calories.roundToInt()),
            style = WearType.meta,
            color = WearLedger.secondary,
            maxLines = 1,
        )
        Spacer(modifier = Modifier.height(9.dp))
        Row(modifier = Modifier.width(MacroRowWidth), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            MacroColumn(wearString(R.string.protein_short), state.totals.protein, state.goals.protein, WearLedger.protein)
            MacroColumn(wearString(R.string.carbs_short), state.totals.carbs, state.goals.carbs, WearLedger.carbs)
            MacroColumn(wearString(R.string.fat_short), state.totals.fat, state.goals.fat, WearLedger.fat)
            MacroColumn(wearString(R.string.fiber_short), state.totals.fiber, state.goals.fiber, WearLedger.fiber)
        }
    }
}

/** Where today's calories went, meal by meal, in the phone's own meal order, as ledger rows. */
@Composable
internal fun MealBreakdownPage(state: WearState) {
    val listState = rememberScalingLazyListState()
    ScalingLazyColumn(state = listState, modifier = Modifier.fillMaxSize()) {
        item { WearEyebrow(wearString(R.string.by_meal), modifier = Modifier.padding(bottom = 4.dp)) }

        if (state.meals.isEmpty()) {
            item {
                Text(
                    wearString(R.string.no_meals_logged),
                    style = WearType.label,
                    color = WearLedger.secondary,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth().padding(16.dp),
                )
            }
            return@ScalingLazyColumn
        }

        items(state.meals) { meal ->
            WearValueRow(mealName(meal.mealType), wearString(R.string.kcal_value, meal.calories.roundToInt()))
        }
    }
}

@Composable
private fun androidx.compose.foundation.layout.RowScope.MacroColumn(
    label: String,
    value: Double,
    goal: Double,
    color: Color,
) {
    Column(modifier = Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(label, style = WearType.macroLabel, color = WearLedger.secondary, maxLines = 1)
        Text(value.roundToInt().toString(), style = WearType.value, color = WearLedger.ink, maxLines = 1)
        Spacer(modifier = Modifier.height(3.dp))
        WearBar(progress(value, goal), color, Modifier.fillMaxWidth(), height = 3.dp)
    }
}

/** Guards against a zero or missing goal, which would otherwise divide by zero. */
internal fun progress(
    value: Double,
    goal: Double,
): Float = if (goal <= 0) 0f else (value / goal).toFloat().coerceIn(0f, 1f)

/**
 * Calories left of [goal] the way the phone's Today counts them (analytics/TodayHero.kt): both
 * rounded half up first, negative when over.
 */
internal fun caloriesLeft(
    eaten: Double,
    goal: Double,
): Int = goal.roundToInt() - eaten.roundToInt()
