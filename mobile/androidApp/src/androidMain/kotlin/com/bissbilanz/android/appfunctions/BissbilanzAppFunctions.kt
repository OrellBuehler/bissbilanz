package com.bissbilanz.android.appfunctions

import androidx.appfunctions.AppFunctionAppUnknownException
import androidx.appfunctions.AppFunctionDisabledException
import androidx.appfunctions.AppFunctionElementAlreadyExistsException
import androidx.appfunctions.AppFunctionElementNotFoundException
import androidx.appfunctions.AppFunctionException
import androidx.appfunctions.AppFunctionInvalidArgumentException
import androidx.appfunctions.AppFunctionNotSupportedException
import com.bissbilanz.ErrorReporter
import com.bissbilanz.analytics.adjustGoalsForActivity
import com.bissbilanz.android.fasting.FastingManager
import com.bissbilanz.android.fasting.FastingSession
import com.bissbilanz.android.ui.viewmodels.DEFAULT_WATER_GOAL_ML
import com.bissbilanz.android.ui.viewmodels.MAX_WATER_ML
import com.bissbilanz.model.Entry
import com.bissbilanz.model.EntryCreate
import com.bissbilanz.model.Food
import com.bissbilanz.model.Recipe
import com.bissbilanz.model.WeightCreate
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.GoalsRepository
import com.bissbilanz.repository.PreferencesRepository
import com.bissbilanz.repository.RecipeRepository
import com.bissbilanz.repository.WeightRepository
import com.bissbilanz.util.mealForCurrentTime
import com.bissbilanz.util.normalizeMealType
import com.bissbilanz.util.resolveDefaultMeal
import com.bissbilanz.util.resolvedCalories
import com.bissbilanz.util.resolvedCarbs
import com.bissbilanz.util.resolvedFat
import com.bissbilanz.util.resolvedFiber
import com.bissbilanz.util.resolvedName
import com.bissbilanz.util.resolvedProtein
import com.bissbilanz.util.totalMacros
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withContext
import kotlinx.datetime.DateTimeUnit
import kotlinx.datetime.LocalDate
import kotlinx.datetime.LocalDateTime
import kotlinx.datetime.LocalTime
import kotlinx.datetime.TimeZone
import kotlinx.datetime.minus
import kotlinx.datetime.toInstant
import kotlinx.datetime.toJavaLocalDate
import kotlinx.datetime.toJavaLocalDateTime
import kotlinx.datetime.toLocalDateTime
import kotlinx.datetime.todayIn
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.math.roundToLong
import kotlin.time.Clock
import kotlin.time.Duration.Companion.hours
import kotlin.time.Instant

/**
 * What the App Functions do, apart from the service the platform binds to: every read comes
 * from the local mirror and every write goes through the repositories (and so the sync queue),
 * exactly like a widget or watch log, so it works offline and in Local mode.
 */
class BissbilanzAppFunctions(
    private val entryRepository: EntryRepository,
    private val foodRepository: FoodRepository,
    private val recipeRepository: RecipeRepository,
    private val weightRepository: WeightRepository,
    private val goalsRepository: GoalsRepository,
    private val preferencesRepository: PreferencesRepository,
    private val fastingManager: FastingManager,
    private val errorReporter: ErrorReporter,
    private val enabled: () -> Boolean,
    private val signedIn: suspend () -> Boolean,
    private val clock: Clock = Clock.System,
    private val timeZone: () -> TimeZone = { TimeZone.currentSystemDefault() },
    private val ioDispatcher: CoroutineDispatcher = Dispatchers.IO,
) {
    suspend fun getDailyStatus(): DailyStatus = call { dailyStatus() }

    suspend fun searchFoods(
        query: String?,
        limit: Int?,
    ): FoodSearchResult =
        call {
            val max = (limit ?: 0).let { if (it <= 0) DEFAULT_SEARCH_LIMIT else it.coerceAtMost(MAX_SEARCH_LIMIT) }
            val trimmed = query?.trim().orEmpty()
            val items = if (trimmed.isEmpty()) favoritesAndRecents(max) else matches(trimmed).take(max)
            FoodSearchResult(items.map { it.toFoodItem() })
        }

    suspend fun logFood(
        query: String?,
        itemId: String?,
        servings: Double?,
        mealType: String?,
    ): LogFoodResult =
        call {
            val amount = servings(servings)
            val meal = meal(mealType)
            val id = itemId?.trim().orEmpty()
            val name = query?.trim().orEmpty()
            val item =
                when {
                    id.isNotEmpty() ->
                        byId(id) ?: throw AppFunctionElementNotFoundException(
                            "No food or recipe has the itemId $id. Call searchFoods for current ids.",
                        )
                    name.isNotEmpty() -> {
                        val matches = matches(name)
                        if (matches.isEmpty()) {
                            throw AppFunctionElementNotFoundException(
                                "No food or recipe called \"$name\" in the user's database. " +
                                    "Use quickLogFood with a calorie estimate instead.",
                            )
                        }
                        matches.filter { it.name.equals(name, ignoreCase = true) }.singleOrNull()
                            ?: return@call LogFoodResult(
                                logged = false,
                                entry = null,
                                candidates = matches.take(MAX_CANDIDATES).map { it.toFoodItem() },
                                dailyStatus = null,
                            )
                    }
                    else -> throw AppFunctionInvalidArgumentException("Pass the food's name as query, or an itemId from searchFoods.")
                }
            val date = today().toString()
            val entry =
                when (item) {
                    is Item.OwnFood ->
                        entryRepository.createEntry(
                            EntryCreate(foodId = item.food.id, mealType = meal, servings = amount, date = date),
                            food = item.food,
                        )
                    is Item.OwnRecipe ->
                        entryRepository.createEntry(
                            EntryCreate(recipeId = item.recipe.id, mealType = meal, servings = amount, date = date),
                            recipe = item.recipe,
                        )
                }
            LogFoodResult(logged = true, entry = entry.toDiaryEntry(), candidates = emptyList(), dailyStatus = dailyStatus())
        }

    suspend fun quickLogFood(
        name: String,
        calories: Double,
        protein: Double?,
        carbs: Double?,
        fat: Double?,
        fiber: Double?,
        mealType: String?,
    ): QuickLogResult =
        call {
            val trimmed = name.trim()
            if (trimmed.isEmpty() || trimmed.length > MAX_NAME_LENGTH) {
                throw AppFunctionInvalidArgumentException("name must be 1 to $MAX_NAME_LENGTH characters.")
            }
            if (!calories.isFinite() || calories <= 0.0 || calories > MAX_QUICK_CALORIES) {
                throw AppFunctionInvalidArgumentException("calories must be more than 0 and at most $MAX_QUICK_CALORIES kcal.")
            }
            val macros = mapOf("protein" to protein, "carbs" to carbs, "fat" to fat, "fiber" to fiber)
            macros.forEach { (field, grams) ->
                if (grams != null && (!grams.isFinite() || grams < 0.0 || grams > MAX_QUICK_GRAMS)) {
                    throw AppFunctionInvalidArgumentException("$field must be between 0 and $MAX_QUICK_GRAMS grams.")
                }
            }
            val entry =
                entryRepository.createEntry(
                    EntryCreate(
                        mealType = meal(mealType),
                        servings = 1.0,
                        date = today().toString(),
                        quickName = trimmed,
                        quickCalories = calories,
                        quickProtein = protein,
                        quickCarbs = carbs,
                        quickFat = fat,
                        quickFiber = fiber,
                    ),
                )
            QuickLogResult(entry = entry.toDiaryEntry(), dailyStatus = dailyStatus())
        }

    suspend fun logWater(amountMl: Int): WaterResult =
        call {
            if (amountMl == 0 || abs(amountMl) > MAX_WATER_ML) {
                throw AppFunctionInvalidArgumentException("amountMl must not be 0 and at most $MAX_WATER_ML in either direction.")
            }
            val day = today()
            val date = day.toString()
            val current = entryRepository.localDayProperties(date)?.waterMl ?: 0
            val total = (current + amountMl).coerceIn(0, MAX_WATER_ML)
            entryRepository.setDayProperties(date, waterMl = total)
            WaterResult(date = day.toJavaLocalDate(), changeMl = total - current, waterMl = total, waterGoalMl = waterGoal())
        }

    suspend fun logWeight(weightKg: Double): WeightResult =
        call {
            if (!weightKg.isFinite() || weightKg <= 0.0 || weightKg > MAX_WEIGHT_KG) {
                throw AppFunctionInvalidArgumentException("weightKg must be more than 0 and at most $MAX_WEIGHT_KG.")
            }
            val entry = weightRepository.createEntry(WeightCreate(weightKg = weightKg, entryDate = today().toString()))
            WeightResult(id = entry.id, date = LocalDate.parse(entry.entryDate).toJavaLocalDate(), weightKg = entry.weightKg)
        }

    suspend fun startFast(
        targetHours: Int?,
        startedAt: LocalTime?,
    ): FastStatus =
        call {
            val target = targetHours ?: DEFAULT_FAST_HOURS
            if (target !in 1..MAX_FAST_HOURS) {
                throw AppFunctionInvalidArgumentException("targetHours must be between 1 and $MAX_FAST_HOURS.")
            }
            fastingManager.session.value?.let {
                throw AppFunctionElementAlreadyExistsException(
                    "A fast is already running since ${local(it.startedAt)}. End it with endFast before starting another.",
                )
            }
            fastingManager.start(target, startedAt?.let(::mostRecent) ?: clock.now())
            val session = fastingManager.session.value ?: throw IllegalStateException("The fast did not start")
            fastStatus(session)
        }

    suspend fun endFast(): FastStatus =
        call {
            val current = fastingManager.session.value ?: throw AppFunctionElementNotFoundException("No fast is running.")
            fastingManager.stop()
            val ended =
                fastingManager.history.value.firstOrNull { it.id == current.id }
                    ?: current.copy(endedAtEpochMs = clock.now().toEpochMilliseconds())
            fastStatus(ended)
        }

    /**
     * Runs [block] on [ioDispatcher] and throws its failure back here. An [AppFunctionException]
     * must not cross the dispatcher switch itself: coroutines' stack-trace recovery reflects on
     * it, and it names a class of the optional App Functions extension library (where that is
     * missing, as on the JVM, the reflection fails and the call never completes).
     */
    private suspend fun <T> call(block: suspend () -> T): T {
        val outcome =
            withContext(ioDispatcher) {
                try {
                    if (!enabled()) {
                        throw AppFunctionDisabledException("The user switched off assistant access in Bissbilanz's settings.")
                    }
                    if (!signedIn()) {
                        throw AppFunctionNotSupportedException(
                            "Bissbilanz has no diary yet: the user has to open the app and sign in or start without an account first.",
                        )
                    }
                    Result.success(block())
                } catch (e: Exception) {
                    if (e is CancellationException) throw e
                    Result.failure(e)
                }
            }
        return outcome.getOrElse { e ->
            if (e is AppFunctionException) throw e
            errorReporter.captureException(e)
            throw AppFunctionAppUnknownException("Bissbilanz could not complete the request.")
        }
    }

    private fun today(): LocalDate = clock.todayIn(timeZone())

    private suspend fun dailyStatus(): DailyStatus {
        val day = today()
        val date = day.toString()
        val entries = entryRepository.entriesByDateOnce(date)
        val rawGoals = goalsRepository.goalsOnce()
        val dayProperties = entryRepository.localDayProperties(date)
        val prefs = preferencesRepository.preferences().first()
        val adjusted =
            adjustGoalsForActivity(
                rawGoals,
                dayProperties?.activityCalories,
                enabled = prefs?.activityGoalAdjustment ?: false,
                creditPercent = prefs?.activityCreditPercent ?: 100,
            )
        val goals = adjusted?.goals ?: rawGoals
        val totals = entries.totalMacros()
        val eaten = totals.calories.roundToInt()
        val calorieGoal = goals?.calorieGoal?.roundToInt()
        return DailyStatus(
            date = day.toJavaLocalDate(),
            caloriesEaten = eaten,
            calorieGoal = calorieGoal,
            caloriesRemaining = calorieGoal?.minus(eaten),
            activityBonusCalories = adjusted?.activityBonus ?: 0,
            protein = MacroStatus(totals.protein.oneDecimal(), goals?.proteinGoal?.oneDecimal()),
            carbs = MacroStatus(totals.carbs.oneDecimal(), goals?.carbGoal?.oneDecimal()),
            fat = MacroStatus(totals.fat.oneDecimal(), goals?.fatGoal?.oneDecimal()),
            fiber = MacroStatus(totals.fiber.oneDecimal(), goals?.fiberGoal?.oneDecimal()),
            waterMl = dayProperties?.waterMl ?: 0,
            waterGoalMl = prefs?.waterGoalMl ?: DEFAULT_WATER_GOAL_ML,
            entries = entries.map { it.toDiaryEntry() },
            runningFast = fastingManager.session.value?.let(::fastStatus),
        )
    }

    private suspend fun waterGoal(): Int = preferencesRepository.preferences().first()?.waterGoalMl ?: DEFAULT_WATER_GOAL_ML

    private fun servings(value: Double?): Double {
        val servings = value ?: 1.0
        if (!servings.isFinite() || servings <= 0.0 || servings > MAX_SERVINGS) {
            throw AppFunctionInvalidArgumentException(
                "servings must be more than 0 and at most $MAX_SERVINGS. It counts servings of the item's own serving size, not grams.",
            )
        }
        return servings
    }

    /** Blank means the meal the user's favourite-meal timeframes, or else the time of day, pick, as for an Assistant log. */
    private suspend fun meal(value: String?): String {
        val trimmed = value?.trim().orEmpty()
        if (trimmed.length > MAX_MEAL_LENGTH) {
            throw AppFunctionInvalidArgumentException("mealType must be at most $MAX_MEAL_LENGTH characters.")
        }
        if (trimmed.isNotEmpty()) return normalizeMealType(trimmed)
        val prefs = preferencesRepository.preferences().first()
        return normalizeMealType(resolveDefaultMeal(prefs) ?: mealForCurrentTime(clock.now().toLocalDateTime(timeZone()).hour))
    }

    private fun byId(id: String): Item? =
        foodRepository.getFoodCached(id)?.let(Item::OwnFood)
            ?: recipeRepository.getRecipeCached(id)?.let(Item::OwnRecipe)

    /** Exact names first, then names starting with [query], then the rest; favourites first within each. */
    private suspend fun matches(query: String): List<Item> {
        val foods = foodRepository.searchFoodsCached(query).map(Item::OwnFood)
        val recipes = recipeRepository.searchRecipes(query).map(Item::OwnRecipe)
        return (foods + recipes).sortedWith(
            compareBy<Item> {
                when {
                    it.name.equals(query, ignoreCase = true) -> 0
                    it.name.startsWith(query, ignoreCase = true) -> 1
                    it.name.contains(query, ignoreCase = true) -> 2
                    else -> 3
                }
            }.thenByDescending { it.isFavorite },
        )
    }

    private suspend fun favoritesAndRecents(max: Int): List<Item> {
        val favoriteFoods = foodRepository.favorites().first().map(Item::OwnFood)
        val favoriteRecipes =
            recipeRepository
                .allRecipes()
                .first()
                .filter { it.isFavorite }
                .map(Item::OwnRecipe)
        val recent = foodRepository.localRecentFoods(max).map(Item::OwnFood)
        return (favoriteFoods + favoriteRecipes + recent).distinctBy { it.id }.take(max)
    }

    /** The most recent past moment at [time]: today, or yesterday when today's is still ahead. */
    private fun mostRecent(time: LocalTime): Instant {
        val zone = timeZone()
        val now = clock.now()
        val today = now.toLocalDateTime(zone).date
        val candidate = LocalDateTime(today, time).toInstant(zone)
        return if (candidate <= now) candidate else LocalDateTime(today.minus(1, DateTimeUnit.DAY), time).toInstant(zone)
    }

    private fun fastStatus(session: FastingSession): FastStatus {
        val end = session.endedAt ?: clock.now()
        val elapsed = end - session.startedAt
        return FastStatus(
            id = session.id,
            startedAt = local(session.startedAt),
            targetHours = session.targetHours,
            targetReachedAt = local(session.targetEnd),
            elapsedMinutes = elapsed.inWholeMinutes.toInt().coerceAtLeast(0),
            endedAt = session.endedAt?.let(::local),
            reachedTarget = elapsed >= session.targetHours.hours,
        )
    }

    private fun local(instant: Instant): java.time.LocalDateTime = instant.toLocalDateTime(timeZone()).toJavaLocalDateTime()

    private sealed interface Item {
        val id: String
        val name: String
        val isFavorite: Boolean

        fun toFoodItem(): FoodItem

        data class OwnFood(
            val food: Food,
        ) : Item {
            override val id get() = food.id
            override val name get() = food.name
            override val isFavorite get() = food.isFavorite

            override fun toFoodItem() =
                FoodItem(
                    itemId = food.id,
                    type = "food",
                    name = food.name,
                    brand = food.brand,
                    serving = "${number(food.servingSize)} ${food.servingUnit.value}",
                    calories = food.calories.roundToInt(),
                    proteinGrams = food.protein.oneDecimal(),
                    carbsGrams = food.carbs.oneDecimal(),
                    fatGrams = food.fat.oneDecimal(),
                    fiberGrams = food.fiber.oneDecimal(),
                    isFavorite = food.isFavorite,
                )
        }

        data class OwnRecipe(
            val recipe: Recipe,
        ) : Item {
            override val id get() = recipe.id
            override val name get() = recipe.name
            override val isFavorite get() = recipe.isFavorite

            override fun toFoodItem(): FoodItem {
                val servings = "1 of ${number(recipe.totalServings)} servings"
                val grams = recipe.cookedWeight?.takeIf { recipe.totalServings > 0.0 }?.let { it / recipe.totalServings }
                return FoodItem(
                    itemId = recipe.id,
                    type = "recipe",
                    name = recipe.name,
                    brand = null,
                    serving = grams?.let { "$servings (${number(it)} g)" } ?: servings,
                    calories = recipe.calories.roundToInt(),
                    proteinGrams = recipe.protein.oneDecimal(),
                    carbsGrams = recipe.carbs.oneDecimal(),
                    fatGrams = recipe.fat.oneDecimal(),
                    fiberGrams = recipe.fiber.oneDecimal(),
                    isFavorite = recipe.isFavorite,
                )
            }
        }
    }

    companion object {
        const val DEFAULT_SEARCH_LIMIT = 10
        const val MAX_SEARCH_LIMIT = 25
        const val MAX_CANDIDATES = 10
        const val MAX_SERVINGS = 1000.0
        const val MAX_NAME_LENGTH = 200
        const val MAX_MEAL_LENGTH = 50
        const val MAX_QUICK_CALORIES = 10000.0
        const val MAX_QUICK_GRAMS = 1000.0
        const val MAX_WEIGHT_KG = 500.0
        const val DEFAULT_FAST_HOURS = 16
        const val MAX_FAST_HOURS = 168
    }
}

private fun Entry.toDiaryEntry() =
    DiaryEntry(
        id = id,
        mealType = normalizeMealType(mealType),
        name = resolvedName(),
        servings = servings,
        calories = resolvedCalories().roundToInt(),
        proteinGrams = resolvedProtein().oneDecimal(),
        carbsGrams = resolvedCarbs().oneDecimal(),
        fatGrams = resolvedFat().oneDecimal(),
        fiberGrams = resolvedFiber().oneDecimal(),
    )

private fun Double.oneDecimal(): Double = (this * 10).roundToLong() / 10.0

private fun number(value: Double): String =
    if (value ==
        value.roundToLong().toDouble()
    ) {
        value.roundToLong().toString()
    } else {
        value.oneDecimal().toString()
    }
