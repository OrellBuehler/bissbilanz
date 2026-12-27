package com.bissbilanz.mealplan

import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.nullable
import kotlinx.serialization.json.Json

/**
 * The meal plan and shopping rules for iOS, whose documents are types of its own: JSON in and
 * out with the names of `tests/fixtures/shared/meal-plan.json` and `shopping-list.json`.
 * Unreadable input throws [IllegalArgumentException].
 */
object MealPlanBridge {
    @Serializable
    private data class Week(
        val meals: List<PlanMeal>,
        val date: String,
    )

    @Serializable
    private data class Rest(
        val meals: List<PlanMeal>,
        val mealId: String,
    )

    @Serializable
    private data class Copy(
        val meals: List<PlanMeal>,
        val from: String,
        val to: String,
        val ids: List<String>,
    )

    @Serializable
    private data class Open(
        val meals: List<PlanMeal>,
        val date: String,
        val loggedMealIds: List<String> = emptyList(),
    )

    @Serializable
    private data class OpenResult(
        val ids: List<String>,
        val calories: Double,
    )

    @Serializable
    private data class Cooking(
        val from: String,
        val to: String,
        val meals: List<PlanMeal>,
    )

    @Serializable
    private data class Rebuild(
        val from: String,
        val to: String,
        val meals: List<PlanMeal>,
        val foods: List<PlanFood> = emptyList(),
        val recipes: List<PlanRecipe> = emptyList(),
        val prefs: List<PlanPref> = emptyList(),
        val today: String,
        val items: List<PlanItem>,
        val ids: List<String>,
    )

    @Serializable
    private data class Amount(
        val amount: Double? = null,
        val unit: String? = null,
        val count: Double? = null,
    )

    @Serializable
    private data class Own(
        val text: String,
        val id: String,
        val prefs: List<PlanPref> = emptyList(),
    )

    private val json =
        Json {
            ignoreUnknownKeys = true
            encodeDefaults = true
        }

    private val entryJson = Json(json) { explicitNulls = false }

    /** Every failure on the way, a missing id included, is the caller's input. */
    private fun <I, O> call(
        input: String,
        reader: KSerializer<I>,
        writer: KSerializer<O>,
        format: Json = json,
        rule: (I) -> O,
    ): String =
        try {
            format.encodeToString(writer, rule(json.decodeFromString(reader, input)))
        } catch (e: IllegalArgumentException) {
            throw e
        } catch (e: Exception) {
            throw IllegalArgumentException(e.message, e)
        }

    @Throws(Exception::class)
    fun planWeek(json: String): String = call(json, Week.serializer(), PlanWeek.serializer()) { planWeek(it.meals, it.date) }

    @Throws(Exception::class)
    fun openLeftovers(json: String): String =
        call(json, Week.serializer(), ListSerializer(Leftover.serializer())) { openLeftovers(it.meals, it.date) }

    @Throws(Exception::class)
    fun leftoverRest(json: String): String =
        call(json, Rest.serializer(), kotlinx.serialization.serializer<Double>()) { input ->
            leftoverRest(input.meals, input.meals.first { it.id == input.mealId })
        }

    /** Not `copyWeek`: Kotlin exports a name that starts with "copy" to Swift as `doCopyWeek`. */
    @Throws(Exception::class)
    fun weekCopy(json: String): String =
        call(json, Copy.serializer(), ListSerializer(PlanMealDraft.serializer())) { copyWeek(it.meals, it.from, it.to, it.ids) }

    @Throws(Exception::class)
    fun openPlannedMeals(json: String): String =
        call(json, Open.serializer(), OpenResult.serializer()) { input ->
            val open = openPlannedMeals(input.meals, input.date, input.loggedMealIds)
            OpenResult(open.map { it.id }, plannedCalories(open))
        }

    @Throws(Exception::class)
    fun plannedEntry(json: String): String =
        call(json, PlanMeal.serializer(), PlannedEntry.serializer().nullable, entryJson) { plannedEntry(it) }

    @Throws(Exception::class)
    fun cookingRows(json: String): String =
        call(json, Cooking.serializer(), ListSerializer(CookingRow.serializer())) { cookingRows(it.from, it.to, it.meals) }

    @Throws(Exception::class)
    fun shoppingNeeds(json: String): String =
        call(json, ShoppingInput.serializer(), ListSerializer(ShoppingNeed.serializer())) { shoppingNeeds(it) }

    @Throws(Exception::class)
    fun rebuildShoppingList(json: String): String =
        call(json, Rebuild.serializer(), ShoppingChanges.serializer()) {
            rebuildShoppingList(
                ShoppingInput(it.from, it.to, it.meals, it.foods, it.recipes, it.prefs),
                it.today,
                it.items,
                it.ids,
            )
        }

    @Throws(Exception::class)
    fun groupShoppingItems(json: String): String =
        call(json, ListSerializer(PlanItem.serializer()), ListSerializer(ShoppingSection.serializer())) { groupShoppingItems(it) }

    @Throws(Exception::class)
    fun shoppingAmount(json: String): String =
        call(json, Amount.serializer(), AmountParts.serializer()) { shoppingAmount(it.amount, it.unit, it.count) }

    @Throws(Exception::class)
    fun ownShoppingItem(json: String): String =
        call(json, Own.serializer(), PlanItem.serializer().nullable) { ownShoppingItem(it.text, it.id, it.prefs) }
}
