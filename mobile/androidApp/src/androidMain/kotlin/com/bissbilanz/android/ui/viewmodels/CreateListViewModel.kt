package com.bissbilanz.android.ui.viewmodels

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.generated.model.PlannedMealUpdate
import com.bissbilanz.mealplan.CookingRow
import com.bissbilanz.mealplan.LEFTOVER_DAYS
import com.bissbilanz.mealplan.PlanMeal
import com.bissbilanz.mealplan.PlanPref
import com.bissbilanz.mealplan.ShoppingInput
import com.bissbilanz.mealplan.ShoppingNeed
import com.bissbilanz.mealplan.cookingRows
import com.bissbilanz.mealplan.eatenServings
import com.bissbilanz.mealplan.nameKey
import com.bissbilanz.mealplan.rebuildShoppingList
import com.bissbilanz.mealplan.shoppingNeeds
import com.bissbilanz.mealplan.toPlan
import com.bissbilanz.mealplan.weekStart
import com.bissbilanz.repository.MealPlanRepository
import com.bissbilanz.repository.PlannedMealField
import com.bissbilanz.repository.ShoppingRepository
import com.bissbilanz.repository.ShoppingSources
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.datetime.DayOfWeek
import kotlinx.datetime.LocalDate
import kotlin.uuid.ExperimentalUuidApi
import kotlin.uuid.Uuid

data class CreateListState(
    val from: String,
    val to: String,
    val cooking: List<CookingRow> = emptyList(),
    val staples: List<ShoppingNeed> = emptyList(),
    /** Dishes whose ingredients could not be loaded; the list is not created then. */
    val missing: List<String> = emptyList(),
    val nothingPlanned: Boolean = false,
    val count: Int = 0,
    val updates: Boolean = false,
    val loading: Boolean = true,
    val failed: Boolean = false,
) {
    val canCreate get() = !loading && !failed && !nothingPlanned && missing.isEmpty()
}

/** The period the create sheet starts with: the shown week from today on, or today to Sunday (on a weekend the next one). */
internal fun defaultPeriod(
    today: String,
    shownWeek: String?,
): Pair<String, String> {
    if (shownWeek != null) {
        val monday = weekStart(shownWeek)
        val sunday = shiftDay(monday, 6)
        return maxOf(today, monday) to maxOf(today, sunday)
    }
    val day = LocalDate.parse(today).dayOfWeek
    val sunday = shiftDay(weekStart(today), 6)
    val weekend = day == DayOfWeek.SATURDAY || day == DayOfWeek.SUNDAY
    return today to if (weekend) shiftDay(sunday, 7) else sunday
}

@OptIn(ExperimentalUuidApi::class)
class CreateListViewModel(
    private val mealPlanRepo: MealPlanRepository,
    private val shoppingRepo: ShoppingRepository,
    private val errorReporter: ErrorReporter,
) : ViewModel() {
    private val _state = MutableStateFlow(defaultPeriod(todayString(), null).let { CreateListState(it.first, it.second) })
    val state: StateFlow<CreateListState> = _state

    private val cooked = mutableMapOf<String, Double>()
    private val pantry = mutableMapOf<String, Boolean>()
    private var meals: List<PlanMeal> = emptyList()
    private var sources = ShoppingSources(emptyList(), emptyList(), emptyList())
    private var loading: Job? = null

    private var opened: String? = null

    /** [sheet] stands for one opening of the sheet, so a recreated screen keeps what was chosen. */
    fun open(
        sheet: String,
        shownWeek: String?,
    ) {
        if (sheet == opened) return
        opened = sheet
        cooked.clear()
        pantry.clear()
        val (from, to) = defaultPeriod(todayString(), shownWeek)
        load(from, to)
    }

    fun setFrom(date: String) = load(date, maxOf(date, _state.value.to))

    fun setTo(date: String) = load(minOf(date, _state.value.from), date)

    private fun load(
        from: String,
        to: String,
    ) {
        loading?.cancel()
        _state.value = CreateListState(from, to)
        loading =
            viewModelScope.launch {
                try {
                    refresh(from, to)
                    meals = mealPlanRepo.mealsOnce(shiftDay(from, -LEFTOVER_DAYS), shiftDay(to, LEFTOVER_DAYS)).map { it.toPlan() }
                    sources = shoppingRepo.sources(cookingMeals(from, to), fresh = true)
                    recompute()
                } catch (e: Exception) {
                    if (e is CancellationException) throw e
                    errorReporter.captureException(e)
                    _state.update { it.copy(loading = false, failed = true) }
                }
            }
    }

    /** Offline the list is made from what is on this device. */
    private suspend fun refresh(
        from: String,
        to: String,
    ) {
        try {
            mealPlanRepo.refresh(shiftDay(from, -LEFTOVER_DAYS), shiftDay(to, LEFTOVER_DAYS))
            shoppingRepo.refresh()
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            errorReporter.captureException(e)
        }
    }

    private fun cookingMeals(
        from: String,
        to: String,
    ) = meals.filter { it.date in from..to && !it.logged && it.leftoverOfId == null }

    fun setCooked(
        mealId: String,
        servings: Double,
    ) {
        val cook = meals.firstOrNull { it.id == mealId } ?: return
        cooked[mealId] = maxOf(servings, eatenServings(meals, cook))
        viewModelScope.launch { recompute() }
    }

    fun setPantry(
        key: String,
        have: Boolean,
    ) {
        pantry[key] = have
        viewModelScope.launch { recompute() }
    }

    private fun planned(): List<PlanMeal> = meals.map { meal -> cooked[meal.id]?.let { meal.copy(cookedServings = it) } ?: meal }

    private suspend fun input(): ShoppingInput {
        val state = _state.value
        val prefs = shoppingRepo.prefsOnce().associateBy { it.key }.toMutableMap()
        for ((key, have) in pantry) {
            val name = nameKey(key)
            prefs[name] = (prefs[name] ?: PlanPref(name)).copy(pantry = have)
        }
        return ShoppingInput(state.from, state.to, planned(), sources.foods, sources.recipes, prefs.values.toList())
    }

    private suspend fun recompute() {
        val input = input()
        val needs = shoppingNeeds(input)
        val items = shoppingRepo.itemsOnce()
        val changes = rebuildShoppingList(input, todayString(), items, List(needs.size + items.size) { Uuid.random().toString() })
        _state.update {
            it.copy(
                cooking = cookingRows(it.from, it.to, planned()),
                staples = needs.filter { need -> need.staple },
                missing = sources.missing,
                nothingPlanned = cookingMeals(it.from, it.to).isEmpty(),
                count = changes.open,
                updates = items.any { item -> item.fromPlan && !item.checked },
                loading = false,
            )
        }
    }

    /** Saves the changed cooked servings and pantry ticks, then rebuilds the list. */
    fun create(onDone: () -> Unit) {
        if (!_state.value.canCreate) return
        _state.update { it.copy(loading = true) }
        viewModelScope.launch {
            try {
                for ((id, servings) in cooked) {
                    val cook = meals.firstOrNull { it.id == id } ?: continue
                    val value = servings.takeIf { it > eatenServings(meals, cook) }
                    if (value == cook.cookedServings) continue
                    mealPlanRepo.update(
                        id,
                        PlannedMealUpdate(cookedServings = value),
                        if (value == null) setOf(PlannedMealField.COOKED_SERVINGS) else emptySet(),
                    )
                }
                val needs = shoppingNeeds(input())
                val stored = shoppingRepo.prefsOnce().associateBy { it.key }
                for ((key, have) in pantry) {
                    val need = needs.firstOrNull { it.key == key } ?: continue
                    if (stored[nameKey(need.key)]?.pantry != have) shoppingRepo.setPref(nameKey(need.key), pantry = have)
                }
                val items = shoppingRepo.itemsOnce()
                val changes =
                    rebuildShoppingList(input(), todayString(), items, List(needs.size + items.size) { Uuid.random().toString() })
                shoppingRepo.apply(changes)
                onDone()
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                errorReporter.captureException(e)
                _state.update { it.copy(loading = false, failed = true) }
            }
        }
    }
}
