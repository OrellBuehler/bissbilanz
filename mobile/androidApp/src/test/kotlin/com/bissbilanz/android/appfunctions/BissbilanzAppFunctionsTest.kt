package com.bissbilanz.android.appfunctions

import androidx.appfunctions.AppFunctionAppUnknownException
import androidx.appfunctions.AppFunctionDisabledException
import androidx.appfunctions.AppFunctionElementAlreadyExistsException
import androidx.appfunctions.AppFunctionElementNotFoundException
import androidx.appfunctions.AppFunctionInvalidArgumentException
import androidx.appfunctions.AppFunctionNotSupportedException
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.fasting.FastingManager
import com.bissbilanz.android.screenshots.ScreenshotApp
import com.bissbilanz.android.screenshots.SeededApp
import com.bissbilanz.api.generated.model.RecipeIngredientInput
import com.bissbilanz.api.generated.model.ServingUnit
import com.bissbilanz.mode.AppMode
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.model.EntryCreate
import com.bissbilanz.model.Food
import com.bissbilanz.model.FoodCreate
import com.bissbilanz.model.Goals
import com.bissbilanz.model.PreferencesUpdate
import com.bissbilanz.model.RecipeCreate
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.GoalsRepository
import com.bissbilanz.repository.PreferencesRepository
import com.bissbilanz.repository.RecipeRepository
import com.bissbilanz.repository.WeightRepository
import com.bissbilanz.sync.SyncOperation
import com.bissbilanz.sync.SyncQueue
import io.mockk.coEvery
import io.mockk.mockk
import io.mockk.verify
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import kotlinx.datetime.LocalTime
import kotlinx.serialization.json.Json
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.koin.core.context.GlobalContext
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.LocalDate
import java.time.LocalDateTime
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The functions against the real app graph in Local mode (or Synced, offline) on an empty diary,
 * with the clock stopped at Monday 30 Nov 2026 20:30 in Zurich ([SeededApp]). Called directly, so
 * an omitted parameter is passed as the null the App Functions library delivers for it.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [31], application = ScreenshotApp::class)
class BissbilanzAppFunctionsTest {
    @get:Rule
    val seeded = SeededApp()

    private val koin get() = GlobalContext.get()
    private var enabled = true
    private var signedIn = true

    private val functions by lazy {
        BissbilanzAppFunctions(
            entryRepository = koin.get(),
            foodRepository = koin.get(),
            recipeRepository = koin.get(),
            weightRepository = koin.get(),
            goalsRepository = koin.get(),
            preferencesRepository = koin.get(),
            fastingManager = koin.get(),
            errorReporter = koin.get(),
            enabled = { enabled },
            signedIn = { signedIn },
        )
    }

    private suspend fun food(
        name: String,
        calories: Double = 100.0,
        brand: String? = null,
        favorite: Boolean = false,
    ): Food =
        koin.get<FoodRepository>().createFood(
            FoodCreate(
                name = name,
                servingSize = 100.0,
                servingUnit = ServingUnit.g,
                calories = calories,
                protein = 10.0,
                carbs = 20.0,
                fat = 5.0,
                fiber = 2.0,
                brand = brand,
                isFavorite = favorite,
            ),
        )

    private suspend fun entriesToday() = koin.get<EntryRepository>().entriesByDateOnce(TODAY)

    private suspend fun queued() = koin.get<SyncQueue>().all().map { it.operation }

    @Test
    fun logsAnExactNameToTodayInLocalModeWithoutQueueingAnUpload() =
        runTest {
            food("Banana", calories = 89.0)

            val result = functions.logFood(query = "banana", itemId = null, servings = null, mealType = null)

            assertTrue(result.logged)
            val entry = assertNotNull(result.entry)
            assertEquals("Banana", entry.name)
            assertEquals(1.0, entry.servings)
            assertEquals(89, entry.calories)
            assertEquals("Dinner", entry.mealType, "20:30 without favourite-meal timeframes is dinner")
            assertEquals(DAY, assertNotNull(result.dailyStatus).date)
            assertEquals(89, result.dailyStatus?.caloriesEaten)
            assertEquals(listOf(entry.id), entriesToday().map { it.id })
            assertTrue(queued().isEmpty(), "Local mode never queues an upload")
        }

    @Test
    fun queuesTheEntryForUploadWhenSignedInAndOffline() =
        runTest {
            koin.get<AppModeManager>().setMode(AppMode.SYNCED)
            val oats = food("Oats", calories = 380.0)

            val result = functions.logFood(query = null, itemId = oats.id, servings = 0.5, mealType = "breakfast")

            val create = queued().filterIsInstance<SyncOperation.CreateEntry>().single()
            val body = Json.decodeFromString<EntryCreate>(create.body)
            assertEquals(oats.id, body.foodId)
            assertEquals(0.5, body.servings)
            assertEquals("Breakfast", body.mealType)
            assertEquals(TODAY, body.date)
            assertEquals(result.entry?.id, create.localId)
            assertEquals(190, result.entry?.calories)
        }

    @Test
    fun returnsCandidatesInsteadOfGuessing() =
        runTest {
            food("Oat milk")
            food("Oat milk barista", favorite = true)

            val partial = functions.logFood(query = "oat", itemId = null, servings = null, mealType = null)

            assertFalse(partial.logged)
            assertNull(partial.entry)
            assertNull(partial.dailyStatus)
            assertEquals(listOf("Oat milk barista", "Oat milk"), partial.candidates.map { it.name }, "favourites first among equal matches")
            assertTrue(entriesToday().isEmpty())

            val exact = functions.logFood(query = "OAT MILK", itemId = null, servings = null, mealType = null)

            assertTrue(exact.logged, "an exact name wins over names that only start with it")
            assertEquals("Oat milk", exact.entry?.name)
        }

    @Test
    fun twoItemsWithTheSameNameAreAmbiguous() =
        runTest {
            food("Apple", brand = "Farm A")
            food("Apple", brand = "Farm B")
            val pancake = food("Pancakes")
            koin.get<RecipeRepository>().createRecipe(
                RecipeCreate(
                    name = "Pancakes",
                    totalServings = 2.0,
                    ingredients = listOf(RecipeIngredientInput(foodId = pancake.id, quantity = 100.0, servingUnit = ServingUnit.g)),
                ),
            )

            val apples = functions.logFood(query = "Apple", itemId = null, servings = null, mealType = null)
            val pancakes = functions.logFood(query = "pancakes", itemId = null, servings = null, mealType = null)

            assertFalse(apples.logged)
            assertEquals(setOf("Farm A", "Farm B"), apples.candidates.map { it.brand }.toSet())
            assertFalse(pancakes.logged)
            assertEquals(setOf("food", "recipe"), pancakes.candidates.map { it.type }.toSet())
            assertTrue(entriesToday().isEmpty())
        }

    @Test
    fun logsARecipeByItsIdInServings() =
        runTest {
            val oats = food("Rolled oats", calories = 380.0)
            val recipe =
                koin.get<RecipeRepository>().createRecipe(
                    RecipeCreate(
                        name = "Overnight oats",
                        totalServings = 2.0,
                        ingredients = listOf(RecipeIngredientInput(foodId = oats.id, quantity = 100.0, servingUnit = ServingUnit.g)),
                    ),
                )

            val found = functions.searchFoods(query = "overnight", limit = null).items.single()
            val result = functions.logFood(query = null, itemId = found.itemId, servings = 1.5, mealType = "Lunch")

            assertEquals(recipe.id, found.itemId)
            assertEquals("recipe", found.type)
            assertEquals(190, found.calories, "recipe nutrition is per serving")
            assertEquals("1 of 2 servings", found.serving)
            assertEquals(285, result.entry?.calories)
            assertEquals("Lunch", result.entry?.mealType)
        }

    @Test
    fun keepsTheCanonicalMealsAndCustomMealsVerbatim() =
        runTest {
            val tea = food("Tea", calories = 2.0)
            val meals =
                listOf("snack", "SNACKS", "lunch", "Brunch", "  brunch  ").map {
                    functions.logFood(query = null, itemId = tea.id, servings = null, mealType = it).entry?.mealType
                }

            assertEquals(listOf("Snacks", "Snacks", "Lunch", "Brunch", "brunch"), meals)
        }

    @Test
    fun rejectsInputTheAppWouldNotAccept() =
        runTest {
            val tea = food("Tea")
            val log: suspend (Double?, String?) -> Unit = { servings, meal ->
                functions.logFood(query = null, itemId = tea.id, servings = servings, mealType = meal)
            }

            listOf(0.0, -1.0, Double.NaN, 1001.0).forEach { servings ->
                assertFailsWith<AppFunctionInvalidArgumentException>("servings $servings") { log(servings, null) }
            }
            assertFailsWith<AppFunctionInvalidArgumentException> { log(null, "x".repeat(51)) }
            assertFailsWith<AppFunctionInvalidArgumentException> {
                functions.logFood(
                    query = " ",
                    itemId = null,
                    servings = null,
                    mealType = null,
                )
            }
            assertFailsWith<AppFunctionElementNotFoundException> {
                functions.logFood(
                    query = null,
                    itemId = "nope",
                    servings = null,
                    mealType = null,
                )
            }
            assertFailsWith<AppFunctionElementNotFoundException> {
                functions.logFood(query = "Durian", itemId = null, servings = null, mealType = null)
            }
            assertFailsWith<AppFunctionInvalidArgumentException> { functions.quickLogFood(" ", 100.0, null, null, null, null, null) }
            assertFailsWith<AppFunctionInvalidArgumentException> {
                functions.quickLogFood(
                    "x".repeat(201),
                    100.0,
                    null,
                    null,
                    null,
                    null,
                    null,
                )
            }
            assertFailsWith<AppFunctionInvalidArgumentException> { functions.quickLogFood("Curry", 0.0, null, null, null, null, null) }
            assertFailsWith<AppFunctionInvalidArgumentException> { functions.quickLogFood("Curry", 10001.0, null, null, null, null, null) }
            assertFailsWith<AppFunctionInvalidArgumentException> { functions.quickLogFood("Curry", 600.0, -1.0, null, null, null, null) }
            assertFailsWith<AppFunctionInvalidArgumentException> {
                functions.quickLogFood("Curry", 600.0, null, null, Double.POSITIVE_INFINITY, null, null)
            }
            assertFailsWith<AppFunctionInvalidArgumentException> { functions.logWater(0) }
            assertFailsWith<AppFunctionInvalidArgumentException> { functions.logWater(20001) }
            assertFailsWith<AppFunctionInvalidArgumentException> { functions.logWeight(0.0) }
            assertFailsWith<AppFunctionInvalidArgumentException> { functions.logWeight(500.1) }
            assertFailsWith<AppFunctionInvalidArgumentException> { functions.startFast(0, null) }
            assertFailsWith<AppFunctionInvalidArgumentException> { functions.startFast(169, null) }

            assertTrue(entriesToday().isEmpty())
            assertNull(koin.get<FastingManager>().session.value)
        }

    @Test
    fun quickLogsAnEstimateAndReturnsTheDayAgainstTheActivityAdjustedGoal() =
        runTest {
            koin.get<GoalsRepository>().setGoals(
                Goals(calorieGoal = 2000.0, proteinGoal = 150.0, carbGoal = 250.0, fatGoal = 65.0, fiberGoal = 30.0),
            )
            koin.get<PreferencesRepository>().updatePreferences(
                PreferencesUpdate(activityGoalAdjustment = true, activityCreditPercent = 50, waterGoalMl = 2500),
            )
            koin.get<EntryRepository>().setDayProperties(TODAY, activityCalories = 400)

            val result = functions.quickLogFood("Pad thai", 650.0, 25.0, 80.0, 22.0, null, "Dinner")

            assertEquals("Pad thai", result.entry.name)
            assertEquals(650, result.entry.calories)
            assertEquals(25.0, result.entry.proteinGrams)
            val status = result.dailyStatus
            assertEquals(200, status.activityBonusCalories)
            assertEquals(2200, status.calorieGoal)
            assertEquals(1550, status.caloriesRemaining)
            assertEquals(MacroStatus(25.0, 165.0), status.protein)
            assertEquals(0.0, status.fiber.eatenGrams)
            assertEquals(2500, status.waterGoalMl)
            assertEquals(status, functions.getDailyStatus())
        }

    @Test
    fun addsAndRemovesWaterWithinTheDaysLimits() =
        runTest {
            val first = functions.logWater(250)
            val second = functions.logWater(-400)
            val third = functions.logWater(20000)

            assertEquals(WaterResult(DAY, 250, 250, 2000), first)
            assertEquals(WaterResult(DAY, -250, 0, 2000), second)
            assertEquals(20000, third.waterMl)
            assertEquals(20000, koin.get<EntryRepository>().localDayProperties(TODAY)?.waterMl)
            assertEquals(20000, functions.getDailyStatus().waterMl)
        }

    @Test
    fun recordsTodaysWeight() =
        runTest {
            val result = functions.logWeight(72.4)

            val stored =
                koin
                    .get<WeightRepository>()
                    .entries()
                    .first()
                    .single()
            assertEquals(WeightResult(stored.id, DAY, 72.4), result)
        }

    @Test
    fun startsAndEndsAFastThroughTheFastingManager() =
        runTest {
            val manager = koin.get<FastingManager>()
            manager.wipe()

            val started = functions.startFast(targetHours = 18, startedAt = LocalTime(21, 0))

            assertEquals(LocalDateTime.of(2026, 11, 29, 21, 0), started.startedAt, "21:00 is still ahead today, so it means last night")
            assertEquals(LocalDateTime.of(2026, 11, 30, 15, 0), started.targetReachedAt)
            assertEquals(23 * 60 + 30, started.elapsedMinutes)
            assertTrue(started.reachedTarget)
            assertNull(started.endedAt)
            assertEquals(started.id, manager.session.value?.id, "the Live Update follows the manager's session")
            assertEquals(started, functions.getDailyStatus().runningFast)
            assertFailsWith<AppFunctionElementAlreadyExistsException> { functions.startFast(null, null) }

            val ended = functions.endFast()

            assertEquals(started.id, ended.id)
            assertEquals(LocalDateTime.of(2026, 11, 30, 20, 30), ended.endedAt)
            assertNull(manager.session.value)
            assertEquals(listOf(started.id), manager.history.value.map { it.id })
            assertEquals(true, koin.get<EntryRepository>().localDayProperties(TODAY)?.isFastingDay)
            assertNull(functions.getDailyStatus().runningFast)
            assertFailsWith<AppFunctionElementNotFoundException> { functions.endFast() }

            val now = functions.startFast(targetHours = null, startedAt = null)

            assertEquals(16, now.targetHours)
            assertEquals(LocalDateTime.of(2026, 11, 30, 20, 30), now.startedAt)
            assertFalse(now.reachedTarget)
            manager.wipe()
        }

    @Test
    fun searchesFoodsAndListsFavouritesAndRecentsForAnEmptyQuery() =
        runTest {
            val favourite = food("Skyr", favorite = true)
            val logged = food("Rye bread")
            food("Butter")
            functions.logFood(query = null, itemId = logged.id, servings = null, mealType = null)

            val listed = functions.searchFoods(query = "", limit = null).items.map { it.itemId }
            val searched = functions.searchFoods(query = "bread", limit = 0).items.single()
            val limited = functions.searchFoods(query = null, limit = 1).items

            assertEquals(listOf(favourite.id, logged.id), listed)
            assertEquals(FoodItem(logged.id, "food", "Rye bread", null, "100 g", 100, 10.0, 20.0, 5.0, 2.0, false), searched)
            assertEquals(listOf(favourite.id), limited.map { it.itemId })
        }

    @Test
    fun refusesWhenSwitchedOffOrWithoutADiary() =
        runTest {
            val tea = food("Tea")

            enabled = false
            assertFailsWith<AppFunctionDisabledException> { functions.getDailyStatus() }
            assertFailsWith<AppFunctionDisabledException> { functions.logFood(null, tea.id, null, null) }
            enabled = true
            signedIn = false
            assertFailsWith<AppFunctionNotSupportedException> { functions.logWater(250) }

            assertTrue(entriesToday().isEmpty())
            assertNull(koin.get<EntryRepository>().localDayProperties(TODAY)?.waterMl)
        }

    @Test
    fun reportsAnUnexpectedFailureAndHidesItsDetails() =
        runTest {
            val reporter = mockk<ErrorReporter>(relaxed = true)
            val failure = IllegalStateException("database is locked")
            val entries = mockk<EntryRepository> { coEvery { entriesByDateOnce(any()) } throws failure }
            val broken =
                BissbilanzAppFunctions(
                    entryRepository = entries,
                    foodRepository = koin.get(),
                    recipeRepository = koin.get(),
                    weightRepository = koin.get(),
                    goalsRepository = koin.get(),
                    preferencesRepository = koin.get(),
                    fastingManager = koin.get(),
                    errorReporter = reporter,
                    enabled = { true },
                    signedIn = { true },
                )

            val error = assertFailsWith<AppFunctionAppUnknownException> { broken.getDailyStatus() }

            assertFalse("database" in error.errorMessage.orEmpty())
            verify { reporter.captureException(failure) }
        }

    private companion object {
        const val TODAY = "2026-11-30"
        val DAY: LocalDate = LocalDate.of(2026, 11, 30)
    }
}
