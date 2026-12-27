package com.bissbilanz.repository

import app.cash.sqldelight.coroutines.asFlow
import app.cash.sqldelight.coroutines.mapToList
import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.generated.model.PlannedMeal
import com.bissbilanz.api.generated.model.PlannedMealUpdate
import com.bissbilanz.api.generated.model.PlannedMealUpsert
import com.bissbilanz.api.generated.model.ServingUnit
import com.bissbilanz.mealplan.PlanMealDraft
import com.bissbilanz.mealplan.copyWeek
import com.bissbilanz.mealplan.toPlan
import com.bissbilanz.mealplan.weekStart
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.model.Food
import com.bissbilanz.model.Recipe
import com.bissbilanz.sync.SyncOperation
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.userdata.UserDataDatabase
import com.bissbilanz.util.ClearableField
import com.bissbilanz.util.decodeOrNull
import com.bissbilanz.util.jsonKeys
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.IO
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.withContext
import kotlinx.datetime.DatePeriod
import kotlinx.datetime.DateTimeUnit
import kotlinx.datetime.LocalDate
import kotlinx.datetime.minus
import kotlinx.datetime.plus
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlin.time.Clock
import kotlin.uuid.ExperimentalUuidApi
import kotlin.uuid.Uuid

/** The fields of a planned meal an edit can empty; see `com.bissbilanz.util.PartialUpdate`. */
enum class PlannedMealField(
    override val jsonKey: String,
) : ClearableField {
    COOKED_SERVINGS("cookedServings"),
    LEFTOVER_OF_ID("leftoverOfId"),
    QUICK_CALORIES("quickCalories"),
    QUICK_PROTEIN("quickProtein"),
    QUICK_CARBS("quickCarbs"),
    QUICK_FAT("quickFat"),
    QUICK_FIBER("quickFiber"),
}

private const val TABLE = "meal_plan"

/**
 * The planned meals, offline first like fasts: every write is applied to the local rows at
 * once and queued. Ids are minted here and the server upserts on them, so there are no
 * temp ids.
 */
class MealPlanRepository(
    private val api: BissbilanzApi,
    private val db: UserDataDatabase,
    private val syncQueue: SyncQueue,
    private val json: Json,
    private val errorReporter: ErrorReporter,
    private val appModeManager: AppModeManager,
) {
    private val queries get() = db.userDataDatabaseQueries

    /** The meals from [from] to [to]; one with a diary entry here reads as logged. */
    fun meals(
        from: String,
        to: String,
    ): Flow<List<PlannedMeal>> =
        combine(
            queries.selectPlannedMealsBetween(from, to).asFlow().mapToList(Dispatchers.IO),
            queries.selectLoggedPlannedMealIds().asFlow().mapToList(Dispatchers.IO),
        ) { rows, logged ->
            val ids = logged.toSet()
            rows.mapNotNull { decode(it.jsonData) }.withLogged(ids)
        }

    suspend fun mealsOnce(
        from: String,
        to: String,
    ): List<PlannedMeal> =
        withContext(Dispatchers.IO) {
            val ids = queries.selectLoggedPlannedMealIds().executeAsList().toSet()
            queries
                .selectPlannedMealsBetween(from, to)
                .executeAsList()
                .mapNotNull { decode(it.jsonData) }
                .withLogged(ids)
        }

    fun meal(id: String): PlannedMeal? = queries.selectPlannedMeal(id).executeAsOneOrNull()?.let { decode(it.jsonData) }

    /** Replaces the cached range with the server's, keeping the meals that still have a change to upload. */
    suspend fun refresh(
        from: String,
        to: String,
    ) {
        if (appModeManager.isLocal) return
        val meals = api.getMealPlan(from, to)
        val pending = pendingIds()
        withContext(Dispatchers.IO) {
            queries.transaction {
                queries
                    .selectPlannedMealsBetween(from, to)
                    .executeAsList()
                    .filterNot { it.id in pending }
                    .forEach { queries.deletePlannedMeal(it.id) }
                meals.filterNot { it.id in pending }.forEach(::cache)
            }
        }
    }

    /** The week of [date] with the one before and after it, which is what the screens show. */
    suspend fun refreshAround(date: String) {
        val monday = LocalDate.parse(weekStart(date))
        refresh(
            monday.minus(DatePeriod(days = 7)).toString(),
            monday.plus(DatePeriod(days = 13)).toString(),
        )
    }

    /** Plans a meal. [body] names one source: a food, a recipe or a quick name. */
    @OptIn(ExperimentalUuidApi::class)
    suspend fun add(body: PlannedMealUpsert): PlannedMeal {
        val resolved =
            body.copy(
                id = body.id ?: Uuid.random().toString(),
                foodId = body.foodId?.let { resolveId(it) },
                recipeId = body.recipeId?.let { resolveId(it) },
                leftoverOfId = body.leftoverOfId?.let { cookOf(it) },
                quickName = body.quickName?.take(NAME_LIMIT),
            )
        val now = Clock.System.now().toString()
        val meal =
            withContext(Dispatchers.IO) {
                val base =
                    PlannedMeal(
                        id = resolved.id!!,
                        date = resolved.date,
                        mealType = resolved.mealType,
                        foodId = null,
                        recipeId = null,
                        servings = resolved.servings ?: 1.0,
                        people = resolved.people ?: 1,
                        cookedServings = resolved.cookedServings,
                        leftoverOfId = resolved.leftoverOfId,
                        quickName = null,
                        quickCalories = null,
                        quickProtein = null,
                        quickCarbs = null,
                        quickFat = null,
                        quickFiber = null,
                        name = "",
                        brand = null,
                        calories = null,
                        protein = null,
                        carbs = null,
                        fat = null,
                        fiber = null,
                        servingSize = null,
                        servingUnit = null,
                        recipeServings = null,
                        imageUrl = null,
                        rating = null,
                        logged = false,
                        createdAt = now,
                        updatedAt = now,
                    )
                base
                    .withSource(
                        resolved.foodId,
                        resolved.recipeId,
                        resolved.quickName,
                        Quick(
                            resolved.quickCalories,
                            resolved.quickProtein,
                            resolved.quickCarbs,
                            resolved.quickFat,
                            resolved.quickFiber,
                        ),
                    ).also(::cache)
            }
        syncQueue.enqueue(SyncOperation.UpsertPlannedMeal(meal.id, json.encodeToString(resolved)))
        return meal
    }

    /**
     * Changes a meal. A new food, recipe or quick name replaces the source it had; another dish
     * is neither leftovers nor cooked ahead unless the change says so, and its leftovers are unlinked.
     */
    suspend fun update(
        id: String,
        update: PlannedMealUpdate,
        cleared: Set<PlannedMealField> = emptySet(),
    ): PlannedMeal? {
        val resolved =
            update.copy(
                foodId = update.foodId?.let { resolveId(it) },
                recipeId = update.recipeId?.let { resolveId(it) },
                leftoverOfId = update.leftoverOfId?.let { cookOf(it) },
                quickName = update.quickName?.take(NAME_LIMIT),
            )
        val result =
            withContext(Dispatchers.IO) {
                val existing = meal(id) ?: return@withContext null
                val otherDish =
                    (resolved.foodId != null && resolved.foodId != existing.foodId) ||
                        (resolved.recipeId != null && resolved.recipeId != existing.recipeId) ||
                        (resolved.quickName != null && (existing.foodId != null || existing.recipeId != null))
                var next =
                    existing.copy(
                        date = resolved.date ?: existing.date,
                        mealType = resolved.mealType ?: existing.mealType,
                        servings = resolved.servings ?: existing.servings,
                        people = resolved.people ?: existing.people,
                        cookedServings =
                            if (PlannedMealField.COOKED_SERVINGS in cleared) {
                                null
                            } else {
                                resolved.cookedServings ?: existing.cookedServings.takeUnless { otherDish }
                            },
                        leftoverOfId =
                            if (PlannedMealField.LEFTOVER_OF_ID in cleared) {
                                null
                            } else {
                                resolved.leftoverOfId ?: existing.leftoverOfId.takeUnless { otherDish }
                            },
                        updatedAt = Clock.System.now().toString(),
                    )
                val newSource = resolved.foodId != null || resolved.recipeId != null || resolved.quickName != null
                val base = Quick.of(if (resolved.foodId != null || resolved.recipeId != null) null else existing)
                val quick =
                    Quick(
                        if (PlannedMealField.QUICK_CALORIES in cleared) null else resolved.quickCalories ?: base.calories,
                        if (PlannedMealField.QUICK_PROTEIN in cleared) null else resolved.quickProtein ?: base.protein,
                        if (PlannedMealField.QUICK_CARBS in cleared) null else resolved.quickCarbs ?: base.carbs,
                        if (PlannedMealField.QUICK_FAT in cleared) null else resolved.quickFat ?: base.fat,
                        if (PlannedMealField.QUICK_FIBER in cleared) null else resolved.quickFiber ?: base.fiber,
                    )
                next =
                    when {
                        newSource -> next.withSource(resolved.foodId, resolved.recipeId, resolved.quickName, quick)
                        existing.quickName != null -> next.withSource(null, null, existing.quickName, quick)
                        else -> next
                    }
                if (otherDish) unlinkLeftovers(id)
                next.also(::cache)
            } ?: return null
        syncQueue.enqueue(SyncOperation.UpdatePlannedMeal(id, json.encodeToString(resolved), cleared.jsonKeys()))
        return result
    }

    suspend fun delete(id: String) {
        withContext(Dispatchers.IO) {
            queries.transaction {
                queries.deletePlannedMeal(id)
                unlinkLeftovers(id)
            }
        }
        // Changes still waiting for this meal are moot, and a parked one would linger.
        syncQueue.removeByAffected(TABLE, id)
        syncQueue.enqueue(SyncOperation.DeletePlannedMeal(id))
    }

    private fun unlinkLeftovers(id: String) {
        queries
            .selectAllPlannedMeals()
            .executeAsList()
            .mapNotNull { decode(it.jsonData) }
            .filter { it.leftoverOfId == id }
            .forEach { cache(it.copy(leftoverOfId = null)) }
    }

    /** A leftover of a leftover belongs to the meal that cooked it. */
    private suspend fun cookOf(id: String): String = withContext(Dispatchers.IO) { meal(id)?.leftoverOfId ?: id }

    /** Fills the empty slots of the week of [to] with the meals of the week of [from]. */
    @OptIn(ExperimentalUuidApi::class)
    suspend fun copyWeek(
        from: String,
        to: String,
    ): Int {
        val source = weekStart(from)
        val target = weekStart(to)
        val meals = (mealsOnce(source, weekEnd(source)) + mealsOnce(target, weekEnd(target))).distinctBy { it.id }
        val drafts = copyWeek(meals.map { it.toPlan() }, from, to, meals.map { Uuid.random().toString() })
        addDrafts(drafts)
        return drafts.size
    }

    suspend fun addDrafts(drafts: List<PlanMealDraft>) {
        // A leftover must follow the meal that cooked it, which the server has to know by then.
        drafts.sortedBy { it.leftoverOfId != null }.forEach { add(it.toUpsert()) }
    }

    private fun weekEnd(start: String): String = LocalDate.parse(start).plus(6, DateTimeUnit.DAY).toString()

    private fun PlanMealDraft.toUpsert() =
        PlannedMealUpsert(
            id = id,
            date = date,
            mealType = mealType,
            foodId = foodId,
            recipeId = recipeId,
            servings = servings,
            people = people,
            cookedServings = cookedServings,
            leftoverOfId = leftoverOfId,
            quickName = quickName,
            quickCalories = quickCalories,
            quickProtein = quickProtein,
            quickCarbs = quickCarbs,
            quickFat = quickFat,
            quickFiber = quickFiber,
        )

    private class Quick(
        val calories: Double?,
        val protein: Double?,
        val carbs: Double?,
        val fat: Double?,
        val fiber: Double?,
    ) {
        companion object {
            fun of(meal: PlannedMeal?) = Quick(meal?.quickCalories, meal?.quickProtein, meal?.quickCarbs, meal?.quickFat, meal?.quickFiber)
        }
    }

    /** The source fields of the response shape, filled from the food or recipe on this device. */
    private fun PlannedMeal.withSource(
        foodId: String?,
        recipeId: String?,
        quickName: String?,
        quick: Quick,
    ): PlannedMeal {
        val empty =
            copy(
                foodId = foodId,
                recipeId = recipeId,
                quickName = null,
                quickCalories = null,
                quickProtein = null,
                quickCarbs = null,
                quickFat = null,
                quickFiber = null,
                brand = null,
                calories = null,
                protein = null,
                carbs = null,
                fat = null,
                fiber = null,
                servingSize = null,
                servingUnit = null,
                recipeServings = null,
                imageUrl = null,
                rating = null,
            )
        val food = foodId?.let { id -> queries.selectFoodById(id).executeAsOneOrNull()?.let { json.decodeOrNull<Food>(it.jsonData) } }
        val recipe =
            recipeId?.let { id -> queries.selectRecipeById(id).executeAsOneOrNull()?.let { json.decodeOrNull<Recipe>(it.jsonData) } }
        return when {
            food != null -> {
                empty.copy(
                    name = food.name,
                    brand = food.brand,
                    calories = food.calories,
                    protein = food.protein,
                    carbs = food.carbs,
                    fat = food.fat,
                    fiber = food.fiber,
                    servingSize = food.servingSize,
                    servingUnit = ServingUnit.decode(food.servingUnit.value),
                    imageUrl = food.imageUrl,
                    rating = food.rating,
                )
            }

            recipe != null -> {
                empty.copy(
                    name = recipe.name,
                    calories = recipe.calories,
                    protein = recipe.protein,
                    carbs = recipe.carbs,
                    fat = recipe.fat,
                    fiber = recipe.fiber,
                    recipeServings = recipe.totalServings,
                    imageUrl = recipe.imageUrl,
                    rating = recipe.rating,
                )
            }

            quickName != null -> {
                empty.copy(
                    name = quickName,
                    quickName = quickName,
                    quickCalories = quick.calories,
                    quickProtein = quick.protein,
                    quickCarbs = quick.carbs,
                    quickFat = quick.fat,
                    quickFiber = quick.fiber,
                    calories = quick.calories,
                    protein = quick.protein,
                    carbs = quick.carbs,
                    fat = quick.fat,
                    fiber = quick.fiber,
                )
            }

            else -> empty
        }
    }

    private suspend fun resolveId(id: String): String = syncQueue.resolveId(id)

    private fun decode(data: String): PlannedMeal? = json.decodeOrNull<PlannedMeal>(data).also { if (it == null) report() }

    private fun report() = errorReporter.captureException(IllegalStateException("Unreadable cached planned meal"))

    private fun List<PlannedMeal>.withLogged(ids: Set<String>): List<PlannedMeal> =
        map { if (!it.logged && it.id in ids) it.copy(logged = true) else it }
            .sortedWith(compareBy<PlannedMeal> { it.date }.thenBy { it.createdAt }.thenBy { it.id })

    private fun cache(meal: PlannedMeal) = queries.insertPlannedMeal(meal.id, meal.date, json.encodeToString(meal))

    private suspend fun pendingIds(): Set<String> =
        syncQueue
            .all()
            .filter { it.operation.affectedTable == TABLE }
            .mapNotNullTo(mutableSetOf()) { it.operation.affectedId }
}
