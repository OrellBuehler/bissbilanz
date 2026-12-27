package com.bissbilanz.android.ui.viewmodels

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.mealplan.FillMealTypes
import com.bissbilanz.android.mealplan.FillRulesStore
import com.bissbilanz.android.mealplan.MealTypes
import com.bissbilanz.android.mealplan.StoredFillRules
import com.bissbilanz.api.generated.model.PlannedMeal
import com.bissbilanz.mealplan.FILL_HISTORY_DAYS
import com.bissbilanz.mealplan.FillCandidate
import com.bissbilanz.mealplan.FillHistoryEntry
import com.bissbilanz.mealplan.FillInput
import com.bissbilanz.mealplan.FillPick
import com.bissbilanz.mealplan.FillPoolItem
import com.bissbilanz.mealplan.FillRules
import com.bissbilanz.mealplan.PlanBalance
import com.bissbilanz.mealplan.PlanMeal
import com.bissbilanz.mealplan.PlanSlot
import com.bissbilanz.mealplan.PlanWeek
import com.bissbilanz.mealplan.emptySlots
import com.bissbilanz.mealplan.fillCandidates
import com.bissbilanz.mealplan.fillDrafts
import com.bissbilanz.mealplan.planBalance
import com.bissbilanz.mealplan.planWeek
import com.bissbilanz.mealplan.suggestFill
import com.bissbilanz.mealplan.toPlan
import com.bissbilanz.mealplan.weekStart
import com.bissbilanz.model.Entry
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.GoalsRepository
import com.bissbilanz.repository.MealPlanRepository
import com.bissbilanz.repository.RecipeRepository
import com.bissbilanz.repository.ShoppingRepository
import com.bissbilanz.repository.ShoppingSources
import com.bissbilanz.util.mealTypes
import com.bissbilanz.util.normalizeMealType
import com.bissbilanz.util.resolvedCalories
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.random.Random
import kotlin.uuid.ExperimentalUuidApi
import kotlin.uuid.Uuid

/** A gap of the week and what is suggested for it, if anything fits. */
data class FillRow(
    val slot: PlanSlot,
    val pick: FillPick?,
    /** The day of the meal whose rest the pick eats. */
    val leftoverFrom: String?,
)

/** The week as it would be with the picks; [changed] are the groups whose value or verdict differs. */
data class FillAfter(
    val week: PlanWeek,
    val balance: PlanBalance,
    val changed: List<String>,
)

data class FillState(
    val week: PlanWeek? = null,
    val rules: StoredFillRules = StoredFillRules(),
    val mealTypeOptions: List<String> = mealTypes,
    val chosen: List<String> = emptyList(),
    val rows: List<FillRow> = emptyList(),
    val after: FillAfter? = null,
    val calorieGoal: Double? = null,
    val proteinGoal: Double? = null,
    val nothingToSuggest: Boolean = false,
    val loading: Boolean = true,
    val failed: Boolean = false,
) {
    val picks get() = rows.mapNotNull { it.pick }
    val canAccept get() = !loading && picks.isNotEmpty()
    val canShuffle get() = week != null && !loading && !failed
}

private class FillData(
    val meals: List<PlanMeal>,
    val candidates: List<FillCandidate>,
    val sources: ShoppingSources,
)

/** After this the suggestion is made from what is on the device. */
private const val SERVER_WAIT = 4_000L

private fun FillPick.key() = foodId?.let { "food:$it" } ?: "recipe:$recipeId"

@OptIn(ExperimentalUuidApi::class)
class FillViewModel(
    private val mealPlanRepo: MealPlanRepository,
    private val shoppingRepo: ShoppingRepository,
    private val foodRepo: FoodRepository,
    private val recipeRepo: RecipeRepository,
    private val entryRepo: EntryRepository,
    private val goalsRepo: GoalsRepository,
    private val rulesStore: FillRulesStore,
    private val mealTypesSource: FillMealTypes,
    private val errorReporter: ErrorReporter,
    private val compute: CoroutineDispatcher = Dispatchers.Default,
) : ViewModel() {
    private val _state = MutableStateFlow(FillState())
    val state: StateFlow<FillState> = _state.asStateFlow()

    private val _message = MutableStateFlow<UiMessage?>(null)
    val message: StateFlow<UiMessage?> = _message.asStateFlow()

    private var monday: String? = null
    private var types = MealTypes(null)

    /** Ticked when the screen opened: stays on the menu, also while the types are unknown. */
    private var offered = emptySet<String>()
    private var seed = 0L
    private val skip = mutableMapOf<String, List<String>>()
    private val revision = MutableStateFlow(0)
    private var watching: Job? = null

    /** Gathers anew every time the screen is shown, and follows the plan while it is. */
    fun show(date: String) {
        val start = weekStart(date)
        if (monday != start) {
            seed = 0
            skip.clear()
            monday = start
        }
        watching?.cancel()
        offered = rulesStore.rules.value.mealTypes
        _state.update { it.copy(loading = true, failed = false) }
        watching =
            viewModelScope.launch {
                guard {
                    withTimeoutOrNull(SERVER_WAIT) {
                        launch { refresh(start) }
                        types = mealTypesSource.current()
                    }
                    val today = todayString()
                    val history = entryRepo.historyBetween(shiftDay(today, 1 - FILL_HISTORY_DAYS), today)
                    mealPlanRepo
                        .meals(shiftDay(start, -LEFTOVER_LOOKBACK), shiftDay(start, 6))
                        .distinctUntilChanged()
                        .map { meals -> gather(start, meals.map(PlannedMeal::toPlan), history) }
                        .combine(revision) { data, _ -> data }
                        .collectLatest { data ->
                            val stored = rulesStore.rules.value
                            val goals = goalsRepo.goals().first()
                            val seedNow = seed
                            val skipped = skip.toMap()
                            _state.value =
                                withContext(compute) {
                                    computed(start, data, stored, goals?.calorieGoal, seedNow, skipped)
                                }.copy(proteinGoal = goals?.proteinGoal?.takeIf { it > 0 })
                        }
                }
            }
    }

    fun setRules(rules: StoredFillRules) {
        rulesStore.save(rules)
        _state.update { it.copy(rules = rules, chosen = types.chosen(rules.mealTypes)) }
        suggestAgain()
    }

    fun swap(row: FillRow) {
        val pick = row.pick ?: return
        val slot = "${row.slot.date}|${row.slot.mealType}"
        skip[slot] = skip[slot].orEmpty() + pick.key()
        suggestAgain()
    }

    fun shuffle() {
        seed = Random.nextLong(1, Int.MAX_VALUE.toLong())
        skip.clear()
        suggestAgain()
    }

    private fun suggestAgain() {
        _state.update { it.copy(loading = true) }
        revision.value++
    }

    fun accept(onDone: () -> Unit) {
        val start = monday ?: return
        val picks = _state.value.picks
        if (!_state.value.canAccept) return
        // The picks must not be recalculated while they are being saved.
        watching?.cancel()
        _state.update { it.copy(loading = true) }
        viewModelScope.launch {
            try {
                mealPlanRepo.addDrafts(fillDrafts(picks))
                onDone()
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                errorReporter.captureException(e)
                _message.value = UiMessage(R.string.meal_plan_save_failed)
                show(start)
            }
        }
    }

    fun clearMessage() {
        _message.value = null
    }

    private suspend fun guard(block: suspend () -> Unit) {
        try {
            block()
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            errorReporter.captureException(e)
            _state.update { it.copy(loading = false, failed = true) }
        }
    }

    /** Offline the suggestion is made from what is on this device. */
    private suspend fun refresh(start: String) {
        try {
            mealPlanRepo.refreshAround(start)
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            errorReporter.captureException(e)
        }
    }

    private suspend fun gather(
        start: String,
        meals: List<PlanMeal>,
        entries: List<Entry>,
    ): FillData {
        val today = todayString()
        val foods = foodRepo.allCachedFoods()
        val recipes = recipeRepo.allRecipes().first()
        val candidates =
            withContext(compute) {
                val items =
                    foods.filter { it.calories > 0 }.map {
                        FillPoolItem("food:${it.id}", it.name, it.calories, it.protein, it.rating)
                    } +
                        recipes.filter { (it.calories ?: 0.0) > 0 }.map {
                            FillPoolItem("recipe:${it.id}", it.name, it.calories ?: 0.0, it.protein ?: 0.0, it.rating)
                        }
                val history =
                    entries.filter { it.supplementId == null }.map { entry ->
                        FillHistoryEntry(
                            key = entry.foodId?.let { "food:$it" } ?: entry.recipeId?.let { "recipe:$it" },
                            date = entry.date,
                            mealType = normalizeMealType(entry.mealType),
                            servings = entry.servings,
                            calories = entry.resolvedCalories(),
                        )
                    }
                fillCandidates(today, items, history)
            }
        // Only what is planned or can be suggested has its ingredients loaded.
        val wanted =
            meals +
                candidates.map {
                    val id = it.key.substringAfter(':')
                    val isRecipe = it.key.startsWith("recipe:")
                    PlanMeal(
                        id = it.key,
                        date = start,
                        mealType = "",
                        foodId = id.takeUnless { isRecipe },
                        recipeId = id.takeIf { isRecipe },
                        name = it.name,
                    )
                }
        return FillData(meals, candidates, shoppingRepo.sources(wanted))
    }

    private fun computed(
        start: String,
        data: FillData,
        stored: StoredFillRules,
        calorieGoal: Double?,
        seed: Long,
        skip: Map<String, List<String>>,
    ): FillState {
        val today = todayString()
        val goal = calorieGoal?.takeIf { it > 0 }
        val chosen = types.chosen(stored.mealTypes)
        val slots = emptySlots(data.meals, start, today, chosen)
        val picks =
            suggestFill(
                FillInput(
                    date = start,
                    today = today,
                    meals = data.meals,
                    candidates = data.candidates,
                    foods = data.sources.foods,
                    recipes = data.sources.recipes,
                    rules = FillRules(chosen, stored.onlyRated, stored.maxPerWeek, stored.useLeftovers),
                    calorieGoal = goal,
                    seed = seed,
                    skip = skip,
                    ids = slots.map { Uuid.random().toString() },
                ),
            )
        val proteins = data.candidates.associate { it.key to it.protein }
        val after =
            data.meals +
                picks.map { pick ->
                    PlanMeal(
                        id = pick.id,
                        date = pick.date,
                        mealType = pick.mealType,
                        foodId = pick.foodId,
                        recipeId = pick.recipeId,
                        servings = pick.servings,
                        cookedServings = pick.cookedServings,
                        leftoverOfId = pick.leftoverOfId,
                        name = pick.name,
                        calories = pick.calories,
                        protein = proteins[pick.key()] ?: data.meals.firstOrNull { it.id == pick.leftoverOfId }?.protein,
                    )
                }
        val dates = after.associate { it.id to it.date }
        val before = planBalance(data.meals, start, data.sources.foods, data.sources.recipes)
        val then = planBalance(after, start, data.sources.foods, data.sources.recipes)
        val old = before.groups.associateBy { it.group }
        return FillState(
            week = planWeek(data.meals, start),
            rules = stored,
            mealTypeOptions = types.available(stored.mealTypes + offered),
            chosen = chosen,
            rows =
                slots.map { slot ->
                    val pick = picks.firstOrNull { it.date == slot.date && it.mealType == slot.mealType }
                    FillRow(slot, pick, pick?.leftoverOfId?.let { dates[it] })
                },
            after =
                picks.takeIf { it.isNotEmpty() }?.let {
                    FillAfter(
                        week = planWeek(after, start),
                        balance = then,
                        changed =
                            then.groups
                                .filter { it.value != old[it.group]?.value || it.verdict != old[it.group]?.verdict }
                                .map { it.group },
                    )
                },
            calorieGoal = goal,
            nothingToSuggest = picks.isEmpty() && data.candidates.isEmpty(),
            loading = false,
        )
    }
}
