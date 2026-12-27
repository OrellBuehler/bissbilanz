package com.bissbilanz.fixtures

import com.bissbilanz.mealplan.AmountParts
import com.bissbilanz.mealplan.BALANCE_TERMS
import com.bissbilanz.mealplan.CookingRow
import com.bissbilanz.mealplan.FillCandidate
import com.bissbilanz.mealplan.FillHistoryEntry
import com.bissbilanz.mealplan.FillInput
import com.bissbilanz.mealplan.FillPick
import com.bissbilanz.mealplan.FillPoolItem
import com.bissbilanz.mealplan.Leftover
import com.bissbilanz.mealplan.MealPlanBridge
import com.bissbilanz.mealplan.ParsedShoppingText
import com.bissbilanz.mealplan.PlanBalance
import com.bissbilanz.mealplan.PlanItem
import com.bissbilanz.mealplan.PlanMeal
import com.bissbilanz.mealplan.PlanMealDraft
import com.bissbilanz.mealplan.PlanPref
import com.bissbilanz.mealplan.PlanSlot
import com.bissbilanz.mealplan.PlanWeek
import com.bissbilanz.mealplan.PlannedEntry
import com.bissbilanz.mealplan.ShoppingChanges
import com.bissbilanz.mealplan.ShoppingInput
import com.bissbilanz.mealplan.ShoppingNeed
import com.bissbilanz.mealplan.cookingRows
import com.bissbilanz.mealplan.copyWeek
import com.bissbilanz.mealplan.countsAs
import com.bissbilanz.mealplan.departmentOf
import com.bissbilanz.mealplan.emptySlots
import com.bissbilanz.mealplan.fillCandidates
import com.bissbilanz.mealplan.fillDrafts
import com.bissbilanz.mealplan.groupShoppingItems
import com.bissbilanz.mealplan.isPantryStaple
import com.bissbilanz.mealplan.isoWeek
import com.bissbilanz.mealplan.knownCategory
import com.bissbilanz.mealplan.openLeftovers
import com.bissbilanz.mealplan.openPlannedMeals
import com.bissbilanz.mealplan.orderBrand
import com.bissbilanz.mealplan.ownShoppingItem
import com.bissbilanz.mealplan.parseShoppingText
import com.bissbilanz.mealplan.planBalance
import com.bissbilanz.mealplan.planWeek
import com.bissbilanz.mealplan.plannedCalories
import com.bissbilanz.mealplan.plannedEntry
import com.bissbilanz.mealplan.rebuildShoppingList
import com.bissbilanz.mealplan.shoppingAmount
import com.bissbilanz.mealplan.shoppingName
import com.bissbilanz.mealplan.shoppingNeeds
import com.bissbilanz.mealplan.suggestFill
import com.bissbilanz.mealplan.weekStart
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.nullable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull

/**
 * Asserts tests/fixtures/shared/{meal-plan,shopping-list,plan-balance}.json against the Kotlin
 * rules and against [MealPlanBridge], the form iOS calls them in. The web suite
 * (tests/meal-plan) asserts the same files.
 */
class SharedMealPlanFixturesTest {
    private val json =
        Json {
            ignoreUnknownKeys = true
            encodeDefaults = true
        }

    private val failures = mutableListOf<String>()

    private fun load(file: String): JsonObject = json.parseToJsonElement(File("../../tests/fixtures/shared/$file").readText()).jsonObject

    private fun JsonObject.cases(name: String) = getValue(name).jsonArray.map { it.jsonObject }

    private inline fun <reified T> JsonElement.read(): T = json.decodeFromJsonElement(this)

    private fun JsonObject.text(key: String) = getValue(key).jsonPrimitive.content

    private fun check(
        label: String,
        actual: JsonElement,
        expected: JsonElement,
    ) {
        failures += diff(actual, expected, 1e-9, label)
    }

    private fun bridge(
        label: String,
        input: JsonElement,
        expected: JsonElement,
        call: (String) -> String,
    ) = check("bridge $label", json.parseToJsonElement(call(input.toString())), expected)

    private fun passed() = assertEquals(emptyList(), failures.toList())

    @Test
    fun calendarAndWeeks() {
        val fixture = load("meal-plan.json")
        fixture.cases("calendar").forEach {
            assertEquals(it.text("weekStart"), weekStart(it.text("date")))
            assertEquals(it.getValue("isoWeek").jsonPrimitive.int, isoWeek(it.text("date")))
        }
        fixture.cases("weeks").forEach {
            val expected = it.getValue("expected")
            val week = planWeek(it.getValue("meals").read<List<PlanMeal>>(), it.text("date"))
            check("weeks ${it.text("name")}", json.encodeToJsonElement(PlanWeek.serializer(), week), expected)
            bridge("planWeek", it, expected, MealPlanBridge::planWeek)
        }
        passed()
    }

    @Test
    fun leftoversAndCopies() {
        val fixture = load("meal-plan.json")
        fixture.cases("leftovers").forEach { case ->
            val meals = case.getValue("meals").read<List<PlanMeal>>()
            val expected = case.getValue("expected").jsonArray
            val actual = openLeftovers(meals, case.text("date"))
            check("leftovers", json.encodeToJsonElement(ListSerializer(Leftover.serializer()), actual), expected)
            bridge("openLeftovers", case, expected, MealPlanBridge::openLeftovers)
            expected.map { it.jsonObject }.forEach {
                val input = JsonObject(case + ("mealId" to it.getValue("mealId")))
                bridge("leftoverRest", input, it.getValue("servings"), MealPlanBridge::leftoverRest)
            }
        }
        fixture.cases("copies").forEach {
            val expected = it.getValue("expected")
            val drafts =
                copyWeek(it.getValue("meals").read(), it.text("from"), it.text("to"), it.getValue("ids").read())
            check("copies ${it.text("name")}", json.encodeToJsonElement(ListSerializer(PlanMealDraft.serializer()), drafts), expected)
            bridge("copyWeek", it, expected, MealPlanBridge::weekCopy)
        }
        passed()
    }

    @Test
    fun openMealsAndEntries() {
        val fixture = load("meal-plan.json")
        fixture.cases("open").forEach { case ->
            val expected = case.getValue("expected").jsonObject
            val open =
                openPlannedMeals(case.getValue("meals").read(), case.text("date"), case.getValue("loggedMealIds").read<List<String>>())
            assertEquals(expected.getValue("ids").read<List<String>>(), open.map { it.id })
            assertEquals(expected.text("calories").toDouble(), plannedCalories(open))
            bridge("openPlannedMeals", case, expected, MealPlanBridge::openPlannedMeals)
        }
        fixture.cases("entries").forEach {
            val meal = it.getValue("meal")
            val expected = it.getValue("expected")
            val entry = plannedEntry(meal.read())
            check("entries", json.encodeToJsonElement(PlannedEntry.serializer().nullable, entry), expected)
            bridge("plannedEntry", meal, expected, MealPlanBridge::plannedEntry)
        }
        passed()
    }

    @Test
    fun departments() {
        load("shopping-list.json").cases("departments").forEach {
            val name = it.text("name")
            val labels = it.getValue("labels").read<List<String>>()
            assertEquals(it.text("department"), departmentOf(name, labels), name)
            assertEquals(it.getValue("staple").jsonPrimitive.boolean, isPantryStaple(name, labels), name)
        }
    }

    @Test
    fun cookingNeedsAndRebuilds() {
        val fixture = load("shopping-list.json")
        fixture.cases("cooking").forEach {
            val input = it.getValue("input").jsonObject
            val expected = it.getValue("expected")
            val rows = cookingRows(input.text("from"), input.text("to"), input.getValue("meals").read())
            check("cooking", json.encodeToJsonElement(ListSerializer(CookingRow.serializer()), rows), expected)
            bridge("cookingRows", input, expected, MealPlanBridge::cookingRows)
        }
        fixture.cases("needs").forEach {
            val input = it.getValue("input")
            val expected = it.getValue("expected")
            val needs = shoppingNeeds(input.read<ShoppingInput>())
            check("needs ${it.text("name")}", json.encodeToJsonElement(ListSerializer(ShoppingNeed.serializer()), needs), expected)
            bridge("shoppingNeeds", input, expected, MealPlanBridge::shoppingNeeds)
        }
        fixture.cases("rebuilds").forEach {
            val input = it.getValue("input").jsonObject
            val expected = it.getValue("expected")
            val changes =
                rebuildShoppingList(
                    input.read<ShoppingInput>(),
                    input.text("today"),
                    input.getValue("items").read(),
                    input.getValue("ids").read(),
                )
            check("rebuild ${it.text("name")}", json.encodeToJsonElement(ShoppingChanges.serializer(), changes), expected)
            bridge("rebuildShoppingList", input, expected, MealPlanBridge::rebuildShoppingList)
        }
        passed()
    }

    @Test
    fun groupsAmountsAndTypedItems() {
        val fixture = load("shopping-list.json")
        fixture.cases("groups").forEach { case ->
            val items = case.getValue("items")
            val expected = case.getValue("expected")
            val idsOnly = { sections: JsonElement ->
                JsonArray(
                    sections.jsonArray.map { section ->
                        buildJsonObject {
                            put("category", section.jsonObject.getValue("category"))
                            put(
                                "ids",
                                JsonArray(
                                    section.jsonObject
                                        .getValue("items")
                                        .jsonArray
                                        .map { it.jsonObject.getValue("id") },
                                ),
                            )
                        }
                    },
                )
            }
            val sections = groupShoppingItems(items.read<List<PlanItem>>())
            assertEquals(
                expected.jsonArray.map { it.jsonObject.text("category") },
                sections.map { it.category },
            )
            check("bridge groups", idsOnly(json.parseToJsonElement(MealPlanBridge.groupShoppingItems(items.toString()))), expected)
        }
        fixture.cases("amounts").forEach {
            val expected = it.getValue("expected")
            val item = it
            val parts =
                shoppingAmount(
                    item["amount"]?.read<Double?>(),
                    item["unit"]?.read<String?>(),
                    item["count"]?.read<Double?>(),
                )
            check("amounts $item", json.encodeToJsonElement(AmountParts.serializer(), parts), expected)
            bridge("shoppingAmount", it, expected, MealPlanBridge::shoppingAmount)
        }
        fixture.cases("parse").forEach {
            val text = it.text("text")
            val expected = it.getValue("expected")
            val parsed = parseShoppingText(text)
            check("parse $text", json.encodeToJsonElement(ParsedShoppingText.serializer().nullable, parsed), expected)
            val input =
                buildJsonObject {
                    put("text", text)
                    put("id", "x")
                }
            val typed = json.parseToJsonElement(MealPlanBridge.ownShoppingItem(input.toString()))
            check("bridge ownShoppingItem $text", typed, expected)
        }
        passed()
    }

    @Test
    fun rememberedPrefsAndGroupNames() {
        val prefs = listOf(PlanPref("name:zopf", category = "order:beck"))
        assertEquals("order:beck", ownShoppingItem("2 Zopf", "x", prefs)?.category)
        assertNull(ownShoppingItem("   ", "x", prefs))
        assertEquals("every", orderBrand("order:every"))
        assertNull(orderBrand("order: "))
        assertEquals("other", knownCategory("sushi"))
        assertEquals("Karotte", shoppingName("Karotte, roh", "Swiss Food Composition Database, FSVO"))
        assertEquals("Karotte, roh", shoppingName("Karotte, roh", "Migros"))
    }

    @Test
    fun balanceGroups() {
        load("plan-balance.json").cases("groups").forEach {
            val name = it.text("name")
            val labels = it.getValue("labels").read<List<String>>()
            val groups = BALANCE_TERMS.keys.filter { group -> countsAs(name, labels, group) }
            assertEquals(it.getValue("expected").read<List<String>>(), groups, name)
        }
    }

    @Test
    fun balanceOfAWeek() {
        val fixture = load("plan-balance.json")
        val foods = fixture.getValue("foods")
        val recipes = fixture.getValue("recipes")
        fixture.cases("balance").forEach {
            val expected = it.getValue("expected")
            val balance =
                planBalance(it.getValue("meals").read(), it.text("date"), foods.read(), recipes.read())
            check("balance ${it.text("name")}", json.encodeToJsonElement(PlanBalance.serializer(), balance), expected)
            bridge("planBalance", JsonObject(it + ("foods" to foods) + ("recipes" to recipes)), expected, MealPlanBridge::planBalance)
        }
        passed()
    }

    @Test
    fun fillCandidatesFromTheDiary() {
        val case = load("plan-balance.json").getValue("candidates").jsonObject
        val expected = case.getValue("expected")
        val candidates =
            fillCandidates(
                case.text("today"),
                case.getValue("items").read<List<FillPoolItem>>(),
                case.getValue("history").read<List<FillHistoryEntry>>(),
            )
        check("candidates", json.encodeToJsonElement(ListSerializer(FillCandidate.serializer()), candidates), expected)
        bridge("fillCandidates", case, expected, MealPlanBridge::fillCandidates)
        passed()
    }

    @Test
    fun fillsAndTheirDrafts() {
        val fixture = load("plan-balance.json")
        val shared = listOf("foods", "recipes", "ids").associateWith { fixture.getValue(it) }
        fixture.cases("fills").forEach {
            val name = it.text("name")
            val input = JsonObject(it + shared)
            val fill = input.read<FillInput>()
            val slots = it.getValue("slots")
            val empty = emptySlots(fill.meals, fill.date, fill.today, fill.rules.mealTypes)
            check("slots $name", json.encodeToJsonElement(ListSerializer(PlanSlot.serializer()), empty), slots)
            val mealTypes = it.getValue("rules").jsonObject.getValue("mealTypes")
            bridge("emptySlots", JsonObject(it + ("mealTypes" to mealTypes)), slots, MealPlanBridge::emptySlots)

            val expected = it.getValue("expected")
            val picks = suggestFill(fill)
            check("fill $name", json.encodeToJsonElement(ListSerializer(FillPick.serializer()), picks), expected)
            bridge("suggestFill", input, expected, MealPlanBridge::suggestFill)

            val drafts =
                JsonArray(
                    expected.jsonArray.map { pick ->
                        val drafted = pick.jsonObject.filterKeys { key -> key !in setOf("name", "calories", "rating", "reasons") }
                        val quick = listOf("Name", "Calories", "Protein", "Carbs", "Fat", "Fiber").associate { "quick$it" to JsonNull }
                        JsonObject(drafted + quick + ("people" to JsonPrimitive(1)))
                    },
                )
            check("drafts $name", json.encodeToJsonElement(ListSerializer(PlanMealDraft.serializer()), fillDrafts(picks)), drafts)
            bridge("fillDrafts", expected, drafts, MealPlanBridge::fillDrafts)
        }
        passed()
    }

    @Test
    fun unreadableBridgeInputThrows() {
        assertFailsWith<IllegalArgumentException> { MealPlanBridge.planWeek("nonsense") }
        assertFailsWith<IllegalArgumentException> { MealPlanBridge.planWeek("""{"meals":[],"date":"tomorrow"}""") }
        assertFailsWith<IllegalArgumentException> { MealPlanBridge.leftoverRest("""{"meals":[],"mealId":"x"}""") }
        assertFailsWith<IllegalArgumentException> { MealPlanBridge.suggestFill("""{"date":"2026-12-28"}""") }
        assertEquals("null", MealPlanBridge.plannedEntry("""{"id":"m","date":"2026-12-28","mealType":"Lunch","quickName":"Resten"}"""))
        assertEquals(JsonNull, json.parseToJsonElement(MealPlanBridge.ownShoppingItem("""{"text":"  ","id":"x"}""")))
    }
}
