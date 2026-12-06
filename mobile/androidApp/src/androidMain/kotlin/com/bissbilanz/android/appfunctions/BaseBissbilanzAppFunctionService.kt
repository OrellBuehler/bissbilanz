package com.bissbilanz.android.appfunctions

import androidx.annotation.RequiresApi
import androidx.appfunctions.AppFunctionDeclaration
import androidx.appfunctions.AppFunctionService
import androidx.appfunctions.AppFunctionServiceEntryPoint
import kotlinx.datetime.toKotlinLocalTime
import org.koin.android.ext.android.inject
import java.time.LocalTime

/**
 * The functions system assistants on Android 16+ can call (App Functions). KSP generates the
 * concrete `BissbilanzAppFunctionService` the manifest declares, and the XML the platform
 * indexes; the KDoc below is what the assistant reads. The work happens in [BissbilanzAppFunctions].
 * Every function is declared disabled: [AppFunctionsAccess] enables them once the user has a diary
 * (signed in or Local mode) and the setting is on, and disables them again on sign-out.
 */
@RequiresApi(36)
@AppFunctionServiceEntryPoint(
    serviceName = "BissbilanzAppFunctionService",
    appFunctionXmlFileName = "bissbilanz_app_functions",
)
abstract class BaseBissbilanzAppFunctionService : AppFunctionService() {
    private val functions: BissbilanzAppFunctions by inject()

    /**
     * Reads today's food diary in Bissbilanz: calories eaten, the calorie goal and what is left,
     * protein, carbs, fat and fiber against their goals, water, every entry with its meal, the
     * fast in progress and the user's meal types. Read-only. Answers questions such as "how many
     * calories do I have left?". The goal already includes the day's activity bonus when the user
     * turned that on. Offline, it shows what this phone last synced.
     *
     * @return Today's diary against the user's goals.
     */
    @AppFunctionDeclaration(isEnabled = false, isDescribedByKDoc = true)
    suspend fun getDailyStatus(): DailyStatus = functions.getDailyStatus()

    /**
     * Searches the user's own foods and recipes in Bissbilanz by name, brand or label. Read-only.
     * With an empty query it lists the user's favourites, then recently logged foods. Each item
     * carries its itemId and its nutrition per serving.
     *
     * @param query Words to look for, for example "oat milk". Leave empty for favourites and recent foods.
     * @param limit How many items to return, 10 when omitted, at most 25.
     * @return The matches, best first, with nutrition per serving.
     */
    @AppFunctionDeclaration(isEnabled = false, isDescribedByKDoc = true)
    suspend fun searchFoods(
        query: String? = null,
        limit: Int? = null,
    ): FoodSearchResult = functions.searchFoods(query, limit)

    /**
     * Logs a food or recipe from the user's own Bissbilanz database to today's diary, by its
     * itemId or by its name. A name is only logged when exactly one food or recipe has that name
     * (ignoring case); otherwise nothing is written and the result lists the closest matches.
     *
     * @param query The food's or recipe's name, for example "Banana". Ignored when itemId is given.
     * @param itemId The itemId of a food or recipe, as found by a search.
     * @param servings Number of servings of the item's own serving size, not grams. 1 when omitted.
     * @param mealType Breakfast, Lunch, Dinner, Snacks or one of the user's own meal types (any case). When omitted, the user's meal times or the time of day pick it, unless the user chooses the meal for every log; then it is required.
     * @return Whether an entry was written, the entry and today's updated diary, or the candidates to choose from.
     */
    @AppFunctionDeclaration(isEnabled = false, isDescribedByKDoc = true)
    suspend fun logFood(
        query: String? = null,
        itemId: String? = null,
        servings: Double? = null,
        mealType: String? = null,
    ): LogFoodResult = functions.logFood(query, itemId, servings, mealType)

    /**
     * Logs a one-off quick entry, a name with an estimated calorie count and optional macros, to
     * today's diary in Bissbilanz. Meant for meals that are not in the user's database, such as
     * a restaurant dish.
     *
     * @param name What was eaten, for example "Pad thai from the takeaway". At most 200 characters.
     * @param calories Kilocalories of the whole portion, more than 0.
     * @param protein Protein of the whole portion in grams.
     * @param carbs Carbohydrates of the whole portion in grams.
     * @param fat Fat of the whole portion in grams.
     * @param fiber Fiber of the whole portion in grams.
     * @param mealType Breakfast, Lunch, Dinner, Snacks or one of the user's own meal types (any case). When omitted, the user's meal times or the time of day pick it, unless the user chooses the meal for every log; then it is required.
     * @return The entry and today's updated diary.
     */
    @AppFunctionDeclaration(isEnabled = false, isDescribedByKDoc = true)
    suspend fun quickLogFood(
        name: String,
        calories: Double,
        protein: Double? = null,
        carbs: Double? = null,
        fat: Double? = null,
        fiber: Double? = null,
        mealType: String? = null,
    ): QuickLogResult = functions.quickLogFood(name, calories, protein, carbs, fat, fiber, mealType)

    /**
     * Adds water the user drank today in Bissbilanz. A negative amount removes water, for
     * example to correct a mistake. The day's total stays between 0 and 20000 ml.
     *
     * @param amountMl Millilitres to add, for example 250 for a glass; negative to remove.
     * @return Today's water total and goal.
     */
    @AppFunctionDeclaration(isEnabled = false, isDescribedByKDoc = true)
    suspend fun logWater(amountMl: Int): WaterResult = functions.logWater(amountMl)

    /**
     * Records the user's body weight for today in Bissbilanz.
     *
     * @param weightKg The weight in kilograms, for example 72.4. Convert pounds first (1 lb = 0.4536 kg).
     * @return The weight entry that was written.
     */
    @AppFunctionDeclaration(isEnabled = false, isDescribedByKDoc = true)
    suspend fun logWeight(weightKg: Double): WeightResult = functions.logWeight(weightKg)

    /**
     * Starts a fast in Bissbilanz, which tracks it until it is ended (with a timer notification
     * when the user allows notifications). Fails when a fast is already running.
     *
     * @param targetHours The fasting target in hours, 1 to 168. 16 when omitted.
     * @param startedAt The local time the fast began, for a fast that started earlier, for example 20:00 last night. Today's time when it has passed, otherwise yesterday's; a time less than 3 hours ahead is refused. Now when omitted.
     * @return The running fast.
     */
    @AppFunctionDeclaration(isEnabled = false, isDescribedByKDoc = true)
    suspend fun startFast(
        targetHours: Int? = null,
        startedAt: LocalTime? = null,
    ): FastStatus = functions.startFast(targetHours, startedAt?.toKotlinLocalTime())

    /**
     * Ends the fast that is running in Bissbilanz now and saves it to the fasting history.
     * Fails when no fast is running.
     *
     * @return The finished fast with its duration.
     */
    @AppFunctionDeclaration(isEnabled = false, isDescribedByKDoc = true)
    suspend fun endFast(): FastStatus = functions.endFast()
}
