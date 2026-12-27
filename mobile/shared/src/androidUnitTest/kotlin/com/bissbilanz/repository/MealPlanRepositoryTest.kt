package com.bissbilanz.repository

import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.generated.model.EntryCreate
import com.bissbilanz.api.generated.model.PlannedMealUpdate
import com.bissbilanz.api.generated.model.PlannedMealUpsert
import com.bissbilanz.api.generated.model.RecipeDetail
import com.bissbilanz.api.generated.model.RecipeIngredient
import com.bissbilanz.mealplan.PlanMeal
import com.bissbilanz.mealplan.rebuildShoppingList
import com.bissbilanz.mealplan.toPlan
import com.bissbilanz.mode.AppMode
import com.bissbilanz.sync.ConnectivityProvider
import com.bissbilanz.sync.SyncManager
import com.bissbilanz.sync.SyncOperation
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.test.NoopErrorReporter
import com.bissbilanz.test.TestFixtures
import com.bissbilanz.test.appModeManager
import com.bissbilanz.test.fixedServerConfig
import com.bissbilanz.test.inMemoryCacheDatabase
import com.bissbilanz.test.inMemoryUserDataDatabase
import com.bissbilanz.test.signedInAuthManager
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.client.engine.mock.toByteArray
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.encodeToString
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

private const val MONDAY = "2026-12-28"
private const val SUNDAY = "2027-01-03"

class MealPlanRepositoryTest {
    private val requests = mutableListOf<Pair<String, String>>()
    private val responses = mutableMapOf<String, Pair<HttpStatusCode, String>>()
    private val api =
        BissbilanzApi(
            serverConfig = fixedServerConfig("https://api.example.com"),
            authManager = signedInAuthManager(),
            engine =
                MockEngine { request ->
                    val key = "${request.method.value} ${request.url.encodedPath}"
                    requests += key to request.body.toByteArray().decodeToString()
                    val (status, body) = responses[key] ?: (HttpStatusCode.InternalServerError to """{"error":"unscripted"}""")
                    respond(body, status, headersOf("Content-Type", "application/json"))
                },
        )
    private val json = api.json
    private val db = inMemoryUserDataDatabase()
    private val cacheDb = inMemoryCacheDatabase()
    private val synced = appModeManager(AppMode.SYNCED)
    private val queue = SyncQueue(cacheDb, json, synced)
    private val meals = MealPlanRepository(api, db, queue, json, NoopErrorReporter(), synced)
    private val entries = EntryRepository(api, db, cacheDb, queue, json, NoopErrorReporter(), synced)
    private val recipes = RecipeRepository(api, db, cacheDb, queue, json, NoopErrorReporter(), synced)
    private val shopping = ShoppingRepository(api, db, queue, json, NoopErrorReporter(), synced, recipes)

    private fun cacheFood() {
        val food = TestFixtures.food("f1", "Skyr").copy(calories = 100.0, servingSize = 180.0)
        db.userDataDatabaseQueries.insertFood(
            id = food.id,
            name = food.name,
            brand = food.brand,
            calories = food.calories,
            protein = food.protein,
            carbs = food.carbs,
            fat = food.fat,
            fiber = food.fiber,
            isFavorite = 0L,
            barcode = null,
            jsonData = json.encodeToString(food),
            rating = null,
        )
    }

    private suspend fun operations() = queue.all().map { it.operation }

    @Test
    fun aMealIsFilledFromTheLocalFoodAndQueued() =
        runBlocking {
            cacheFood()
            val meal = meals.add(PlannedMealUpsert(date = MONDAY, mealType = "Lunch", foodId = "f1", servings = 2.0))

            assertEquals("Skyr", meal.name)
            assertEquals(100.0, meal.calories)
            assertEquals(180.0, meal.servingSize)
            assertEquals(listOf(meal), meals.meals(MONDAY, SUNDAY).first())
            assertEquals(meal.id, operations().filterIsInstance<SyncOperation.UpsertPlannedMeal>().single().id)
        }

    @Test
    fun aNewSourceReplacesTheOldOneAndClearedFieldsAreSent() =
        runBlocking {
            cacheFood()
            val meal =
                meals.add(PlannedMealUpsert(date = MONDAY, mealType = "Lunch", foodId = "f1", cookedServings = 4.0))
            val quick =
                meals.update(
                    meal.id,
                    PlannedMealUpdate(quickName = "Fondue", quickCalories = 900.0),
                    setOf(PlannedMealField.COOKED_SERVINGS),
                )!!

            assertNull(quick.foodId)
            assertNull(quick.cookedServings)
            assertEquals("Fondue", quick.name)
            assertEquals(900.0, quick.calories)
            assertNull(quick.servingSize)

            val renamed = meals.update(meal.id, PlannedMealUpdate(people = 3))!!
            assertEquals("Fondue", renamed.quickName)
            assertEquals(900.0, renamed.quickCalories)
            val sent = operations().filterIsInstance<SyncOperation.UpdatePlannedMeal>().first()
            assertEquals(listOf("cookedServings"), sent.clearedKeys)
            assertNull(meals.update("missing", PlannedMealUpdate(people = 2)))
        }

    @Test
    fun deletingACookingMealFreesItsLeftoversAndDropsItsQueuedWrites() =
        runBlocking {
            val cook = meals.add(PlannedMealUpsert(date = MONDAY, mealType = "Dinner", quickName = "Curry"))
            val rest =
                meals.add(
                    PlannedMealUpsert(date = "2026-12-29", mealType = "Lunch", quickName = "Curry", leftoverOfId = cook.id),
                )

            meals.delete(cook.id)

            assertNull(meals.meal(cook.id))
            assertNull(meals.meal(rest.id)!!.leftoverOfId)
            val forCook = operations().filter { it.affectedId == cook.id }
            assertEquals(listOf<SyncOperation>(SyncOperation.DeletePlannedMeal(cook.id)), forCook)
        }

    @Test
    fun anEntryOfAPlannedMealMarksItLoggedUntilItIsDeleted() =
        runBlocking {
            val meal = meals.add(PlannedMealUpsert(date = MONDAY, mealType = "Dinner", quickName = "Curry"))
            val entry =
                entries.createEntry(
                    EntryCreate(mealType = "Dinner", servings = 1.0, date = MONDAY, quickName = "Curry", plannedMealId = meal.id),
                )

            assertTrue(
                meals
                    .meals(MONDAY, MONDAY)
                    .first()
                    .single()
                    .logged,
            )
            assertTrue(meals.meal(meal.id)!!.logged)

            entries.deleteEntry(entry.id)

            assertFalse(meals.mealsOnce(MONDAY, MONDAY).single().logged)
        }

    @Test
    fun undoingADeletedEntryKeepsItsPlannedMealAndCopyingTheDayDoesNot() =
        runBlocking {
            val meal = meals.add(PlannedMealUpsert(date = MONDAY, mealType = "Dinner", quickName = "Curry"))
            val entry =
                entries.createEntry(
                    EntryCreate(mealType = "Dinner", servings = 1.0, date = MONDAY, quickName = "Curry", plannedMealId = meal.id),
                )
            entries.deleteEntry(entry.id)

            val restored = entries.restoreEntry(entry)

            assertEquals(meal.id, restored.plannedMealId)
            assertTrue(meals.meal(meal.id)!!.logged)

            entries.copyEntries(MONDAY, "2026-12-29")

            val copies = queue.all().map { it.operation }.filterIsInstance<SyncOperation.CreateEntry>()
            val copy = json.decodeFromString<EntryCreate>(copies.last().body)
            assertNull(copy.plannedMealId)
            assertEquals("2026-12-29", copy.date)
        }

    @Test
    fun anotherDishUnlinksLeftoversAndALeftoverOfALeftoverPointsToTheCook() =
        runBlocking {
            val cook =
                meals.add(PlannedMealUpsert(date = MONDAY, mealType = "Dinner", quickName = "Curry", cookedServings = 4.0))
            val rest =
                meals.add(
                    PlannedMealUpsert(date = "2026-12-29", mealType = "Lunch", quickName = "Curry", leftoverOfId = cook.id),
                )
            val again =
                meals.add(
                    PlannedMealUpsert(date = "2026-12-30", mealType = "Lunch", quickName = "Curry", leftoverOfId = rest.id),
                )
            assertEquals(cook.id, again.leftoverOfId)

            // A new text for a note is still the same dish.
            val renamed = meals.update(cook.id, PlannedMealUpdate(quickName = "Red curry", quickCalories = 500.0))!!
            assertEquals(4.0, renamed.cookedServings)
            assertEquals(cook.id, meals.meal(rest.id)!!.leftoverOfId)

            cacheFood()
            val swapped = meals.update(cook.id, PlannedMealUpdate(foodId = "f1"))!!
            assertNull(swapped.cookedServings)
            assertNull(meals.meal(rest.id)!!.leftoverOfId)
            assertNull(meals.meal(again.id)!!.leftoverOfId)
        }

    @Test
    fun copyingAWeekFillsOnlyEmptySlots() =
        runBlocking {
            meals.add(PlannedMealUpsert(date = MONDAY, mealType = "Dinner", quickName = "Curry"))
            meals.add(PlannedMealUpsert(date = "2026-12-29", mealType = "Dinner", quickName = "Soup"))
            meals.add(PlannedMealUpsert(date = "2027-01-05", mealType = "Dinner", quickName = "Taken"))

            val copied = meals.copyWeek(MONDAY, "2027-01-04")

            assertEquals(1, copied)
            assertEquals(
                listOf("Curry", "Taken"),
                meals.mealsOnce("2027-01-04", "2027-01-10").map { it.name },
            )
        }

    @Test
    fun aRefreshReplacesTheRangeButKeepsUnsentChanges() =
        runBlocking {
            val pending = meals.add(PlannedMealUpsert(date = MONDAY, mealType = "Dinner", quickName = "Mine"))
            val stale = pending.copy(id = "stale", name = "Gone elsewhere")
            db.userDataDatabaseQueries.insertPlannedMeal(stale.id, stale.date, json.encodeToString(stale))
            val server = pending.copy(id = "server", name = "From the server")
            responses["GET /api/meal-plan"] =
                HttpStatusCode.OK to """{"meals":[${json.encodeToString(server)},${json.encodeToString(pending.copy(name = "Old"))}]}"""

            meals.refresh(MONDAY, SUNDAY)

            assertEquals(setOf("Mine", "From the server"), meals.mealsOnce(MONDAY, SUNDAY).map { it.name }.toSet())
        }

    @Test
    fun localModeNeitherFetchesNorQueues() =
        runBlocking {
            val local = appModeManager(AppMode.LOCAL)
            val localQueue = SyncQueue(cacheDb, json, local)
            val plan = MealPlanRepository(api, db, localQueue, json, NoopErrorReporter(), local)
            val list = ShoppingRepository(api, db, localQueue, json, NoopErrorReporter(), local, recipes)

            plan.add(PlannedMealUpsert(date = MONDAY, mealType = "Dinner", quickName = "Curry"))
            plan.refresh(MONDAY, SUNDAY)
            list.addOwn("2 Zitronen")
            list.refresh()

            assertTrue(requests.isEmpty())
            assertTrue(localQueue.all().isEmpty())
            assertEquals(1, list.itemsOnce().size)
        }

    @Test
    fun anEntryWaitsForItsPlannedMealToUpload() =
        runBlocking {
            val meal = meals.add(PlannedMealUpsert(date = MONDAY, mealType = "Dinner", quickName = "Curry"))
            entries.createEntry(
                EntryCreate(mealType = "Dinner", servings = 1.0, date = MONDAY, quickName = "Curry", plannedMealId = meal.id),
            )
            val connectivity = mockk<ConnectivityProvider>()
            every { connectivity.isOnline } returns MutableStateFlow(true)

            SyncManager(queue, connectivity, api, db, json, NoopErrorReporter(), synced).syncPendingQueue()

            // The meal failed with a 500, so the entry must not go ahead of it.
            assertEquals(listOf("POST /api/meal-plan"), requests.map { it.first })
            assertEquals(2, queue.all().size)
        }

    @Test
    fun aPlannedMealIsLoggedOnce() =
        runBlocking {
            val meal = meals.add(PlannedMealUpsert(date = MONDAY, mealType = "Dinner", quickName = "Curry"))
            val entry =
                EntryCreate(mealType = "Dinner", servings = 1.0, date = MONDAY, quickName = "Curry", plannedMealId = meal.id)

            val first = entries.createEntry(entry)
            val second = entries.createEntry(entry)

            assertEquals(first.id, second.id)
            assertEquals(1, operations().filterIsInstance<SyncOperation.CreateEntry>().size)
        }

    @Test
    fun namesAreCutToWhatTheServerTakes() =
        runBlocking {
            val meal = meals.add(PlannedMealUpsert(date = MONDAY, mealType = "Dinner", quickName = "x".repeat(300)))
            val item = shopping.addOwn("y".repeat(300))!!

            assertEquals(200, meal.quickName!!.length)
            assertEquals(200, item.name.length)
            assertEquals(200, item.key.length)
        }

    @Test
    fun theListAsksForTheRecipeAsItIsNow() =
        runBlocking {
            cacheFood()
            val recipe =
                RecipeDetail(
                    id = "r1",
                    userId = "u",
                    name = "Bowl",
                    totalServings = 2.0,
                    isFavorite = false,
                    imageUrl = null,
                    calories = 100.0,
                    protein = 0.0,
                    carbs = 0.0,
                    fat = 0.0,
                    fiber = 0.0,
                    ingredients = listOf(RecipeIngredient("f1", 100.0, RecipeIngredient.ServingUnit.g, 0)),
                )
            db.userDataDatabaseQueries.insertRecipe(
                id = recipe.id,
                name = recipe.name,
                totalServings = recipe.totalServings,
                isFavorite = 0L,
                calories = recipe.calories,
                protein = recipe.protein,
                carbs = recipe.carbs,
                fat = recipe.fat,
                fiber = recipe.fiber,
                jsonData = json.encodeToString(recipe),
            )
            responses["GET /api/recipes/r1"] = HttpStatusCode.InternalServerError to """{"error":"down"}"""
            val meal = PlanMeal(id = "m", date = MONDAY, mealType = "Dinner", recipeId = "r1", name = "Bowl")

            shopping.sources(listOf(meal))
            assertTrue(requests.isEmpty())
            val offline = shopping.sources(listOf(meal), fresh = true)

            assertEquals(listOf("GET /api/recipes/r1"), requests.map { it.first })
            assertEquals(listOf("r1"), offline.recipes.map { it.id })
        }

    @Test
    fun theListIsEditedRememberedAndTicked() =
        runBlocking {
            val item = shopping.addOwn("500 g Kartoffeln")!!
            assertNull(shopping.addOwn("  "))

            shopping.setChecked(listOf(item.id, "missing"), true)
            shopping.edit(item.id, "Kartoffeln neu", null, "g", 3.0, "order:beck")

            val edited = shopping.itemsOnce().single()
            assertTrue(edited.checked)
            assertEquals("kartoffeln neu", edited.key)
            assertNull(edited.amount)
            assertNull(edited.unit)
            val update = operations().filterIsInstance<SyncOperation.UpdateShoppingItem>().last()
            assertEquals(listOf("amount", "unit"), update.clearedKeys)
            // An own item remembers its department only.
            val pref = shopping.prefs().first().single()
            assertEquals("order:beck", pref.category)
            assertNull(pref.name)

            shopping.stillHave(item.id)
            assertTrue(shopping.items().first().isEmpty())
            assertEquals(true, shopping.prefsOnce().single().pantry)
            shopping.setPref(pref.key, cleared = setOf("category"))
            assertNull(shopping.prefsOnce().single().category)
        }

    @Test
    fun aListIsBuiltFromThePlanAndWhatItLacksIsNamed() =
        runBlocking {
            cacheFood()
            val skyr = meals.add(PlannedMealUpsert(date = MONDAY, mealType = "Snacks", foodId = "f1"))
            val unknown =
                skyr.copy(id = "m2", foodId = null, recipeId = "r-unknown", name = "Rotes Curry")

            val sources = shopping.sources(listOf(skyr.toPlan(), unknown.toPlan()))

            assertEquals(listOf("Rotes Curry"), sources.missing)
            assertEquals(listOf("Skyr"), sources.foods.map { it.name })

            val input =
                com.bissbilanz.mealplan.ShoppingInput(MONDAY, SUNDAY, listOf(skyr.toPlan()), sources.foods)
            shopping.apply(rebuildShoppingList(input, MONDAY, emptyList(), listOf("a")))
            val created = shopping.itemsOnce().single()
            assertEquals(180.0, created.amount)

            val more = input.copy(meals = listOf(skyr.toPlan().copy(servings = 2.0)))
            shopping.apply(rebuildShoppingList(more, MONDAY, listOf(created), listOf("b")))
            assertEquals(360.0, shopping.itemsOnce().single().amount)

            shopping.apply(rebuildShoppingList(input.copy(meals = emptyList()), MONDAY, shopping.itemsOnce(), emptyList()))
            assertTrue(shopping.itemsOnce().isEmpty())
        }

    @Test
    fun aListRefreshKeepsUnsentItems() =
        runBlocking {
            val mine = shopping.addOwn("Milch")!!
            responses["GET /api/shopping"] =
                HttpStatusCode.OK to
                """{"items":[{"id":"s","name":"Brot","key":"brot","amount":null,"unit":null,"count":null,"category":"bakery",
                "fromPlan":false,"uses":[],"checked":false,"createdAt":"2026-12-27T00:00:00Z","updatedAt":"2026-12-27T00:00:00Z"}],
                "prefs":[{"key":"name:brot","name":null,"category":null,"pantry":true}]}"""

            shopping.refresh()

            assertEquals(setOf("s", mine.id), shopping.itemsOnce().map { it.id }.toSet())
            assertEquals(listOf("name:brot"), shopping.prefsOnce().map { it.key })
        }
}
