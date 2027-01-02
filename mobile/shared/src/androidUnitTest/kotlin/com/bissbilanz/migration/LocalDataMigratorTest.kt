package com.bissbilanz.migration

import app.cash.sqldelight.driver.jdbc.sqlite.JdbcSqliteDriver
import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.ApiException
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.generated.model.DayProperties
import com.bissbilanz.api.generated.model.EntryCreate
import com.bissbilanz.api.generated.model.Food
import com.bissbilanz.api.generated.model.FoodCreate
import com.bissbilanz.api.generated.model.FoodRecent
import com.bissbilanz.api.generated.model.FoodsListResponse
import com.bissbilanz.api.generated.model.Goals
import com.bissbilanz.api.generated.model.PlannedMeal
import com.bissbilanz.api.generated.model.PlannedMealUpsert
import com.bissbilanz.api.generated.model.Preferences
import com.bissbilanz.api.generated.model.PreferencesUpdate
import com.bissbilanz.api.generated.model.RecipeCreate
import com.bissbilanz.api.generated.model.RecipeDetail
import com.bissbilanz.api.generated.model.RecipeIngredient
import com.bissbilanz.api.generated.model.RecipeStep
import com.bissbilanz.api.generated.model.ShoppingItemUpsert
import com.bissbilanz.api.generated.model.SleepEntry
import com.bissbilanz.api.generated.model.Supplement
import com.bissbilanz.api.generated.model.SupplementBackingFood
import com.bissbilanz.api.generated.model.SupplementCreate
import com.bissbilanz.api.generated.model.SupplementIngredient
import com.bissbilanz.api.generated.model.SupplementIngredientInput
import com.bissbilanz.api.generated.model.SupplementLog
import com.bissbilanz.api.generated.model.WeightEntry
import com.bissbilanz.cache.BissbilanzDatabase
import com.bissbilanz.cache.LocalDataWiper
import com.bissbilanz.mealplan.PlanItem
import com.bissbilanz.mealplan.PlanPref
import com.bissbilanz.mode.AppMode
import com.bissbilanz.model.Entry
import com.bissbilanz.sync.ConnectivityProvider
import com.bissbilanz.sync.SyncOperation
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.test.NoopErrorReporter
import com.bissbilanz.test.TestFixtures
import com.bissbilanz.test.appModeManager
import com.bissbilanz.test.inMemoryCacheDatabase
import com.bissbilanz.test.inMemoryUserDataDatabase
import com.bissbilanz.training.TrainingKind
import com.bissbilanz.userdata.UserDataDatabase
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.coVerifyOrder
import io.mockk.mockk
import io.mockk.slot
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue

class LocalDataMigratorTest {
    private lateinit var api: BissbilanzApi
    private lateinit var db: UserDataDatabase
    private lateinit var cacheDb: BissbilanzDatabase
    private lateinit var appMode: com.bissbilanz.mode.AppModeManager
    private lateinit var syncQueue: SyncQueue
    private lateinit var migrator: LocalDataMigrator
    private val json = Json { ignoreUnknownKeys = true }
    private val reported = mutableListOf<Throwable>()
    private val reporter =
        object : ErrorReporter {
            override fun captureException(e: Throwable) {
                reported += e
            }
        }

    private val queries get() = db.userDataDatabaseQueries
    private val cacheQueries get() = cacheDb.bissbilanzDatabaseQueries

    @BeforeTest
    fun setup() {
        api = mockk()
        db = inMemoryUserDataDatabase()
        cacheDb = inMemoryCacheDatabase()
        appMode = appModeManager(AppMode.LOCAL)
        syncQueue = SyncQueue(cacheDb, json, appMode)
        // The default reader stands in for a downgrade-localized photo on disk; the
        // tests that care about a missing file install their own.
        migrator = migratorFor(db, localPhotoReader = { url -> url.substringAfterLast('/') to byteArrayOf(1, 2, 3) })
    }

    private fun migratorFor(
        userDb: UserDataDatabase,
        localPhotoReader: LocalDataMigrator.LocalPhotoReader? = null,
    ) = LocalDataMigrator(
        userDb,
        cacheDb,
        api,
        json,
        appMode,
        syncQueue,
        reporter,
        LocalDataWiper(userDb, cacheDb, syncQueue),
        localPhotoReader,
    )

    // -------------------------------------------------------------------------------
    // plan()
    // -------------------------------------------------------------------------------

    @Test
    fun planCountsLocalRows() {
        val apple = TestFixtures.food(id = "temp_food-a", name = "Apple")
        insertFood(apple)
        insertFood(TestFixtures.food(id = "temp_food-b", name = "Banana"))
        insertRecipe(recipeDetail("temp_recipe-1", foodId = "temp_food-a"))
        insertEntry(entry("temp_entry-1", foodId = "temp_food-a", food = apple))
        insertWeight(weightEntry("temp_w-1"))
        insertSleep(sleepEntry("temp_s-1"))
        insertSupplement(supplement("temp_supp-1", foodId = "temp_food-b"))
        insertSupplementLog("temp_supp-1")
        insertGoals()
        insertPreferences()
        insertDayProperties()
        insertWorkout("w1")

        val plan = migrator.plan()

        assertEquals(2, plan.foods)
        assertEquals(1, plan.recipes)
        assertEquals(1, plan.entries)
        assertEquals(1, plan.weights)
        assertEquals(1, plan.sleepEntries)
        assertEquals(1, plan.supplements)
        assertEquals(1, plan.supplementLogs)
        assertEquals(1, plan.dayProperties)
        assertEquals(1, plan.training)
        assertTrue(plan.hasGoals)
        assertTrue(plan.hasPreferences)
        assertEquals(12, plan.total)
    }

    @Test
    fun planIsEmptyForEmptyCache() {
        val plan = migrator.plan()

        assertEquals(0, plan.total)
        assertFalse(plan.hasGoals)
        assertFalse(plan.hasPreferences)
    }

    // -------------------------------------------------------------------------------
    // serverHasData()
    // -------------------------------------------------------------------------------

    @Test
    fun serverHasDataIsTrueWhenAccountHasFoods() =
        runTest {
            coEvery { api.getFoodsPaginated(limit = 1, offset = 0) } returns
                FoodsListResponse(foods = listOf(TestFixtures.food()), total = 3)

            assertTrue(migrator.serverHasData())
            coVerify(exactly = 0) { api.getRecentFoods(any()) }
        }

    @Test
    fun serverHasDataIsTrueWhenAccountHasEntries() =
        runTest {
            coEvery { api.getFoodsPaginated(limit = 1, offset = 0) } returns
                FoodsListResponse(foods = emptyList(), total = 0)
            coEvery { api.getRecentFoods(limit = 1) } returns listOf(foodRecent("srv-food-9"))

            assertTrue(migrator.serverHasData())
        }

    @Test
    fun serverHasDataIsFalseForEmptyAccount() =
        runTest {
            coEvery { api.getFoodsPaginated(limit = 1, offset = 0) } returns
                FoodsListResponse(foods = emptyList(), total = 0)
            coEvery { api.getRecentFoods(limit = 1) } returns emptyList()

            assertFalse(migrator.serverHasData())
        }

    @Test
    fun migrateSendsThePlanAndTheListWithServerIds() =
        runTest {
            val apple = TestFixtures.food(id = "temp_food-a", name = "Apple")
            insertFood(apple)
            insertPlannedMeal(plannedMeal("rest", leftoverOfId = "cook", foodId = "temp_food-a"))
            insertPlannedMeal(plannedMeal("cook", foodId = "temp_food-a"))
            insertPlannedMeal(plannedMeal("gone", foodId = "temp_food-deleted"))
            insertEntry(entry("temp_entry-1", foodId = "temp_food-a", food = apple).copy(plannedMealId = "cook"))
            val row = queries.selectAllEntries().executeAsOne()
            queries.insertEntry(
                row.id,
                row.date,
                row.mealType,
                row.servings,
                row.foodId,
                row.recipeId,
                row.foodName,
                row.calories,
                row.protein,
                row.carbs,
                row.fat,
                row.fiber,
                row.jsonData,
                row.loggedAt,
                "cook",
            )
            val item =
                PlanItem(
                    id = "item",
                    name = "Apple",
                    key = "apple",
                    category = "fruit_veg",
                    amount = 200.0,
                    unit = "g",
                    fromPlan = true,
                )
            queries.insertShoppingItem(item.id, json.encodeToString(item))
            queries.insertShoppingPref("apple", json.encodeToString(PlanPref(key = "apple", pantry = true)))
            val captures = stubHappyApi()
            val meals = mutableListOf<PlannedMealUpsert>()
            val items = mutableListOf<ShoppingItemUpsert>()
            coEvery { api.upsertPlannedMeal(capture(meals), any()) } answers {
                plannedMeal(meals.last().id!!)
            }
            coEvery { api.upsertShoppingItem(capture(items), any()) } returns mockk()
            coEvery { api.setShoppingPref(any(), any(), any(), any()) } throws ApiException("Not found", 404)

            assertEquals(3, migrator.plan().plannedMeals)
            assertEquals(1, migrator.plan().shoppingItems)
            migrator.migrate()

            assertEquals(MigrationState.Completed, migrator.state.value)
            // Cooking meals go first, and every reference is a server one.
            val cook = meals.single { it.leftoverOfId == null && it.foodId != null }
            val rest = meals.single { it.leftoverOfId != null }
            assertEquals(cook.id, rest.leftoverOfId)
            assertEquals("srv-food-1", cook.foodId)
            assertTrue(meals.indexOf(cook) < meals.indexOf(rest))
            val quick = meals.single { it.foodId == null }
            assertEquals("Porridge", quick.quickName)
            assertEquals(cook.id, captures.entryCreates.single().plannedMealId)
            assertEquals("apple", items.single().key)
        }

    // -------------------------------------------------------------------------------
    // migrate(): full happy path
    // -------------------------------------------------------------------------------

    @Test
    fun migrateUploadsCacheInDependencyOrderAndRemapsIds() =
        runTest {
            val apple = TestFixtures.food(id = "temp_food-a", name = "Apple")
            val banana = TestFixtures.food(id = "temp_food-b", name = "Banana")
            insertFood(apple)
            insertFood(banana)
            val recipe = recipeDetail("temp_recipe-1", foodId = "temp_food-a")
            insertRecipe(recipe)
            insertEntry(entry("temp_entry-1", foodId = "temp_food-a", food = apple))
            insertEntry(entry("temp_entry-2", recipeId = "temp_recipe-1", recipe = recipe))
            insertWeight(weightEntry("temp_w-1"))
            insertSleep(sleepEntry("temp_s-1"))
            insertSupplement(supplement("temp_supp-1", foodId = "temp_food-b"))
            insertSupplementLog("temp_supp-1")
            insertGoals()
            insertPreferences()
            insertDayProperties()
            // Stale queue item that must be cleared before uploading the cache state.
            cacheQueries.insertSyncQueueItem("{}", 0L, null, null, null, null)

            val captures = stubHappyApi()

            migrator.migrate()

            assertEquals(MigrationState.Completed, migrator.state.value)
            assertEquals(AppMode.SYNCED, appMode.mode.value)
            assertEquals(0L, cacheQueries.countSyncQueue().executeAsOne())

            coVerifyOrder {
                api.createFood(any(), any(), any()) // Apple
                api.createFood(any(), any(), any()) // Banana
                api.createRecipe(any(), any(), any())
                api.createEntry(any(), any(), any())
                api.createEntry(any(), any(), any())
                api.createWeightEntry(any(), any(), any())
                api.createSleepEntry(any(), any(), any())
                api.createSupplement(any(), any(), any())
                api.logSupplement(any(), any(), any(), any())
                api.setGoals(any())
                api.updatePreferences(any())
                api.setDayProperties(any(), any())
            }

            // The recipe was uploaded with Apple's server id…
            assertEquals(
                listOf("srv-food-1"),
                captures.recipeCreates
                    .single()
                    .ingredients
                    .map { it.foodId },
            )
            // …the entries reference the server food/recipe ids…
            assertEquals("srv-food-1", captures.entryCreates[0].foodId)
            assertEquals("srv-recipe-1", captures.entryCreates[1].recipeId)
            // …the supplement references Banana's server id and its log the server supplement id.
            assertEquals(
                listOf("srv-food-2"),
                captures.supplementCreates
                    .single()
                    .ingredients
                    .map { it.foodId },
            )
            coVerify { api.logSupplement("srv-supp-1", "2024-01-15", any(), any()) }
            coVerify {
                api.setGoals(
                    Goals(
                        2000.0,
                        150.0,
                        250.0,
                        65.0,
                        30.0,
                        sodiumGoal = 2300.0,
                        sugarGoal = 50.0,
                        targetWeightKg = 72.5,
                        targetDate = "2025-06-01",
                    ),
                )
            }
            coVerify { api.setDayProperties("2024-01-15", true) }

            // Local rows were re-keyed to the server ids.
            assertEquals(
                setOf("srv-food-1", "srv-food-2"),
                queries
                    .selectAllFoods()
                    .executeAsList()
                    .map { it.id }
                    .toSet(),
            )
            assertEquals(listOf("srv-recipe-1"), queries.selectAllRecipes().executeAsList().map { it.id })
            assertEquals(
                setOf("srv-entry-1", "srv-entry-2"),
                queries
                    .selectAllEntries()
                    .executeAsList()
                    .map { it.id }
                    .toSet(),
            )
            assertEquals(listOf("srv-weight-1"), queries.selectAllWeightEntries().executeAsList().map { it.id })
            assertEquals(listOf("srv-sleep-1"), queries.selectAllSleepEntries().executeAsList().map { it.id })
            assertEquals(listOf("srv-supp-1"), queries.selectAllSupplements().executeAsList().map { it.id })
            assertEquals(
                listOf("srv-supp-1-2024-01-15"),
                queries.selectAllSupplementLogs().executeAsList().map { it.id },
            )

            // The embedded jsonData was rewritten alongside the columns.
            val foodEntryRow = queries.selectAllEntries().executeAsList().first { it.foodId != null }
            val decoded = json.decodeFromString<Entry>(foodEntryRow.jsonData)
            assertEquals(foodEntryRow.id, decoded.id)
            assertEquals("srv-food-1", decoded.foodId)
        }

    // -------------------------------------------------------------------------------
    // migrate(): failure + resume
    // -------------------------------------------------------------------------------

    @Test
    fun migrateResumesAfterFailureUploadingOnlyRemainingTempRows() =
        runTest {
            val apple = TestFixtures.food(id = "temp_food-a", name = "Apple")
            insertFood(apple)
            val recipe = recipeDetail("temp_recipe-1", foodId = "temp_food-a")
            insertRecipe(recipe)
            insertEntry(entry("temp_entry-1", foodId = "temp_food-a", food = apple))
            insertEntry(entry("temp_entry-2", recipeId = "temp_recipe-1", recipe = recipe))

            stubHappyApi()
            coEvery { api.createEntry(any(), any(), any()) } returns
                serverEntry("srv-entry-1", foodId = "srv-food-1") andThenThrows
                RuntimeException("network down")

            migrator.migrate()

            val failed = migrator.state.value
            assertIs<MigrationState.Failed>(failed)
            assertEquals("network down", failed.message)
            assertEquals(AppMode.LOCAL, appMode.mode.value)
            // Partial progress is persisted: food and recipe already carry server ids…
            assertEquals(listOf("srv-food-1"), queries.selectAllFoods().executeAsList().map { it.id })
            assertEquals(listOf("srv-recipe-1"), queries.selectAllRecipes().executeAsList().map { it.id })
            // …the first entry was uploaded, the second is still local.
            val entryIds = queries.selectAllEntries().executeAsList().map { it.id }
            assertTrue("srv-entry-1" in entryIds)
            assertEquals(1, entryIds.count { it.startsWith("temp_") })

            // Second run: only the remaining temp entry is uploaded.
            val entryCreates = mutableListOf<EntryCreate>()
            coEvery { api.createEntry(capture(entryCreates), any(), any()) } answers {
                serverEntry("srv-entry-2", recipeId = entryCreates.last().recipeId)
            }

            migrator.migrate()

            assertEquals(MigrationState.Completed, migrator.state.value)
            assertEquals(AppMode.SYNCED, appMode.mode.value)
            assertEquals("srv-recipe-1", entryCreates.single().recipeId)
            coVerify(exactly = 1) { api.createFood(any(), any(), any()) }
            coVerify(exactly = 1) { api.createRecipe(any(), any(), any()) }
        }

    @Test
    fun failedRunLeavesRekeyedRowsWithConsistentReferences() =
        runTest {
            // Stale rows from an earlier synced session (no temp_ prefix).
            val oldFood = TestFixtures.food(id = "old-food-1", name = "Apple")
            insertFood(oldFood)
            insertRecipe(recipeDetail("old-recipe-1", foodId = "old-food-1"))
            insertEntry(entry("old-entry-1", foodId = "old-food-1", food = oldFood))
            insertSupplement(supplement("old-supp-1", foodId = "old-food-1"))
            insertSupplementLog("old-supp-1")
            coEvery { api.createFood(any(), any(), any()) } throws RuntimeException("offline")

            migrator.migrate()

            assertIs<MigrationState.Failed>(migrator.state.value)
            assertEquals(AppMode.LOCAL, appMode.mode.value)

            // Everything was re-keyed to temp ids with consistent references.
            val foodId =
                queries
                    .selectAllFoods()
                    .executeAsList()
                    .single()
                    .id
            assertTrue(foodId.startsWith("temp_"))
            val entryRow = queries.selectAllEntries().executeAsList().single()
            assertTrue(entryRow.id.startsWith("temp_"))
            assertEquals(foodId, entryRow.foodId)
            assertEquals(foodId, json.decodeFromString<Entry>(entryRow.jsonData).foodId)
            val recipeRow = queries.selectAllRecipes().executeAsList().single()
            assertTrue(recipeRow.id.startsWith("temp_"))
            assertEquals(
                listOf(foodId),
                json.decodeFromString<RecipeDetail>(recipeRow.jsonData).ingredients.map { it.foodId },
            )
            val supplementRow = queries.selectAllSupplements().executeAsList().single()
            assertTrue(supplementRow.id.startsWith("temp_"))
            assertEquals(
                listOf(foodId),
                json.decodeFromString<Supplement>(supplementRow.jsonData).ingredients.map { it.foodId },
            )
            val logRow = queries.selectAllSupplementLogs().executeAsList().single()
            assertEquals(supplementRow.id, logRow.supplementId)
            assertEquals("${supplementRow.id}-2024-01-15", logRow.id)
        }

    @Test
    fun rekeyingARecipeMovesItsLabelIndexToTheNewTempId() =
        runTest {
            insertFood(TestFixtures.food(id = "old-food-1", name = "Apple"))
            insertRecipe(recipeDetail("old-recipe-1", foodId = "old-food-1").copy(labels = listOf("soup")))
            queries.insertRecipeLabel("old-recipe-1", "soup")
            coEvery { api.createFood(any(), any(), any()) } throws RuntimeException("offline")

            migrator.migrate()

            val recipeId =
                queries
                    .selectAllRecipes()
                    .executeAsList()
                    .single()
                    .id
            assertTrue(recipeId.startsWith("temp_"))
            assertEquals(
                listOf(recipeId),
                queries.searchRecipes("%zzz%", "soup").executeAsList().map { it.id },
            )
            assertEquals(1L, queries.countRecipeLabels().executeAsOne())
        }

    @Test
    fun migrateRekeysAndUploadsRowsFromAnEarlierSyncedSession() =
        runTest {
            val oldFood = TestFixtures.food(id = "old-food-1", name = "Apple")
            insertFood(oldFood)
            insertRecipe(recipeDetail("old-recipe-1", foodId = "old-food-1"))
            insertEntry(entry("old-entry-1", foodId = "old-food-1", food = oldFood))
            insertSupplement(supplement("old-supp-1", foodId = "old-food-1"))
            insertSupplementLog("old-supp-1")

            val captures = stubHappyApi()

            migrator.migrate()

            assertEquals(MigrationState.Completed, migrator.state.value)
            assertEquals(AppMode.SYNCED, appMode.mode.value)
            coVerify(exactly = 1) { api.createFood(any(), any(), any()) }
            coVerify(exactly = 1) { api.createRecipe(any(), any(), any()) }
            coVerify(exactly = 1) { api.createEntry(any(), any(), any()) }
            coVerify(exactly = 1) { api.createSupplement(any(), any(), any()) }
            coVerify { api.logSupplement("srv-supp-1", "2024-01-15", any(), any()) }
            assertEquals(
                listOf("srv-food-1"),
                captures.recipeCreates
                    .single()
                    .ingredients
                    .map { it.foodId },
            )
            assertEquals("srv-food-1", captures.entryCreates.single().foodId)
            assertEquals(
                listOf("srv-food-1"),
                captures.supplementCreates
                    .single()
                    .ingredients
                    .map { it.foodId },
            )
        }

    // -------------------------------------------------------------------------------
    // discardLocalData()
    // -------------------------------------------------------------------------------

    @Test
    fun discardLocalDataWipesTablesAndFlipsMode() =
        runTest {
            val apple = TestFixtures.food(id = "temp_food-a", name = "Apple")
            insertFood(apple)
            insertRecipe(recipeDetail("temp_recipe-1", foodId = "temp_food-a"))
            insertEntry(entry("temp_entry-1", foodId = "temp_food-a", food = apple))
            insertWeight(weightEntry("temp_w-1"))
            insertSleep(sleepEntry("temp_s-1"))
            insertSupplement(supplement("temp_supp-1", foodId = "temp_food-a"))
            insertSupplementLog("temp_supp-1")
            insertGoals()
            insertPreferences()
            insertDayProperties()
            cacheQueries.insertSyncQueueItem("{}", 0L, null, null, null, null)

            migrator.discardLocalData()

            assertEquals(AppMode.SYNCED, appMode.mode.value)
            assertEquals(0, migrator.plan().total)
            assertTrue(queries.selectAllFoods().executeAsList().isEmpty())
            assertTrue(queries.selectAllEntries().executeAsList().isEmpty())
            assertTrue(queries.selectAllRecipes().executeAsList().isEmpty())
            assertTrue(queries.selectAllSupplements().executeAsList().isEmpty())
            assertTrue(queries.selectAllSupplementLogs().executeAsList().isEmpty())
            assertTrue(queries.selectAllWeightEntries().executeAsList().isEmpty())
            assertTrue(queries.selectAllSleepEntries().executeAsList().isEmpty())
            assertTrue(queries.selectAllDayProperties().executeAsList().isEmpty())
            assertEquals(null, queries.selectGoals().executeAsOneOrNull())
            assertEquals(null, queries.selectPreferences().executeAsOneOrNull())
            assertEquals(0L, cacheQueries.countSyncQueue().executeAsOne())
        }

    @Test
    fun migrateCarriesEveryPreferenceFieldToTheAccount() =
        runTest {
            val local =
                preferences().copy(
                    waterGoalMl = 3000,
                    biologicalSex = Preferences.BiologicalSex.female,
                    activityGoalAdjustment = true,
                    activityCreditPercent = 60,
                    todayHeroFigure = "budget",
                    pinnedInsights = listOf("nova-score"),
                    aiTaskProcessor = Preferences.AiTaskProcessor.device,
                    aiTaskProcessorKind = "device",
                    aiTaskAutoLog = true,
                    trainingEnabled = true,
                    showTrainingWidget = true,
                    effortPrompt = "never",
                    effortScale = "rpe",
                    hiddenMuscles = listOf("neck"),
                    trainingNotes = listOf("readiness"),
                )
            queries.insertPreferences(json.encodeToString(local))
            stubHappyApi()
            val sent = slot<PreferencesUpdate>()
            coEvery { api.updatePreferences(capture(sent)) } returns local

            migrator.migrate()

            assertEquals(3000, sent.captured.waterGoalMl)
            assertEquals(PreferencesUpdate.BiologicalSex.female, sent.captured.biologicalSex)
            assertEquals(true, sent.captured.activityGoalAdjustment)
            assertEquals(60, sent.captured.activityCreditPercent)
            assertEquals(PreferencesUpdate.TodayHeroFigure.budget, sent.captured.todayHeroFigure)
            assertEquals(listOf(PreferencesUpdate.PinnedInsights.novaMinusScore), sent.captured.pinnedInsights)
            assertEquals(PreferencesUpdate.AiTaskProcessor.device, sent.captured.aiTaskProcessor)
            assertEquals(true, sent.captured.aiTaskAutoLog)
            assertEquals(true, sent.captured.trainingEnabled)
            assertEquals(true, sent.captured.showTrainingWidget)
            assertEquals(PreferencesUpdate.EffortPrompt.never, sent.captured.effortPrompt)
            assertEquals(PreferencesUpdate.EffortScale.rpe, sent.captured.effortScale)
            assertEquals(listOf("neck"), sent.captured.hiddenMuscles)
            assertEquals(listOf(PreferencesUpdate.TrainingNotes.readiness), sent.captured.trainingNotes)
        }

    @Test
    fun migrateLeavesUnsetTrainingPreferencesOutOfTheUpdate() =
        runTest {
            insertPreferences()
            stubHappyApi()
            val sent = slot<PreferencesUpdate>()
            coEvery { api.updatePreferences(capture(sent)) } returns preferences()

            migrator.migrate()

            val body = json.encodeToString(sent.captured)
            for (key in listOf("training", "effort", "hiddenMuscles", "maxHeartRate")) assertFalse(body.contains(key), key)
        }

    @Test
    fun migrateUploadsTrainingDocumentsUnderTheirOwnIds() =
        runTest {
            insertWorkout("w1")
            stubHappyApi()
            val body = slot<String>()
            coEvery { api.putTraining(TrainingKind.SESSION, "w1", capture(body), any(), any()) } returns Unit

            migrator.migrate()

            assertEquals(MigrationState.Completed, migrator.state.value)
            assertEquals("""{"date":"2024-01-15","endedAt":null,"doc":{"rev":3}}""", body.captured)
            assertEquals(
                "w1",
                queries
                    .selectAllTraining()
                    .executeAsList()
                    .single()
                    .id,
            )
            assertEquals(0L, syncQueue.pendingCount())
        }

    @Test
    fun aRefusedWorkoutIsQueuedAndDoesNotStopTheMove() =
        runTest {
            insertWorkout("w1")
            insertWorkout("w2")
            stubHappyApi()
            coEvery { api.putTraining(any(), any(), any(), any(), any()) } returns Unit
            coEvery { api.putTraining(TrainingKind.SESSION, "w1", any(), any(), any()) } throws ApiException("no route", 404)

            migrator.migrate()

            assertEquals(MigrationState.Completed, migrator.state.value)
            assertEquals(AppMode.SYNCED, appMode.mode.value)
            val queued = syncQueue.all().single().operation as SyncOperation.UpsertTraining
            assertEquals("w1", queued.id)
            assertEquals(2L, queries.countTraining().executeAsOne())
        }

    @Test
    fun anUnreachableServerStopsTheMoveBeforeTheModeChanges() =
        runTest {
            insertWorkout("w1")
            stubHappyApi()
            coEvery { api.putTraining(any(), any(), any(), any(), any()) } throws ApiException("down", 503)

            migrator.migrate()

            assertIs<MigrationState.Failed>(migrator.state.value)
            assertEquals(AppMode.LOCAL, appMode.mode.value)
        }

    @Test
    fun migrateLeavesAnUnsetBiologicalSexOutOfTheUpdate() =
        runTest {
            insertPreferences()
            stubHappyApi()
            val sent = slot<PreferencesUpdate>()
            coEvery { api.updatePreferences(capture(sent)) } returns preferences()

            migrator.migrate()

            assertNull(sent.captured.biologicalSex)
        }

    @Test
    fun migrateLeavesAnUnsetTodayFigureOutOfTheUpdate() =
        runTest {
            insertPreferences()
            stubHappyApi()
            val sent = slot<PreferencesUpdate>()
            coEvery { api.updatePreferences(capture(sent)) } returns preferences()

            migrator.migrate()

            assertNull(sent.captured.todayHeroFigure)
            assertFalse(json.encodeToString(sent.captured).contains("todayHeroFigure"))
        }

    @Test
    fun migrateSendsALocallyChosenTodayFigure() =
        runTest {
            queries.insertPreferences(json.encodeToString(preferences().copy(todayHeroFigure = "eaten")))
            stubHappyApi()
            val sent = slot<PreferencesUpdate>()
            coEvery { api.updatePreferences(capture(sent)) } returns preferences()

            migrator.migrate()

            assertEquals(PreferencesUpdate.TodayHeroFigure.eaten, sent.captured.todayHeroFigure)
        }

    @Test
    fun migrateLeavesATodayFigureThisBuildDoesNotKnowOutOfTheUpdate() =
        runTest {
            queries.insertPreferences(json.encodeToString(preferences().copy(todayHeroFigure = "Eaten")))
            stubHappyApi()
            val sent = slot<PreferencesUpdate>()
            coEvery { api.updatePreferences(capture(sent)) } returns preferences()

            migrator.migrate()

            assertNull(sent.captured.todayHeroFigure)
        }

    @Test
    fun migrateLeavesUnsetReferenceValuesOutOfTheUpdate() =
        runTest {
            insertPreferences()
            stubHappyApi()
            val sent = mutableListOf<PreferencesUpdate>()
            coEvery { api.updatePreferences(capture(sent)) } returns preferences()

            migrator.migrate()

            assertEquals(MigrationState.Completed, migrator.state.value)
            val update = sent.single()
            assertNull(update.nutrientReferenceSet)
            assertNull(update.customNutrientReferences)
            val body = json.encodeToString(update)
            assertFalse(body.contains("nutrientReferenceSet"))
            assertFalse(body.contains("customNutrientReferences"))
        }

    @Test
    fun migrateSendsLocallyChosenReferenceValuesInAPatchOfTheirOwn() =
        runTest {
            queries.insertPreferences(
                json.encodeToString(
                    preferences().copy(
                        nutrientReferenceSet = "custom",
                        customNutrientReferences = mapOf("vitaminD" to 20.0, "iron" to 14.0),
                    ),
                ),
            )
            stubHappyApi()
            val sent = mutableListOf<PreferencesUpdate>()
            coEvery { api.updatePreferences(capture(sent)) } returns preferences()

            migrator.migrate()

            assertEquals(2, sent.size)
            assertNull(sent[0].nutrientReferenceSet)
            assertNull(sent[0].customNutrientReferences)
            assertEquals(false, sent[0].showSupplementsWidget)
            assertEquals(
                PreferencesUpdate(
                    nutrientReferenceSet = PreferencesUpdate.NutrientReferenceSet.custom,
                    customNutrientReferences = mapOf("vitaminD" to 20.0, "iron" to 14.0),
                ),
                sent[1],
            )
        }

    @Test
    fun migrateSendsThePlaceOfTheWorkoutCardInAPatchOfItsOwn() =
        runTest {
            queries.insertPreferences(
                json.encodeToString(preferences().copy(widgetOrder = listOf("training", "chart", "daylog"))),
            )
            stubHappyApi()
            val sent = mutableListOf<PreferencesUpdate>()
            // A custom server from before the card refuses its key.
            coEvery { api.updatePreferences(capture(sent)) } answers {
                if (PreferencesUpdate.WidgetOrder.training in sent.last().widgetOrder.orEmpty()) throw ApiException("Bad request", 400)
                preferences()
            }

            migrator.migrate()

            assertEquals(MigrationState.Completed, migrator.state.value)
            assertEquals(listOf(PreferencesUpdate.WidgetOrder.chart, PreferencesUpdate.WidgetOrder.daylog), sent[0].widgetOrder)
            assertEquals(
                PreferencesUpdate(
                    widgetOrder =
                        listOf(
                            PreferencesUpdate.WidgetOrder.training,
                            PreferencesUpdate.WidgetOrder.chart,
                            PreferencesUpdate.WidgetOrder.daylog,
                        ),
                ),
                sent[1],
            )
            assertEquals(2, sent.size)
        }

    @Test
    fun migrateDropsCustomValuesTheServerWouldRefuse() =
        runTest {
            queries.insertPreferences(
                json.encodeToString(
                    preferences().copy(
                        nutrientReferenceSet = "ch",
                        customNutrientReferences = mapOf("vitaminD" to 20.0, "unknown" to 5.0, "iron" to 0.0, "sodium" to 1_000_000.0),
                    ),
                ),
            )
            stubHappyApi()
            val sent = mutableListOf<PreferencesUpdate>()
            coEvery { api.updatePreferences(capture(sent)) } returns preferences()

            migrator.migrate()

            assertEquals(
                PreferencesUpdate(
                    nutrientReferenceSet = PreferencesUpdate.NutrientReferenceSet.ch,
                    customNutrientReferences = mapOf("vitaminD" to 20.0),
                ),
                sent.last(),
            )
        }

    @Test
    fun migrateSendsOnlyTheReferenceValuesThatWereSet() =
        runTest {
            queries.insertPreferences(
                json.encodeToString(preferences().copy(nutrientReferenceSet = "CH", customNutrientReferences = mapOf("iron" to 14.0))),
            )
            stubHappyApi()
            val sent = mutableListOf<PreferencesUpdate>()
            coEvery { api.updatePreferences(capture(sent)) } returns preferences()

            migrator.migrate()

            assertEquals(PreferencesUpdate(customNutrientReferences = mapOf("iron" to 14.0)), sent.last())
            assertFalse(json.encodeToString(sent.last()).contains("nutrientReferenceSet"))
        }

    @Test
    fun migrateSendsNoReferencePatchForAnUnknownSetAndOnlyUnusableValues() =
        runTest {
            queries.insertPreferences(
                json.encodeToString(preferences().copy(nutrientReferenceSet = "CH", customNutrientReferences = mapOf("iron" to -1.0))),
            )
            stubHappyApi()
            val sent = mutableListOf<PreferencesUpdate>()
            coEvery { api.updatePreferences(capture(sent)) } returns preferences()

            migrator.migrate()

            assertEquals(MigrationState.Completed, migrator.state.value)
            val update = sent.single()
            assertNull(update.nutrientReferenceSet)
            assertNull(update.customNutrientReferences)
        }

    @Test
    fun aServerWithoutReferenceValuesRefusingThemDoesNotFailTheSignIn() =
        runTest {
            queries.insertPreferences(
                json.encodeToString(preferences().copy(nutrientReferenceSet = "ch", customNutrientReferences = mapOf("vitaminD" to 20.0))),
            )
            insertDayProperties()
            stubHappyApi()
            val refused = ApiException("PATCH /api/preferences failed: HTTP 400", statusCode = 400)
            coEvery { api.updatePreferences(any()) } returns preferences() andThenThrows refused

            migrator.migrate()

            assertEquals(MigrationState.Completed, migrator.state.value)
            assertEquals(AppMode.SYNCED, appMode.mode.value)
            coVerifyOrder {
                api.updatePreferences(any())
                api.updatePreferences(any())
                api.setDayProperties("2024-01-15", true)
            }
            assertEquals(refused, reported.single().cause)
        }

    @Test
    fun migrateSendsTheRatingQuestionSwitchInAPatchOfItsOwn() =
        runTest {
            queries.insertPreferences(json.encodeToString(preferences().copy(showRatingPromptWidget = false)))
            stubHappyApi()
            val sent = mutableListOf<PreferencesUpdate>()
            coEvery { api.updatePreferences(capture(sent)) } returns preferences()

            migrator.migrate()

            assertEquals(2, sent.size)
            assertNull(sent[0].showRatingPromptWidget)
            assertEquals(PreferencesUpdate(showRatingPromptWidget = false), sent[1])
        }

    @Test
    fun migrateLeavesAnUntouchedRatingQuestionSwitchOut() =
        runTest {
            queries.insertPreferences(json.encodeToString(preferences().copy(showRatingPromptWidget = null)))
            stubHappyApi()
            val sent = mutableListOf<PreferencesUpdate>()
            coEvery { api.updatePreferences(capture(sent)) } returns preferences()

            migrator.migrate()

            assertFalse(json.encodeToString(sent.single()).contains("showRatingPromptWidget"))
        }

    @Test
    fun aServerWithoutTheRatingQuestionSwitchDoesNotFailTheSignIn() =
        runTest {
            queries.insertPreferences(json.encodeToString(preferences().copy(showRatingPromptWidget = false)))
            stubHappyApi()
            val refused = ApiException("PATCH /api/preferences failed: HTTP 400", statusCode = 400)
            coEvery { api.updatePreferences(any()) } returns preferences() andThenThrows refused

            migrator.migrate()

            assertEquals(MigrationState.Completed, migrator.state.value)
            assertEquals(refused, reported.single().cause)
        }

    @Test
    fun aServerErrorOnTheReferencePatchStillFailsTheSignIn() = assertReferencePatchFailureFailsTheSignIn(503)

    @Test
    fun anotherClientErrorOnTheReferencePatchStillFailsTheSignIn() = assertReferencePatchFailureFailsTheSignIn(409)

    private fun assertReferencePatchFailureFailsTheSignIn(status: Int) =
        runTest {
            queries.insertPreferences(json.encodeToString(preferences().copy(nutrientReferenceSet = "ch")))
            insertDayProperties()
            stubHappyApi()
            val failure = ApiException("PATCH /api/preferences failed: HTTP $status", statusCode = status)
            coEvery { api.updatePreferences(any()) } returns preferences() andThenThrows failure

            migrator.migrate()

            val state = migrator.state.value
            assertIs<MigrationState.Failed>(state)
            assertEquals(failure.message, state.message)
            assertEquals(AppMode.LOCAL, appMode.mode.value)
            coVerify(exactly = 2) { api.updatePreferences(any()) }
            coVerify(exactly = 0) { api.setDayProperties(any(), any()) }
            assertEquals(listOf<Throwable>(failure), reported)
        }

    // -------------------------------------------------------------------------------
    // Locally created recipes/supplements (Local mode) carry their ingredients
    // -------------------------------------------------------------------------------

    @Test
    fun migrateUploadsLocallyCreatedRecipeAndSupplementWithIngredients() =
        runTest {
            // Create everything through the repositories, exactly like the Local-mode UI.
            val foodRepo =
                com.bissbilanz.repository.FoodRepository(
                    api,
                    db,
                    cacheDb,
                    syncQueue,
                    json,
                    NoopErrorReporter(),
                    appMode,
                    mockk(relaxed = true),
                    mockk<ConnectivityProvider>(relaxed = true),
                    kotlinx.coroutines.Dispatchers.Unconfined,
                )
            val recipeRepo = com.bissbilanz.repository.RecipeRepository(api, db, cacheDb, syncQueue, json, NoopErrorReporter(), appMode)
            val supplementRepo =
                com.bissbilanz.repository.SupplementRepository(api, db, cacheDb, syncQueue, json, NoopErrorReporter(), appMode)

            val food =
                foodRepo.createFood(
                    FoodCreate(
                        name = "Rice",
                        servingSize = 100.0,
                        servingUnit = com.bissbilanz.api.generated.model.ServingUnit.g,
                        calories = 130.0,
                        protein = 2.7,
                        carbs = 28.0,
                        fat = 0.3,
                        fiber = 0.4,
                    ),
                )
            recipeRepo.createRecipe(
                RecipeCreate(
                    name = "Rice Bowl",
                    totalServings = 2.0,
                    ingredients =
                        listOf(
                            com.bissbilanz.api.generated.model
                                .RecipeIngredientInput(food.id, 200.0, com.bissbilanz.api.generated.model.ServingUnit.g),
                        ),
                ),
            )
            supplementRepo.createSupplement(
                SupplementCreate(
                    name = "Iron",
                    scheduleType = SupplementCreate.ScheduleType.daily,
                    ingredients =
                        listOf(
                            SupplementIngredientInput(
                                food =
                                    FoodCreate(
                                        name = "Iron",
                                        servingSize = 1.0,
                                        servingUnit = com.bissbilanz.api.generated.model.ServingUnit.g,
                                        calories = 0.0,
                                        protein = 0.0,
                                        carbs = 0.0,
                                        fat = 0.0,
                                        fiber = 0.0,
                                        ingredientsText = "14 mg",
                                    ),
                                servings = 1.0,
                                sortOrder = 0,
                            ),
                        ),
                ),
            )
            val captures = stubHappyApi()

            migrator.migrate()

            assertEquals(MigrationState.Completed, migrator.state.value)
            // The recipe create carried its ingredient, remapped to the server food id.
            val recipeCreate = captures.recipeCreates.single()
            assertEquals(listOf("srv-food-1"), recipeCreate.ingredients.map { it.foodId })
            assertEquals(listOf(200.0), recipeCreate.ingredients.map { it.quantity })
            // The supplement create rebuilt the inline backing food.
            val supplementIngredient =
                captures.supplementCreates
                    .single()
                    .ingredients
                    .single()
            assertEquals(null, supplementIngredient.foodId)
            assertEquals("Iron", supplementIngredient.food?.name)
            assertEquals("14 mg", supplementIngredient.food?.ingredientsText)
        }

    @Test
    fun migrateUploadsTheSupplementScheduleRuleInItsCanonicalForm() =
        runTest {
            insertSupplement(
                supplement(
                    "temp_supp-1",
                    foodId = "temp_food-a",
                    scheduleType = Supplement.ScheduleType.specific_days,
                    scheduleDays = listOf(1, 4),
                    scheduleStartDate = "2026-12-07",
                    scheduleRule = " rrule:freq=weekly;interval=2;byday=th,mo,mo ",
                ),
            )
            val captures = stubHappyApi()

            migrator.migrate()

            val create = captures.supplementCreates.single()
            assertEquals("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH", create.scheduleRule)
            assertEquals(SupplementCreate.ScheduleType.specific_days, create.scheduleType)
            assertEquals(listOf(1, 4), create.scheduleDays)
            assertEquals("2026-12-07", create.scheduleStartDate)
        }

    @Test
    fun migrateLeavesOutAScheduleRuleTheServerWouldRefuse() =
        runTest {
            val unreadable =
                listOf(
                    "FREQ=YEARLY",
                    "FREQ=WEEKLY",
                    "FREQ=MONTHLY;INTERVAL=13;BYMONTHDAY=1",
                    "FREQ=MONTHLY;BYMONTHDAY=32",
                    "FREQ=DAILY;COUNT=3",
                    "",
                )
            unreadable.forEachIndexed { index, rule ->
                insertSupplement(supplement("temp_supp-$index", foodId = "temp_food-a", scheduleRule = rule))
            }
            val captures = stubHappyApi()

            migrator.migrate()

            assertEquals(unreadable.size, captures.supplementCreates.size)
            assertTrue(captures.supplementCreates.all { it.scheduleRule == null })
            assertTrue(captures.supplementCreates.all { it.scheduleType == SupplementCreate.ScheduleType.daily })
        }

    @Test
    fun migrateUploadsASupplementWithoutARuleWithoutOne() =
        runTest {
            insertSupplement(supplement("temp_supp-1", foodId = "temp_food-a", scheduleType = Supplement.ScheduleType.every_other_day))
            val captures = stubHappyApi()

            migrator.migrate()

            val create = captures.supplementCreates.single()
            assertNull(create.scheduleRule)
            assertEquals(SupplementCreate.ScheduleType.every_other_day, create.scheduleType)
        }

    @Test
    fun migrateUploadsTheSupplementReminderTimes() =
        runTest {
            insertSupplement(supplement("temp_supp-1", foodId = "temp_food-a", reminderTimes = listOf("20:30", "08:00")))
            val captures = stubHappyApi()

            migrator.migrate()

            assertEquals(listOf("08:00", "20:30"), captures.supplementCreates.single().reminderTimes)
        }

    @Test
    fun migrateSendsOnlyReminderTimesTheServerAccepts() =
        runTest {
            insertSupplement(
                supplement(
                    "temp_supp-1",
                    foodId = "temp_food-a",
                    reminderTimes = listOf("9:00", "24:00", "08:60", "21:00", "21:00", "07:15", "noon"),
                ),
            )
            insertSupplement(supplement("temp_supp-2", foodId = "temp_food-a", reminderTimes = listOf("25:00", "x")))
            insertSupplement(supplement("temp_supp-3", foodId = "temp_food-a", reminderTimes = emptyList()))
            insertSupplement(supplement("temp_supp-4", foodId = "temp_food-a"))
            insertSupplement(
                supplement(
                    "temp_supp-5",
                    foodId = "temp_food-a",
                    reminderTimes = listOf("01:00", "02:00", "03:00", "04:00", "05:00", "06:00", "07:00", "08:00"),
                ),
            )
            val captures = stubHappyApi()

            migrator.migrate()

            val byRequest = captures.supplementCreates.map { it.reminderTimes }
            assertEquals(
                setOf(
                    listOf("07:15", "21:00"),
                    null,
                    listOf("01:00", "02:00", "03:00", "04:00", "05:00", "06:00"),
                ),
                byRequest.toSet(),
            )
            assertEquals(5, byRequest.size)
            assertEquals(3, byRequest.count { it == null })
        }

    @Test
    fun locallyCreatedRecipeCarriesPerServingMacrosBeforeMigration() =
        runTest {
            val foodRepo =
                com.bissbilanz.repository.FoodRepository(
                    api,
                    db,
                    cacheDb,
                    syncQueue,
                    json,
                    NoopErrorReporter(),
                    appMode,
                    mockk(relaxed = true),
                    mockk<ConnectivityProvider>(relaxed = true),
                    kotlinx.coroutines.Dispatchers.Unconfined,
                )
            val recipeRepo = com.bissbilanz.repository.RecipeRepository(api, db, cacheDb, syncQueue, json, NoopErrorReporter(), appMode)

            val food =
                foodRepo.createFood(
                    FoodCreate(
                        name = "Rice",
                        servingSize = 100.0,
                        servingUnit = com.bissbilanz.api.generated.model.ServingUnit.g,
                        calories = 130.0,
                        protein = 2.7,
                        carbs = 28.0,
                        fat = 0.3,
                        fiber = 0.4,
                    ),
                )
            val recipe =
                recipeRepo.createRecipe(
                    RecipeCreate(
                        name = "Rice Bowl",
                        totalServings = 2.0,
                        ingredients =
                            listOf(
                                com.bissbilanz.api.generated.model
                                    .RecipeIngredientInput(food.id, 200.0, com.bissbilanz.api.generated.model.ServingUnit.g),
                            ),
                    ),
                )

            // Server formula: SUM(macro * quantity / servingSize) / totalServings.
            assertEquals(130.0, recipe.calories)
            assertEquals(2.7, recipe.protein)
        }

    @Test
    fun migrateSkipsAndDropsIngredientLessRecipeAndSupplementInsteadOfBricking() =
        runTest {
            insertRecipe(
                RecipeDetail(
                    id = "temp_recipe-empty",
                    userId = "user-1",
                    name = "Shell",
                    totalServings = 1.0,
                    isFavorite = false,
                    imageUrl = null,
                    calories = 0.0,
                    protein = 0.0,
                    carbs = 0.0,
                    fat = 0.0,
                    fiber = 0.0,
                    ingredients = emptyList(),
                ),
            )
            insertSupplement(supplement("temp_supp-empty", foodId = "x").copy(ingredients = emptyList()))
            stubHappyApi()

            migrator.migrate()

            assertEquals(MigrationState.Completed, migrator.state.value)
            coVerify(exactly = 0) { api.createRecipe(any(), any(), any()) }
            coVerify(exactly = 0) { api.createSupplement(any(), any(), any()) }
            assertTrue(queries.selectAllRecipes().executeAsList().isEmpty())
            assertTrue(queries.selectAllSupplements().executeAsList().isEmpty())
        }

    // -------------------------------------------------------------------------------
    // Images
    // -------------------------------------------------------------------------------

    @Test
    fun migrateReuploadsALocalPhotoAndSendsTheServerUrl() =
        runTest {
            insertFood(TestFixtures.food(id = "temp_food-a", name = "Apple").copy(imageUrl = "file:///photos/local-a.jpg"))
            val captures = stubHappyApi()
            coEvery { api.uploadImage(any(), any(), any()) } returns "/uploads/srv-a.webp"

            migrator.migrate()

            assertEquals(MigrationState.Completed, migrator.state.value)
            assertEquals("/uploads/srv-a.webp", captures.foodCreates.single().imageUrl)
            coVerify { api.uploadImage("local-a.jpg", byteArrayOf(1, 2, 3), any()) }
        }

    @Test
    fun migrateReuploadsALocalPngPhotoWithItsOwnContentType() =
        runTest {
            insertFood(TestFixtures.food(id = "temp_food-a", name = "Apple").copy(imageUrl = "file:///photos/local-a.png"))
            stubHappyApi()
            coEvery { api.uploadImage(any(), any(), any(), any()) } returns "/uploads/srv-a.webp"

            migrator.migrate()

            coVerify { api.uploadImage("local-a.png", byteArrayOf(1, 2, 3), "image/png", any()) }
        }

    @Test
    fun migrateDropsAnUnreadableLocalPhotoInsteadOfStrandingTheFood() =
        runTest {
            migrator = migratorFor(db, localPhotoReader = { null })
            insertFood(TestFixtures.food(id = "temp_food-a", name = "Apple").copy(imageUrl = "file:///photos/gone.jpg"))
            val captures = stubHappyApi()

            migrator.migrate()

            assertEquals(MigrationState.Completed, migrator.state.value)
            assertNull(captures.foodCreates.single().imageUrl)
            coVerify(exactly = 0) { api.uploadImage(any(), any(), any()) }
        }

    @Test
    fun migrateSendsAnAlreadyServerHostedImageUrlUnchanged() =
        runTest {
            insertFood(TestFixtures.food(id = "temp_food-a", name = "Apple").copy(imageUrl = "/uploads/kept.webp"))
            val captures = stubHappyApi()

            migrator.migrate()

            assertEquals("/uploads/kept.webp", captures.foodCreates.single().imageUrl)
            coVerify(exactly = 0) { api.uploadImage(any(), any(), any()) }
        }

    @Test
    fun migrateUploadsRecipeStepsAndReuploadsTheirLocalPhotosOnce() =
        runTest {
            insertFood(TestFixtures.food(id = "temp_food-a", name = "Apple"))
            insertRecipe(
                recipeDetail("temp_recipe-1", foodId = "temp_food-a").copy(
                    steps =
                        listOf(
                            RecipeStep("temp_s2", 1, "Cook", "file:///photos/step-a.jpg"),
                            RecipeStep("temp_s1", 0, "Chop", "file:///photos/step-a.jpg"),
                            RecipeStep("temp_s3", 2, "Serve", "/uploads/kept.webp"),
                            RecipeStep("temp_s4", 3, "Rest", null),
                        ),
                ),
            )
            val captures = stubHappyApi()
            coEvery { api.uploadImage(any(), any(), any(), any()) } returns "/uploads/srv-step.webp"

            migrator.migrate()

            assertEquals(MigrationState.Completed, migrator.state.value)
            val steps = captures.recipeCreates.single().steps!!
            assertEquals(listOf("Chop", "Cook", "Serve", "Rest"), steps.map { it.text })
            assertEquals(
                listOf("/uploads/srv-step.webp", "/uploads/srv-step.webp", "/uploads/kept.webp", null),
                steps.map { it.imageUrl },
            )
            // Both steps point at one local file, uploaded once, as a step photo.
            coVerify(exactly = 1) { api.uploadImage("step-a.jpg", any(), any(), "recipe_step") }
        }

    @Test
    fun migrateDropsAnUnreadableStepPhotoButKeepsTheStep() =
        runTest {
            migrator = migratorFor(db, localPhotoReader = { null })
            insertFood(TestFixtures.food(id = "temp_food-a", name = "Apple"))
            insertRecipe(
                recipeDetail("temp_recipe-1", foodId = "temp_food-a").copy(
                    steps = listOf(RecipeStep("temp_s1", 0, "Chop", "file:///photos/gone.jpg")),
                ),
            )
            val captures = stubHappyApi()

            migrator.migrate()

            assertEquals(MigrationState.Completed, migrator.state.value)
            val step =
                captures.recipeCreates
                    .single()
                    .steps!!
                    .single()
            assertEquals("Chop", step.text)
            assertNull(step.imageUrl)
        }

    // -------------------------------------------------------------------------------
    // migrate(): 409 duplicate barcode + stable idempotency keys
    // -------------------------------------------------------------------------------

    @Test
    fun migrateAdoptsTheExistingServerFoodWhenTheBarcodeAlreadyExists() =
        runTest {
            val apple = TestFixtures.food(id = "temp_food-a", name = "Apple").copy(barcode = "4001234567890")
            insertFood(apple)
            insertEntry(entry("temp_entry-1", foodId = "temp_food-a", food = apple))
            stubHappyApi()
            coEvery { api.createFood(any(), any(), any()) } throws ApiException("duplicate barcode", 409)
            coEvery { api.getFoodByBarcode("4001234567890") } returns
                TestFixtures.food(id = "srv-existing", name = "Apple (server)").copy(barcode = "4001234567890")

            migrator.migrate()

            assertEquals(MigrationState.Completed, migrator.state.value)
            assertEquals(listOf("srv-existing"), queries.selectAllFoods().executeAsList().map { it.id })
            // The local entry now points at the food that already lived on the account.
            val entryCreates = mutableListOf<EntryCreate>()
            coVerify { api.createEntry(capture(entryCreates), any(), any()) }
            assertEquals("srv-existing", entryCreates.single().foodId)
            coVerify(exactly = 1) { api.createFood(any(), any(), any()) }
        }

    @Test
    fun migrateKeepsTheFoodWithoutItsBarcodeWhenTheOwnerCannotBeLookedUp() =
        runTest {
            insertFood(TestFixtures.food(id = "temp_food-a", name = "Apple").copy(barcode = "4001234567890"))
            val creates = mutableListOf<FoodCreate>()
            stubHappyApi()
            coEvery { api.createFood(capture(creates), any(), any()) } answers {
                if (creates.last().barcode != null) throw ApiException("duplicate barcode", 409)
                TestFixtures.food(id = "srv-food-1", name = creates.last().name)
            }
            coEvery { api.getFoodByBarcode(any()) } returns null

            migrator.migrate()

            assertEquals(MigrationState.Completed, migrator.state.value)
            assertEquals(listOf("4001234567890", null), creates.map { it.barcode })
            assertEquals(listOf("srv-food-1"), queries.selectAllFoods().executeAsList().map { it.id })
        }

    @Test
    fun migrateRethrowsA409ThatIsNotABarcodeConflict() =
        runTest {
            insertFood(TestFixtures.food(id = "temp_food-a", name = "Apple"))
            stubHappyApi()
            coEvery { api.createFood(any(), any(), any()) } throws ApiException("conflict", 409)

            migrator.migrate()

            assertIs<MigrationState.Failed>(migrator.state.value)
            coVerify(exactly = 0) { api.getFoodByBarcode(any()) }
        }

    @Test
    fun resumeAfterACrashReusesTheIdempotencyKeyOfTheRowThatMayHaveCommitted() =
        runTest {
            val apple = TestFixtures.food(id = "temp_food-a", name = "Apple")
            insertFood(apple)
            insertEntry(entry("temp_entry-1", foodId = "temp_food-a", food = apple))
            stubHappyApi()
            val entryKeys = mutableListOf<String?>()
            val foodKeys = mutableListOf<String?>()
            coEvery { api.createFood(any(), captureNullable(foodKeys), any()) } returns
                TestFixtures.food(id = "srv-food-1", name = "Apple")
            // The first attempt reaches the server but the response is lost: the local row
            // stays temp_, exactly the state a crash right after the request leaves behind.
            coEvery { api.createEntry(any(), captureNullable(entryKeys), any()) } throws
                RuntimeException("connection lost after send")

            migrator.migrate()
            assertIs<MigrationState.Failed>(migrator.state.value)

            coEvery { api.createEntry(any(), captureNullable(entryKeys), any()) } answers {
                serverEntry("srv-entry-1", foodId = "srv-food-1")
            }
            migrator.migrate()

            assertEquals(MigrationState.Completed, migrator.state.value)
            assertEquals(2, entryKeys.size)
            assertTrue(entryKeys.all { !it.isNullOrBlank() })
            assertEquals(entryKeys[0], entryKeys[1])
            // Different rows never share a key.
            assertTrue(foodKeys.single() != entryKeys[0])
        }

    @Test
    fun idempotencyKeysAreFreshForANewMigrationCycle() =
        runTest {
            insertFood(TestFixtures.food(id = "temp_food-a", name = "Apple"))
            stubHappyApi()
            val keys = mutableListOf<String?>()
            coEvery { api.createFood(any(), captureNullable(keys), any()) } throws RuntimeException("offline")

            migrator.migrate()
            migrator.resetNormalization()
            migrator.migrate()

            assertEquals(2, keys.size)
            assertTrue(keys[0] != keys[1])
        }

    // -------------------------------------------------------------------------------
    // resetNormalization()
    // -------------------------------------------------------------------------------

    @Test
    fun resetNormalizationClearsTheMarker() {
        cacheQueries.upsertSyncMeta("migration_normalized", "2024-01-15T00:00:00Z")

        migrator.resetNormalization()

        assertNull(cacheQueries.selectSyncMeta("migration_normalized").executeAsOneOrNull())
    }

    // -------------------------------------------------------------------------------
    // Failure containment
    // -------------------------------------------------------------------------------

    @Test
    fun migrateFailsGracefullyWhenPlanThrows() =
        runTest {
            val driver = JdbcSqliteDriver(JdbcSqliteDriver.IN_MEMORY)
            UserDataDatabase.Schema.create(driver)
            driver.execute(null, "DROP TABLE CachedFood", 0)
            val brokenMigrator = migratorFor(UserDataDatabase(driver))

            // Must not throw — a DB error surfaces as Failed state, not a crash.
            brokenMigrator.migrate()

            assertIs<MigrationState.Failed>(brokenMigrator.state.value)
        }

    // -------------------------------------------------------------------------------
    // API stubbing
    // -------------------------------------------------------------------------------

    private class ApiCaptures(
        val foodCreates: MutableList<FoodCreate>,
        val recipeCreates: MutableList<RecipeCreate>,
        val entryCreates: MutableList<EntryCreate>,
        val supplementCreates: MutableList<SupplementCreate>,
    )

    /** Stubs every create endpoint to succeed with `srv-…` ids, capturing the payloads. */
    private fun stubHappyApi(): ApiCaptures {
        val foodCreates = mutableListOf<FoodCreate>()
        val recipeCreates = mutableListOf<RecipeCreate>()
        val entryCreates = mutableListOf<EntryCreate>()
        val supplementCreates = mutableListOf<SupplementCreate>()
        coEvery { api.createFood(capture(foodCreates), any(), any()) } answers {
            TestFixtures.food(id = "srv-food-${foodCreates.size}", name = foodCreates.last().name)
        }
        coEvery { api.createRecipe(capture(recipeCreates), any(), any()) } answers {
            recipeDetail(
                id = "srv-recipe-${recipeCreates.size}",
                foodId =
                    recipeCreates
                        .last()
                        .ingredients
                        .firstOrNull()
                        ?.foodId ?: "srv-food-1",
                name = recipeCreates.last().name,
            )
        }
        coEvery { api.createEntry(capture(entryCreates), any(), any()) } answers {
            serverEntry(
                id = "srv-entry-${entryCreates.size}",
                foodId = entryCreates.last().foodId,
                recipeId = entryCreates.last().recipeId,
            )
        }
        coEvery { api.createWeightEntry(any(), any(), any()) } returns weightEntry("srv-weight-1")
        coEvery { api.createSleepEntry(any(), any(), any()) } returns sleepEntry("srv-sleep-1")
        coEvery { api.createSupplement(capture(supplementCreates), any(), any()) } answers {
            supplement(
                id = "srv-supp-${supplementCreates.size}",
                foodId =
                    supplementCreates
                        .last()
                        .ingredients
                        .firstOrNull()
                        ?.foodId ?: "srv-food-1",
            )
        }
        coEvery { api.logSupplement(any(), any(), any(), any()) } answers {
            SupplementLog(
                supplementId = firstArg(),
                date = secondArg() ?: "2024-01-15",
                takenAt = "2024-01-15T08:00:00Z",
                entryIds = emptyList(),
            )
        }
        coEvery { api.setGoals(any()) } answers { firstArg() }
        coEvery { api.updatePreferences(any()) } returns preferences()
        coEvery { api.setDayProperties(any(), any()) } answers {
            DayProperties(
                date = firstArg(),
                isFastingDay = secondArg(),
                notes = null,
                waterMl = null,
                activityCalories = null,
                activityNote = null,
                activityCaloriesSource = null,
            )
        }
        return ApiCaptures(foodCreates, recipeCreates, entryCreates, supplementCreates)
    }

    // -------------------------------------------------------------------------------
    // Fixtures + row insertion (mirrors how the repositories cache rows)
    // -------------------------------------------------------------------------------

    private fun insertFood(food: Food) {
        queries.insertFood(
            id = food.id,
            name = food.name,
            brand = food.brand,
            calories = food.calories,
            protein = food.protein,
            carbs = food.carbs,
            fat = food.fat,
            fiber = food.fiber,
            isFavorite = if (food.isFavorite) 1L else 0L,
            barcode = food.barcode,
            jsonData = json.encodeToString(food),
            rating = food.rating?.toLong(),
        )
    }

    private fun recipeDetail(
        id: String,
        foodId: String,
        name: String = "Recipe",
    ) = RecipeDetail(
        id = id,
        userId = "user-1",
        name = name,
        totalServings = 4.0,
        isFavorite = false,
        imageUrl = null,
        calories = 100.0,
        protein = 10.0,
        carbs = 12.0,
        fat = 5.0,
        fiber = 2.0,
        ingredients =
            listOf(
                RecipeIngredient(
                    foodId = foodId,
                    quantity = 100.0,
                    servingUnit = RecipeIngredient.ServingUnit.g,
                    sortOrder = 0,
                ),
            ),
    )

    private fun insertRecipe(recipe: RecipeDetail) {
        queries.insertRecipe(
            id = recipe.id,
            name = recipe.name,
            totalServings = recipe.totalServings,
            isFavorite = if (recipe.isFavorite) 1L else 0L,
            calories = recipe.calories,
            protein = recipe.protein,
            carbs = recipe.carbs,
            fat = recipe.fat,
            fiber = recipe.fiber,
            jsonData = json.encodeToString(recipe),
        )
    }

    private fun entry(
        id: String,
        foodId: String? = null,
        recipeId: String? = null,
        food: Food? = null,
        recipe: RecipeDetail? = null,
    ) = Entry(
        id = id,
        foodId = foodId,
        recipeId = recipeId,
        date = "2024-01-15",
        mealType = "lunch",
        servings = 1.0,
        food = food,
        recipe = recipe,
    )

    private fun serverEntry(
        id: String,
        foodId: String? = null,
        recipeId: String? = null,
    ) = Entry(
        id = id,
        userId = "user-1",
        foodId = foodId,
        recipeId = recipeId,
        date = "2024-01-15",
        mealType = "lunch",
        servings = 1.0,
        createdAt = "2024-01-15T12:00:00Z",
        updatedAt = "2024-01-15T12:00:00Z",
    )

    private fun insertEntry(entry: Entry) {
        queries.insertEntry(
            id = entry.id,
            date = entry.date,
            mealType = entry.mealType,
            servings = entry.servings,
            foodId = entry.foodId,
            recipeId = entry.recipeId,
            foodName = entry.food?.name ?: entry.recipe?.name,
            calories = 0.0,
            protein = 0.0,
            carbs = 0.0,
            fat = 0.0,
            fiber = 0.0,
            jsonData = json.encodeToString(entry),
            loggedAt = null,
            plannedMealId = null,
        )
    }

    private fun plannedMeal(
        id: String,
        leftoverOfId: String? = null,
        foodId: String? = null,
    ) = PlannedMeal(
        id = id,
        date = "2024-01-15",
        mealType = "Lunch",
        foodId = foodId,
        recipeId = null,
        servings = 1.0,
        people = 1,
        cookedServings = null,
        leftoverOfId = leftoverOfId,
        quickName = null,
        quickCalories = null,
        quickProtein = null,
        quickCarbs = null,
        quickFat = null,
        quickFiber = null,
        name = "Porridge",
        calories = 100.0,
        protein = 1.0,
        carbs = 2.0,
        fat = 3.0,
        fiber = 4.0,
        servingSize = 100.0,
        brand = null,
        servingUnit = null,
        recipeServings = null,
        imageUrl = null,
        rating = null,
        logged = false,
        createdAt = "2024-01-15T00:00:00Z",
        updatedAt = "2024-01-15T00:00:00Z",
    )

    private fun insertPlannedMeal(meal: PlannedMeal) {
        queries.insertPlannedMeal(meal.id, meal.date, json.encodeToString(meal))
    }

    private fun weightEntry(id: String) =
        WeightEntry(
            id = id,
            userId = "user-1",
            weightKg = 80.0,
            entryDate = "2024-01-15",
            notes = null,
            loggedAt = "2024-01-15T08:00:00Z",
        )

    private fun insertWeight(weight: WeightEntry) {
        queries.insertWeightEntry(
            id = weight.id,
            entryDate = weight.entryDate,
            weightKg = weight.weightKg,
            loggedAt = weight.loggedAt,
            jsonData = json.encodeToString(weight),
        )
    }

    private fun sleepEntry(id: String) =
        SleepEntry(
            id = id,
            userId = "user-1",
            entryDate = "2024-01-15",
            durationMinutes = 480,
            quality = 4.0,
            bedtime = null,
            wakeTime = null,
            wakeUps = null,
            sleepLatencyMinutes = null,
            deepSleepMinutes = null,
            lightSleepMinutes = null,
            remSleepMinutes = null,
            source = null,
            notes = null,
            loggedAt = "2024-01-15T08:00:00Z",
        )

    private fun insertSleep(sleep: SleepEntry) {
        queries.insertSleepEntry(
            id = sleep.id,
            entryDate = sleep.entryDate,
            durationMinutes = sleep.durationMinutes.toLong(),
            quality = sleep.quality.toLong(),
            loggedAt = sleep.loggedAt,
            jsonData = json.encodeToString(sleep),
        )
    }

    private fun supplement(
        id: String,
        foodId: String,
        scheduleType: Supplement.ScheduleType = Supplement.ScheduleType.daily,
        scheduleDays: List<Int>? = null,
        scheduleStartDate: String? = null,
        scheduleRule: String? = null,
        reminderTimes: List<String>? = null,
    ) = Supplement(
        id = id,
        userId = "user-1",
        name = "Supp",
        scheduleType = scheduleType,
        scheduleDays = scheduleDays,
        scheduleStartDate = scheduleStartDate,
        scheduleRule = scheduleRule,
        reminderTimes = reminderTimes,
        isActive = true,
        sortOrder = 0,
        timeOfDay = null,
        ingredients =
            listOf(
                SupplementIngredient(
                    id = "si-1",
                    supplementId = id,
                    foodId = foodId,
                    servings = 1.0,
                    sortOrder = 0,
                    food =
                        SupplementBackingFood(
                            id = foodId,
                            name = "Backing",
                            brand = null,
                            kind = "supplement",
                            servingSize = 1.0,
                            servingUnit = "g",
                            calories = 0.0,
                            protein = 0.0,
                            carbs = 0.0,
                            fat = 0.0,
                            fiber = 0.0,
                        ),
                ),
            ),
    )

    private fun insertSupplement(supplement: Supplement) {
        queries.insertSupplement(
            id = supplement.id,
            name = supplement.name,
            isActive = if (supplement.isActive) 1L else 0L,
            sortOrder = supplement.sortOrder.toLong(),
            jsonData = json.encodeToString(supplement),
        )
    }

    private fun insertSupplementLog(
        supplementId: String,
        date: String = "2024-01-15",
    ) {
        queries.insertSupplementLog(
            id = "$supplementId-$date",
            supplementId = supplementId,
            date = date,
            takenAt = "${date}T08:00:00Z",
        )
    }

    private fun insertGoals() {
        queries.insertGoals(2000.0, 150.0, 250.0, 65.0, 30.0, 72.5, "2025-06-01", 2300.0, 50.0)
    }

    private fun preferences() =
        Preferences(
            showChartWidget = true,
            showFavoritesWidget = true,
            showSupplementsWidget = false,
            showWeightWidget = true,
            showMealBreakdownWidget = true,
            showTopFoodsWidget = false,
            showSleepWidget = true,
            showFastingWidget = true,
            showDayPropertiesWidget = true,
            showWaterWidget = true,
            showActivityWidget = true,
            showNotesWidget = true,
            showRecipeSuggestionsWidget = true,
            widgetOrder = listOf("chart"),
            mealOrder = listOf("breakfast", "lunch"),
            startPage = "dashboard",
            favoriteTapAction = "log",
            favoriteMealAssignmentMode = "auto",
            visibleNutrients = listOf("calories"),
            waterGoalMl = 2000,
            locale = "en",
            timeZone = "UTC",
            favoriteMealTimeframes = emptyList(),
            activityGoalAdjustment = false,
            activityCreditPercent = 100,
            aiTaskProcessor = Preferences.AiTaskProcessor.assistant,
            aiTaskAutoLog = false,
        )

    private fun insertPreferences() {
        queries.insertPreferences(json.encodeToString(preferences()))
    }

    private fun insertWorkout(id: String) {
        val row = """{"id":"$id","date":"2024-01-15","endedAt":null,"doc":{"rev":3},"updatedAt":"2024-01-15T17:00:00.000Z"}"""
        queries.insertTraining("session", id, "2024-01-15", "2024-01-15T17:00:00.000Z", row)
    }

    private fun insertDayProperties(date: String = "2024-01-15") {
        queries.upsertDayProperties(date, 1L, null, null, null, null, null)
    }

    private fun foodRecent(id: String) =
        FoodRecent(
            id = id,
            userId = "user-1",
            name = "Recent Food",
            brand = null,
            servingSize = 100.0,
            servingUnit = FoodRecent.ServingUnit.g,
            calories = 100.0,
            protein = 10.0,
            carbs = 10.0,
            fat = 5.0,
            fiber = 1.0,
            barcode = null,
            isFavorite = false,
            imageUrl = null,
            lastServings = 1.0,
            lastUsedAt = null,
            logCount = 1,
        )
}
