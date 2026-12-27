package com.bissbilanz.android.ui.viewmodels

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.mealplan.FillRulesStore
import com.bissbilanz.api.generated.model.PlannedMeal
import com.bissbilanz.mealplan.PlanBalance
import com.bissbilanz.mealplan.PlanWeek
import com.bissbilanz.mealplan.emptySlots
import com.bissbilanz.mealplan.planBalance
import com.bissbilanz.mealplan.planWeek
import com.bissbilanz.mealplan.toPlan
import com.bissbilanz.mealplan.weekStart
import com.bissbilanz.model.Goals
import com.bissbilanz.repository.GoalsRepository
import com.bissbilanz.repository.MealPlanRepository
import com.bissbilanz.repository.ShoppingRepository
import com.bissbilanz.util.mealTypes
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.mapLatest
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** How far back a dish can have been cooked whose leftovers a week eats. */
internal const val LEFTOVER_LOOKBACK = 3

/** The meal types to fill, in the user's order: the defaults first, then the user's own. */
internal fun orderedMealTypes(
    selected: Set<String>,
    custom: List<String>,
): List<String> = (mealTypes + custom + selected).distinct().filter { it in selected }

data class WeekBalance(
    val week: PlanWeek,
    val balance: PlanBalance,
    val hasGaps: Boolean,
)

/** The balance of the week from [monday] and whether "Fill the gaps" has anything to fill. */
@OptIn(ExperimentalCoroutinesApi::class)
internal fun weekBalance(
    monday: String,
    mealPlanRepo: MealPlanRepository,
    shoppingRepo: ShoppingRepository,
    rules: FillRulesStore,
    compute: CoroutineDispatcher,
): Flow<WeekBalance> =
    combine(
        mealPlanRepo.meals(shiftDay(monday, -LEFTOVER_LOOKBACK), shiftDay(monday, 6)).distinctUntilChanged(),
        rules.rules,
    ) { meals, stored -> meals to stored }
        .mapLatest { (meals, stored) ->
            val plan = meals.map(PlannedMeal::toPlan)
            val sources = shoppingRepo.sources(plan.filter { it.date >= monday })
            withContext(compute) {
                val types = orderedMealTypes(stored.mealTypes, emptyList())
                WeekBalance(
                    week = planWeek(plan, monday),
                    balance = planBalance(plan, monday, sources.foods, sources.recipes),
                    hasGaps = emptySlots(plan, monday, todayString(), types).isNotEmpty(),
                )
            }
        }

data class BalanceState(
    val week: PlanWeek,
    val balance: PlanBalance,
    val hasGaps: Boolean,
    val goals: Goals?,
)

@OptIn(ExperimentalCoroutinesApi::class)
class BalanceViewModel(
    private val mealPlanRepo: MealPlanRepository,
    shoppingRepo: ShoppingRepository,
    goalsRepo: GoalsRepository,
    rules: FillRulesStore,
    private val errorReporter: ErrorReporter,
    compute: CoroutineDispatcher = Dispatchers.Default,
) : ViewModel() {
    private val monday = MutableStateFlow<String?>(null)

    val state: StateFlow<BalanceState?> =
        monday
            .filterNotNull()
            .flatMapLatest { start ->
                combine(weekBalance(start, mealPlanRepo, shoppingRepo, rules, compute), goalsRepo.goals()) { week, goals ->
                    BalanceState(week.week, week.balance, week.hasGaps, goals)
                }
            }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    fun show(date: String) {
        val start = weekStart(date)
        if (monday.value == start) return
        monday.value = start
        viewModelScope.launch {
            try {
                mealPlanRepo.refreshAround(start)
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                errorReporter.captureException(e)
            }
        }
    }
}
