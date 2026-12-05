package com.bissbilanz.android.util

import com.bissbilanz.api.generated.model.Food
import com.bissbilanz.foodpackage.EXTENDED_NUTRIENT_KEYS
import com.bissbilanz.model.FoodCreate
import com.bissbilanz.model.ServingUnit
import com.bissbilanz.util.clearedFoodKeys
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.jsonObject
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class FoodFormTest {
    private val json =
        Json {
            ignoreUnknownKeys = true
            encodeDefaults = false
            isLenient = true
        }

    private val fullFood: Food =
        run {
            val base =
                Food(
                    id = "f1",
                    userId = "u1",
                    name = "Skyr",
                    brand = "Emmi",
                    servingSize = 150.0,
                    servingUnit = Food.ServingUnit.g,
                    calories = 90.0,
                    protein = 16.5,
                    carbs = 4.0,
                    fat = 0.2,
                    fiber = 0.04,
                    barcode = "7610000000000",
                    isFavorite = true,
                    nutriScore = "a",
                    novaGroup = 1,
                    additives = listOf("e330"),
                    ingredientsText = "milk",
                    imageUrl = "https://img/skyr.jpg",
                )
            val nutrients = EXTENDED_NUTRIENT_KEYS.mapIndexed { index, key -> key to JsonPrimitive(index + 0.25) }
            json.decodeFromJsonElement(JsonObject(json.encodeToJsonElement(base).jsonObject + nutrients))
        }

    private fun FoodForm.create(perHundredBasis: Boolean = false): FoodCreate {
        val result = toFoodCreate(perHundredBasis, json)
        assertTrue(result is FoodFormResult.Valid, "expected a valid form, got $result")
        return result.food
    }

    private fun FoodForm.issue(): FoodFormIssue? = (toFoodCreate(false, json) as? FoodFormResult.Invalid)?.issue

    @Test
    fun aFullyPopulatedFoodSavedUntouchedKeepsEveryValueAndClearsNothing() {
        val create = fullFood.toFoodForm(json).create()

        assertEquals(emptyList(), json.clearedFoodKeys(fullFood, create))
        val stored = json.encodeToJsonElement(fullFood).jsonObject
        val sent = json.encodeToJsonElement(create).jsonObject
        val fields = listOf("name", "brand", "barcode", "servingSize", "calories", "protein", "carbs", "fat", "fiber")
        for (key in EXTENDED_NUTRIENT_KEYS + fields) assertEquals(stored[key], sent[key], key)
        assertEquals(ServingUnit.g, create.servingUnit)
        assertEquals(true, create.isFavorite)
    }

    @Test
    fun emptyingOneFieldClearsExactlyThatKey() {
        val form = fullFood.toFoodForm(json)
        val cleared = { edited: FoodForm -> json.clearedFoodKeys(fullFood, edited.create()) }

        assertEquals(listOf("iron"), cleared(form.copy(nutrients = form.nutrients + ("iron" to ""))))
        assertEquals(listOf("vitaminB12"), cleared(form.copy(nutrients = form.nutrients + ("vitaminB12" to " "))))
        assertEquals(listOf("brand"), cleared(form.copy(brand = "")))
        assertEquals(listOf("barcode"), cleared(form.copy(barcode = " ")))
    }

    @Test
    fun aNutrientThatIsNotANumberIsAnErrorInsteadOfAClear() {
        val form = fullFood.toFoodForm(json)

        assertEquals(FoodFormIssue.NOT_A_NUMBER, form.copy(nutrients = form.nutrients + ("sodium" to "5 mg")).issue())
        assertEquals(FoodFormIssue.NOT_A_NUMBER, form.copy(nutrients = form.nutrients + ("zinc" to "1.2.3")).issue())
        assertEquals(FoodFormIssue.NOT_A_NUMBER, form.copy(fiber = "a little").issue())
        assertEquals(FoodFormIssue.NOT_A_NUMBER, form.copy(calories = "NaN").issue())
        assertEquals(FoodFormIssue.NOT_A_NUMBER, form.copy(protein = "16 g").issue())
    }

    @Test
    fun reportsMissingAndOutOfRangeValues() {
        val form = fullFood.toFoodForm(json)

        assertEquals(FoodFormIssue.NAME_REQUIRED, form.copy(name = "  ").issue())
        assertEquals(FoodFormIssue.REQUIRED_FIELDS, form.copy(carbs = "").issue())
        assertEquals(FoodFormIssue.INVALID_VALUES, form.copy(servingSize = "0").issue())
        assertEquals(FoodFormIssue.INVALID_VALUES, form.copy(nutrients = form.nutrients + ("sugar" to "-1")).issue())
    }

    @Test
    fun aBlankFiberIsZeroAndCommaDecimalsParse() {
        val create = FoodForm(name = "Bread", calories = "250,5", protein = "9", carbs = "48", fat = "3", fiber = "").create()

        assertEquals(250.5, create.calories)
        assertEquals(0.0, create.fiber)
    }

    @Test
    fun perHundredValuesAreScaledToTheServing() {
        val create =
            FoodForm(
                name = "Cola",
                servingSize = "33",
                servingUnit = ServingUnit.cl,
                calories = "42",
                protein = "0",
                carbs = "10.6",
                fat = "0",
                nutrients = mapOf("sugar" to "10.6", "caffeine" to "10"),
            ).create(perHundredBasis = true)

        assertEquals(138.6, create.calories, 1e-9)
        assertEquals(33.0, checkNotNull(create.caffeine), 1e-9)
        assertEquals(34.98, checkNotNull(create.sugar), 1e-9)
    }
}
