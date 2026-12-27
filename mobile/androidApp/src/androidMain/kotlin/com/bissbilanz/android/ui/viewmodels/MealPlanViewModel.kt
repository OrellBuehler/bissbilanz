package com.bissbilanz.android.ui.viewmodels

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.mealplan.FillMealTypes
import com.bissbilanz.android.mealplan.FillRulesStore
import com.bissbilanz.api.generated.model.PlannedMeal
import com.bissbilanz.mealplan.PlanDay
import com.bissbilanz.mealplan.PlanWeek
import com.bissbilanz.mealplan.leftoverRest
import com.bissbilanz.mealplan.openPlannedMeals
import com.bissbilanz.mealplan.planWeek
import com.bissbilanz.mealplan.toPlan
import com.bissbilanz.mealplan.weekStart
import com.bissbilanz.repository.GoalsRepository
import com.bissbilanz.repository.MealPlanRepository
import com.bissbilanz.repository.ShoppingRepository
import com.bissbilanz.util.mealTypes
import com.bissbilanz.util.normalizeMealType
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.datetime.DatePeriod
import kotlinx.datetime.LocalDate
import kotlinx.datetime.TimeZone
import kotlinx.datetime.plus
import kotlinx.datetime.todayIn
import kotlin.time.Clock

private val DEFAULT_SLOTS = listOf("Breakfast", "Lunch", "Dinner")

internal fun shiftDay(
    date: String,
    days: Int,
): String = LocalDate.parse(date).plus(DatePeriod(days = days)).toString()

internal fun todayString(): String = Clock.System.todayIn(TimeZone.currentSystemDefault()).toString()

sealed interface WeekRow {
    val mealType: String

    data class Meal(
        val meal: PlannedMeal,
        val leftOver: Double,
        val leftoverFrom: String?,
    ) : WeekRow {
        override val mealType get() = meal.mealType
    }

    /** A default slot with nothing planned, for days from today on. */
    data class Empty(
        override val mealType: String,
    ) : WeekRow
}

data class WeekDayState(
    val day: PlanDay,
    val isToday: Boolean,
    val rows: List<WeekRow>,
)

data class WeekState(
    val week: PlanWeek,
    val isCurrentWeek: Boolean,
    val days: List<WeekDayState>,
    val goal: Double?,
    val hasOpenMeals: Boolean,
    val lastWeekHasMeals: Boolean,
) {
    val isEmpty get() = days.all { day -> day.rows.none { it is WeekRow.Meal } }
}

/** [meals] cover the week before [start], the week itself and the days after it. */
internal fun weekState(
    meals: List<PlannedMeal>,
    start: String,
    today: String,
    goal: Double?,
): WeekState {
    val plan = meals.map { it.toPlan() }
    val byId = meals.associateBy { it.id }
    val week = planWeek(plan, start)
    val days =
        week.days.map { day ->
            val ofDay = meals.filter { it.date == day.date }
            val planned =
                ofDay.map { meal ->
                    WeekRow.Meal(
                        meal,
                        leftOver = leftoverRest(plan, plan.first { it.id == meal.id }),
                        leftoverFrom = meal.leftoverOfId?.let { byId[it]?.date },
                    )
                }
            val types = ofDay.map { normalizeMealType(it.mealType) }.toSet()
            val empty = if (day.date < today) emptyList() else DEFAULT_SLOTS.filterNot { it in types }.map { WeekRow.Empty(it) }
            val rows =
                (planned + empty).sortedBy { row ->
                    mealTypes.indexOf(normalizeMealType(row.mealType)).let { if (it < 0) mealTypes.size else it }
                }
            WeekDayState(day, day.date == today, rows)
        }
    val lastStart = shiftDay(start, -7)
    return WeekState(
        week = week,
        isCurrentWeek = start == weekStart(today),
        days = days,
        goal = goal?.takeIf { it > 0 },
        hasOpenMeals = week.days.any { openPlannedMeals(plan, it.date, emptyList()).isNotEmpty() },
        lastWeekHasMeals = meals.any { it.date >= lastStart && it.date < start },
    )
}

@OptIn(ExperimentalCoroutinesApi::class)
class MealPlanViewModel(
    private val mealPlanRepo: MealPlanRepository,
    private val goalsRepo: GoalsRepository,
    shoppingRepo: ShoppingRepository,
    rules: FillRulesStore,
    mealTypes: FillMealTypes,
    private val errorReporter: ErrorReporter,
    compute: CoroutineDispatcher = Dispatchers.Default,
) : ViewModel() {
    private val start = MutableStateFlow(weekStart(todayString()))

    val state: StateFlow<WeekState?> =
        start
            .flatMapLatest { monday ->
                combine(
                    mealPlanRepo.meals(shiftDay(monday, -7), shiftDay(monday, 13)),
                    goalsRepo.goals(),
                ) { meals, goals -> weekState(meals, monday, todayString(), goals?.calorieGoal) }
            }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    /** Apart from [state], so the week does not wait for ingredients. */
    val balance: StateFlow<WeekBalance?> =
        start
            .flatMapLatest { weekBalance(it, mealPlanRepo, shoppingRepo, rules, mealTypes, compute) }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    private val _message = MutableStateFlow<UiMessage?>(null)
    val message: StateFlow<UiMessage?> = _message

    fun show(date: String) {
        start.value = weekStart(date)
        refresh()
    }

    fun previousWeek() = show(shiftDay(start.value, -7))

    fun nextWeek() = show(shiftDay(start.value, 7))

    fun currentWeek() = show(todayString())

    fun refresh() {
        viewModelScope.launch {
            try {
                mealPlanRepo.refreshAround(start.value)
                goalsRepo.refresh()
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                errorReporter.captureException(e)
            }
        }
    }

    fun copyToNextWeek() = copy(start.value, shiftDay(start.value, 7))

    fun copyFromLastWeek() = copy(shiftDay(start.value, -7), start.value)

    private fun copy(
        from: String,
        to: String,
    ) {
        viewModelScope.launch {
            try {
                val count = mealPlanRepo.copyWeek(from, to)
                _message.value =
                    if (count == 0) {
                        UiMessage(R.string.meal_plan_nothing_to_copy)
                    } else {
                        UiMessage(R.plurals.meal_plan_copied, listOf(count), quantity = count)
                    }
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                errorReporter.captureException(e)
                _message.value = UiMessage(R.string.meal_plan_save_failed)
            }
        }
    }

    fun clearMessage() {
        _message.value = null
    }
}
