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
import com.bissbilanz.android.wear.watchMealTypes
import com.bissbilanz.api.generated.model.DayProperties
import com.bissbilanz.model.Entry
import com.bissbilanz.model.EntryCreate
import com.bissbilanz.model.Food
import com.bissbilanz.model.Preferences
import com.bissbilanz.model.Recipe
import com.bissbilanz.model.WeightCreate
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.GoalsRepository
import com.bissbilanz.repository.PreferencesRepository
import com.bissbilanz.repository.RecipeRepository
import com.bissbilanz.repository.WeightRepository
import com.bissbilanz.util.mealForCurrentTime
import com.bissbilanz.util.mealTypes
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
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.datetime.DateTimeUnit
import kotlinx.datetime.LocalDate
import kotlinx.datetime.LocalDateTime
import kotlinx.datetime.LocalTime
import kotlinx.datetime.TimeZone
import kotlinx.datetime.minus
import kotlinx.datetime.toInstant
import kotlinx.datetime.toJavaLocalDate
import kotlinx.datetime.toLocalDateTime
import kotlinx.datetime.todayIn
import java.io.IOException
import kotlin.math.roundToInt
import kotlin.math.roundToLong
import kotlin.time.Clock
import kotlin.time.Duration
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.seconds
import kotlin.time.Instant
import kotlin.time.toJavaInstant

/**
 * What the App Functions do, apart from the service the platform binds to: reads come from the
 * local mirror (refreshed from the server first, within [refreshTimeout], when signed in) and
 * every write goes through the repositories and so the sync queue, exactly like a widget or watch
 * log, so it works offline and in Local mode.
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
    private val onDayPropertiesChanged: (date: String) -> Unit = {},
    private val clock: Clock = Clock.System,
    private val timeZone: () -> TimeZone = { TimeZone.currentSystemDefault() },
    private val ioDispatcher: CoroutineDispatcher = Dispatchers.IO,
    private val refreshTimeout: Duration = REFRESH_TIMEOUT,
) {
    private val waterLock = Mutex()

    suspend fun getDailyStatus(): DailyStatus = call { dailyStatus() }

    suspend fun searchFoods(
        query: String?,
        limit: Int?,
    ): FoodSearchResult =
        call {
            val max = (limit ?: 0).let { if (it <= 0) DEFAULT_SEARCH_LIMIT else it.coerceAtMost(MAX_SEARCH_LIMIT) }
            val trimmed = query?.trim().orEmpty()
            val items =
                if (trimmed.isEmpty()) {
                    favoritesAndRecents(max)
                } else {
                    (named(trimmed) + matches(trimmed)).distinctBy { it.id }.take(max)
                }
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
                            "No food or recipe has the itemId $id. Search again for current ids.",
                        )
                    name.isNotEmpty() -> {
                        // The exact names come from their own query: the search below stops at 50 rows.
                        val exact = named(name)
                        exact.singleOrNull() ?: run {
                            val candidates = (exact + matches(name)).distinctBy { it.id }
                            if (candidates.isEmpty()) {
                                throw AppFunctionElementNotFoundException(
                                    "No food or recipe called \"$name\" in the user's database. " +
                                        "Search with fewer or other words, or ask the user which food they mean.",
                                )
                            }
                            return@call LogFoodResult(
                                logged = false,
                                entry = null,
                                candidates = candidates.take(MAX_CANDIDATES).map { it.toFoodItem() },
                                dailyStatus = null,
                            )
                        }
                    }
                    else -> throw AppFunctionInvalidArgumentException("Pass the food's name as query, or an itemId from a search.")
                }
            val date = today().toString()
            val entry =
                write {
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
            val create =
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
                )
            val entry = write { entryRepository.createEntry(create) }
            QuickLogResult(entry = entry.toDiaryEntry(), dailyStatus = dailyStatus())
        }

    suspend fun logWater(amountMl: Int): WaterResult =
        call {
            if (amountMl == 0 || amountMl !in -MAX_WATER_ML..MAX_WATER_ML) {
                throw AppFunctionInvalidArgumentException("amountMl must not be 0 and at most $MAX_WATER_ML in either direction.")
            }
            val day = today()
            val date = day.toString()
            // The day's water is stored as a total: adding to a stale copy would overwrite what
            // another device or the web added since, so the server's copy is read first.
            val (before, total) =
                waterLock.withLock {
                    val before = freshDayProperties(date)?.waterMl ?: 0
                    val total = (before + amountMl).coerceIn(0, MAX_WATER_ML)
                    write { entryRepository.setDayProperties(date, waterMl = total) }
                    before to total
                }
            onDayPropertiesChanged(date)
            WaterResult(date = day.toJavaLocalDate(), changeMl = total - before, waterMl = total, waterGoalMl = waterGoal())
        }

    suspend fun logWeight(weightKg: Double): WeightResult =
        call {
            if (!weightKg.isFinite() || weightKg <= 0.0 || weightKg > MAX_WEIGHT_KG) {
                throw AppFunctionInvalidArgumentException("weightKg must be more than 0 and at most $MAX_WEIGHT_KG.")
            }
            val entry = write { weightRepository.createEntry(WeightCreate(weightKg = weightKg, entryDate = today().toString())) }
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
                    "A fast is already running since ${it.startedAt.toLocalDateTime(timeZone())}. End it before starting another.",
                )
            }
            val start = startedAt?.let(::startOf) ?: clock.now()
            write { fastingManager.start(target, start) }
            val session = fastingManager.session.value ?: throw IllegalStateException("The fast did not start")
            fastStatus(session)
        }

    suspend fun endFast(): FastStatus =
        call {
            val current = fastingManager.session.value ?: throw AppFunctionElementNotFoundException("No fast is running.")
            write { fastingManager.stop() }
            onDayPropertiesChanged(today().toString())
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

    /**
     * A write finishes once begun: cancelled between caching the row and queueing its upload (the
     * assistant gave up, the system unbound the service), the row would be dropped by the next refresh.
     */
    private suspend fun <T> write(block: suspend () -> T): T = withContext(NonCancellable) { block() }

    private fun today(): LocalDate = clock.todayIn(timeZone())

    private suspend fun dailyStatus(): DailyStatus {
        val day = today()
        val date = day.toString()
        val upToDate = refreshToday(date)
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
            mealTypes = knownMeals(prefs),
            upToDate = upToDate,
        )
    }

    /**
     * Signed in, the day's entries and details as the server has them now (the web, the server's
     * tools or another device may have logged since this phone last synced), within [refreshTimeout].
     * False when that failed or took too long; the mirror answers then. In Local mode a no-op.
     */
    private suspend fun refreshToday(date: String): Boolean =
        withTimeoutOrNull(refreshTimeout) {
            coroutineScope {
                launch { entryRepository.getDayProperties(date) }
                try {
                    entryRepository.refreshWithoutViewing(date)
                    true
                } catch (e: Exception) {
                    if (e is CancellationException) throw e
                    if (generateSequence<Throwable>(e) { it.cause }.any { it is IOException }) {
                        errorReporter.addBreadcrumb("App Function read today offline: ${e.message.orEmpty().take(120)}", CATEGORY)
                    } else {
                        errorReporter.captureException(e)
                    }
                    false
                }
            }
        } ?: false

    /**
     * The day's details as the server has them (a change of this phone still waiting to upload
     * wins, see [EntryRepository.getDayProperties]), or the mirror when that takes too long.
     */
    private suspend fun freshDayProperties(date: String): DayProperties? {
        var fresh: DayProperties? = null
        val answered = withTimeoutOrNull(refreshTimeout) { fresh = entryRepository.getDayProperties(date) } != null
        return if (answered) fresh else entryRepository.localDayProperties(date)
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

    /**
     * One of the user's meals in its stored spelling: the four defaults (also by their German
     * names) or a meal type the user has, matched ignoring case. Blank means the meal the user's
     * favourite-meal timeframes, or else the time of day, pick, as for an Assistant log, unless
     * the user chooses the meal for every log.
     */
    private suspend fun meal(value: String?): String {
        val trimmed = value?.trim().orEmpty()
        if (trimmed.length > MAX_MEAL_LENGTH) {
            throw AppFunctionInvalidArgumentException("mealType must be at most $MAX_MEAL_LENGTH characters.")
        }
        val prefs = preferencesRepository.preferences().first()
        if (trimmed.isEmpty()) {
            if (prefs?.favoriteMealAssignmentMode == ASK_MEAL) {
                throw AppFunctionInvalidArgumentException(
                    "The user picks the meal for every log: ask which meal and pass mealType, one of ${knownMeals(prefs).joinToString()}.",
                )
            }
            return normalizeMealType(resolveDefaultMeal(prefs) ?: mealForCurrentTime(clock.now().toLocalDateTime(timeZone()).hour))
        }
        normalizeMealType(trimmed).takeIf { it in mealTypes }?.let { return it }
        val folded = trimmed.lowercase()
        GERMAN_MEALS[folded]?.let { return it }
        val known = knownMeals(prefs)
        return known.firstOrNull { it.lowercase() == folded }
            ?: throw AppFunctionInvalidArgumentException(
                "\"$trimmed\" is not one of the user's meals. Pass one of: ${known.joinToString()}.",
            )
    }

    /** The defaults, then the user's own meal types: logged in the last [MEAL_HISTORY_DAYS] days, in timeframes or the meal order. */
    private suspend fun knownMeals(prefs: Preferences?): List<String> {
        val since = today().minus(MEAL_HISTORY_DAYS, DateTimeUnit.DAY).toString()
        val custom =
            entryRepository.mealTypesSince(since) +
                prefs?.favoriteMealTimeframes.orEmpty().map { it.mealType } +
                prefs?.mealOrder.orEmpty()
        return watchMealTypes(custom.map { it.trim() }.filter { it.isNotEmpty() })
    }

    private suspend fun byId(id: String): Item? =
        foodRepository.getFoodCached(foodRepository.resolveId(id))?.let(Item::OwnFood)
            ?: recipeRepository.getRecipeCached(recipeRepository.resolveId(id))?.let(Item::OwnRecipe)

    /** Every food and recipe named exactly [name], ignoring case; favourites first. */
    private suspend fun named(name: String): List<Item> =
        (
            foodRepository.foodsNamedCached(name).map(Item::OwnFood) +
                recipeRepository.recipesNamedCached(name).map(Item::OwnRecipe)
        ).sortedByDescending { it.isFavorite }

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

    /**
     * When a fast that began at [time] started: today, or yesterday when today's [time] is more
     * than [FUTURE_START_WINDOW] ahead ("20:00" said at 07:00 means last night). A time just ahead
     * is a mistake, not last night: refused rather than turned into a fast of nearly a day.
     */
    private fun startOf(time: LocalTime): Instant {
        val zone = timeZone()
        val now = clock.now()
        val today = now.toLocalDateTime(zone).date
        val candidate = LocalDateTime(today, time).toInstant(zone)
        if (candidate <= now) return candidate
        if (candidate - now <= FUTURE_START_WINDOW) {
            throw AppFunctionInvalidArgumentException(
                "startedAt $time is still ahead today. A fast starts now or earlier: leave startedAt out to start it now.",
            )
        }
        return LocalDateTime(today.minus(1, DateTimeUnit.DAY), time).toInstant(zone)
    }

    private fun fastStatus(session: FastingSession): FastStatus {
        val end = session.endedAt ?: clock.now()
        val elapsed = end - session.startedAt
        return FastStatus(
            id = session.id,
            startedAt = session.startedAt.toJavaInstant(),
            targetHours = session.targetHours,
            targetReachedAt = session.targetEnd.toJavaInstant(),
            elapsedMinutes = elapsed.inWholeMinutes.toInt().coerceAtLeast(0),
            endedAt = session.endedAt?.toJavaInstant(),
            reachedTarget = elapsed >= session.targetHours.hours,
        )
    }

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
                    name = food.name.take(MAX_NAME_LENGTH),
                    brand = food.brand?.take(MAX_NAME_LENGTH),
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
                    name = recipe.name.take(MAX_NAME_LENGTH),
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

        /** Also the cap on names handed to the assistant: an imported package's names are untrusted text. */
        const val MAX_NAME_LENGTH = 200
        const val MAX_MEAL_LENGTH = 50
        const val MAX_QUICK_CALORIES = 10000.0
        const val MAX_QUICK_GRAMS = 1000.0
        const val MAX_WEIGHT_KG = 500.0
        const val DEFAULT_FAST_HOURS = 16
        const val MAX_FAST_HOURS = 168
        const val MEAL_HISTORY_DAYS = 90
        val REFRESH_TIMEOUT = 3.seconds
        val FUTURE_START_WINDOW = 3.hours
        private const val ASK_MEAL = "ask_meal"
        private const val CATEGORY = "app-functions"

        /** The app's German meal names, which a German-speaking assistant may pass on. */
        private val GERMAN_MEALS =
            mapOf(
                "frühstück" to "Breakfast",
                "mittagessen" to "Lunch",
                "abendessen" to "Dinner",
                "zwischenmahlzeit" to "Snacks",
            )
    }
}

private fun Entry.toDiaryEntry() =
    DiaryEntry(
        id = id,
        mealType = normalizeMealType(mealType),
        name = resolvedName().take(BissbilanzAppFunctions.MAX_NAME_LENGTH),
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
