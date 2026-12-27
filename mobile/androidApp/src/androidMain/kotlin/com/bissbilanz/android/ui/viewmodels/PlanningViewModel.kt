package com.bissbilanz.android.ui.viewmodels

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.buildEatenAt
import com.bissbilanz.api.generated.model.PlannedMeal
import com.bissbilanz.api.generated.model.PlannedMealUpdate
import com.bissbilanz.api.generated.model.PlannedMealUpsert
import com.bissbilanz.mealplan.LEFTOVER_DAYS
import com.bissbilanz.mealplan.eatenServings
import com.bissbilanz.mealplan.leftoverRest
import com.bissbilanz.mealplan.openLeftovers
import com.bissbilanz.mealplan.openPlannedMeals
import com.bissbilanz.mealplan.plannedEntry
import com.bissbilanz.mealplan.toPlan
import com.bissbilanz.model.Entry
import com.bissbilanz.model.EntryCreate
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.MealPlanRepository
import com.bissbilanz.repository.PlannedMealField
import com.bissbilanz.repository.RecipeRepository
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.datetime.TimeZone
import kotlinx.datetime.toLocalDateTime
import kotlin.time.Clock

/** A dish cooked on an earlier day that still has [servings] nobody eats yet. */
data class OpenLeftover(
    val cook: PlannedMeal,
    val servings: Double,
)

/** What the planned-meal sheet edits; [cooked] is null while it equals what is eaten. */
data class PlannedMealEdit(
    val date: String,
    val mealType: String,
    val servings: Double,
    val people: Int,
    val cooked: Double?,
)

/** A planned meal with what the sheet needs to know about the plan around it. */
data class PlannedMealState(
    val meal: PlannedMeal,
    /** Servings eaten by the leftovers of it. */
    val eatenElsewhere: Double,
    val rest: Double,
)

/** Planned meals one at a time or one day at a time: the sheets, Today and the day log. */
class PlanningViewModel(
    private val mealPlanRepo: MealPlanRepository,
    private val entryRepo: EntryRepository,
    private val foodRepo: FoodRepository,
    private val recipeRepo: RecipeRepository,
    private val errorReporter: ErrorReporter,
) : ViewModel() {
    private val _message = MutableStateFlow<UiMessage?>(null)
    val message: StateFlow<UiMessage?> = _message

    /** The planned meals of [date] that are not in the diary yet; past days before yesterday have none. */
    fun openMeals(date: String): Flow<List<PlannedMeal>> =
        if (date < shiftDay(todayString(), -1)) {
            flowOf(emptyList())
        } else {
            mealPlanRepo.meals(date, date).map { meals ->
                val open = openPlannedMeals(meals.map { it.toPlan() }, date, emptyList()).map { it.id }.toSet()
                meals.filter { it.id in open }
            }
        }

    fun leftovers(date: String): Flow<List<OpenLeftover>> =
        mealPlanRepo.meals(shiftDay(date, -LEFTOVER_DAYS), date).map { meals ->
            val byId = meals.associateBy { it.id }
            openLeftovers(meals.map { it.toPlan() }, date).map { OpenLeftover(byId.getValue(it.mealId), it.servings) }
        }

    suspend fun load(id: String): PlannedMealState? {
        val meal = mealPlanRepo.meal(id) ?: return null
        val around = mealPlanRepo.mealsOnce(meal.date, shiftDay(meal.date, 14))
        val plan = around.map { it.toPlan() }
        val cook = plan.firstOrNull { it.id == id } ?: meal.toPlan()
        val own = meal.servings * meal.people
        return PlannedMealState(
            meal = meal.copy(logged = meal.logged || cook.logged),
            eatenElsewhere = eatenServings(plan, cook) - own,
            rest = leftoverRest(plan, cook),
        )
    }

    fun refresh(date: String) = run { mealPlanRepo.refresh(shiftDay(date, -LEFTOVER_DAYS), date) }

    fun add(
        body: PlannedMealUpsert,
        onDone: () -> Unit = {},
    ) = run(R.string.meal_plan_save_failed) {
        mealPlanRepo.add(body)
        onDone()
    }

    /** Puts another food, recipe or quick meal in the place of a planned one; who eats it stays. */
    fun swap(
        id: String,
        source: PlannedMealUpsert,
        onDone: () -> Unit = {},
    ) = run(R.string.meal_plan_save_failed) {
        val quick = source.quickName != null
        mealPlanRepo.update(
            id,
            PlannedMealUpdate(
                date = source.date,
                mealType = source.mealType,
                foodId = source.foodId,
                recipeId = source.recipeId,
                quickName = source.quickName,
                quickCalories = source.quickCalories,
                quickProtein = source.quickProtein,
                quickCarbs = source.quickCarbs,
                quickFat = source.quickFat,
                quickFiber = source.quickFiber,
                servings = source.servings,
                leftoverOfId = source.leftoverOfId?.takeUnless { it == id },
            ),
            setOfNotNull(
                PlannedMealField.COOKED_SERVINGS,
                PlannedMealField.LEFTOVER_OF_ID.takeIf { source.leftoverOfId == null || source.leftoverOfId == id },
                PlannedMealField.QUICK_CALORIES.takeIf { !quick || source.quickCalories == null },
                PlannedMealField.QUICK_PROTEIN.takeIf { !quick || source.quickProtein == null },
                PlannedMealField.QUICK_CARBS.takeIf { !quick || source.quickCarbs == null },
                PlannedMealField.QUICK_FAT.takeIf { !quick || source.quickFat == null },
                PlannedMealField.QUICK_FIBER.takeIf { !quick || source.quickFiber == null },
            ),
        )
        onDone()
    }

    /** Saves what differs between [before], what the sheet opened with, and [edit]. */
    fun save(
        id: String,
        before: PlannedMealEdit,
        edit: PlannedMealEdit,
        onDone: () -> Unit = {},
    ) = run(R.string.meal_plan_save_failed) {
        if (edit != before) {
            mealPlanRepo.update(
                id,
                PlannedMealUpdate(
                    date = edit.date.takeIf { it != before.date },
                    mealType = edit.mealType.takeIf { it != before.mealType },
                    servings = edit.servings.takeIf { it != before.servings },
                    people = edit.people.takeIf { it != before.people },
                    cookedServings = edit.cooked.takeIf { it != before.cooked },
                ),
                if (edit.cooked == null && before.cooked != null) setOf(PlannedMealField.COOKED_SERVINGS) else emptySet(),
            )
        }
        onDone()
    }

    /** [onDone] gets the meals that ate its leftovers, for [restore]. */
    fun remove(
        meal: PlannedMeal,
        onDone: (leftoverIds: List<String>) -> Unit = {},
    ) = run(R.string.meal_plan_save_failed) {
        val leftovers =
            mealPlanRepo
                .mealsOnce(meal.date, shiftDay(meal.date, 14))
                .filter { it.leftoverOfId == meal.id }
                .map { it.id }
        mealPlanRepo.delete(meal.id)
        onDone(leftovers)
    }

    /** Puts a removed meal back under a new id, so the queued delete cannot take it again. */
    fun restore(
        meal: PlannedMeal,
        leftoverIds: List<String> = emptyList(),
    ) = run(R.string.meal_plan_save_failed) {
        val quick = meal.foodId == null && meal.recipeId == null
        val restored =
            mealPlanRepo.add(
                PlannedMealUpsert(
                    date = meal.date,
                    mealType = meal.mealType,
                    foodId = meal.foodId,
                    recipeId = meal.recipeId,
                    servings = meal.servings,
                    people = meal.people,
                    cookedServings = meal.cookedServings,
                    leftoverOfId = meal.leftoverOfId,
                    quickName = meal.quickName.takeIf { quick },
                    quickCalories = meal.quickCalories.takeIf { quick },
                    quickProtein = meal.quickProtein.takeIf { quick },
                    quickCarbs = meal.quickCarbs.takeIf { quick },
                    quickFat = meal.quickFat.takeIf { quick },
                    quickFiber = meal.quickFiber.takeIf { quick },
                ),
            )
        leftoverIds.forEach { mealPlanRepo.update(it, PlannedMealUpdate(leftoverOfId = restored.id)) }
    }

    /**
     * Logs a planned meal as it is. A note without calories has nothing to log yet:
     * [onNeedsCalories] then opens the quick entry form for it.
     */
    fun log(
        meal: PlannedMeal,
        onNeedsCalories: (PlannedMeal) -> Unit,
        onLogged: (Entry) -> Unit,
    ) {
        val entry = plannedEntry(meal.toPlan()) ?: return onNeedsCalories(meal)
        val now = Clock.System.now().toLocalDateTime(TimeZone.currentSystemDefault())
        run(R.string.add_food_quick_log_failed) {
            val logged =
                entryRepo.createEntry(
                    EntryCreate(
                        mealType = entry.mealType,
                        servings = entry.servings,
                        date = entry.date,
                        foodId = entry.foodId,
                        recipeId = entry.recipeId,
                        quickName = entry.quickName,
                        quickCalories = entry.quickCalories,
                        quickProtein = entry.quickProtein,
                        quickCarbs = entry.quickCarbs,
                        quickFat = entry.quickFat,
                        quickFiber = entry.quickFiber,
                        eatenAt = buildEatenAt(entry.date, now.hour, now.minute),
                        plannedMealId = entry.plannedMealId,
                    ),
                    food = entry.foodId?.let { foodRepo.getFoodCached(it) },
                    recipe = entry.recipeId?.let { recipeRepo.getRecipeCached(it) },
                )
            onLogged(logged)
        }
    }

    fun undoLog(entryId: String) = run(R.string.daylog_delete_failed) { entryRepo.deleteEntry(entryId) }

    fun clearMessage() {
        _message.value = null
    }

    private fun run(
        failure: Int? = null,
        block: suspend () -> Unit,
    ) {
        viewModelScope.launch {
            try {
                block()
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                errorReporter.captureException(e)
                failure?.let { _message.value = UiMessage(it) }
            }
        }
    }
}
