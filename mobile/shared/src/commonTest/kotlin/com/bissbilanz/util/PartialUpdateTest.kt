package com.bissbilanz.util

import com.bissbilanz.api.generated.model.AiTaskUpdate
import com.bissbilanz.api.generated.model.EntryUpdate
import com.bissbilanz.api.generated.model.FoodCreate
import com.bissbilanz.api.generated.model.PreferencesUpdate
import com.bissbilanz.api.generated.model.ServingUnit
import com.bissbilanz.foodpackage.EXTENDED_NUTRIENT_KEYS
import com.bissbilanz.test.TestFixtures
import com.bissbilanz.test.testJson
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.json.JsonNull
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * The shared Json runs with `encodeDefaults = false`, so a null property of a generated
 * `*Update` model never reaches the wire — "leave this alone" and "clear this" look
 * identical. The server only writes a column when the key is present, so clearing has to
 * be spelled out as an explicit JSON null.
 */
class PartialUpdateTest {
    @Test
    fun aNullFieldIsOmittedWithoutAnExplicitClear() {
        val body = testJson.encodePartialUpdate(EntryUpdate(servings = 2.0), emptyList())

        assertEquals(setOf("servings"), body.keys)
        assertFalse("quickProtein" in body, "an untouched field must not be sent at all")
    }

    @Test
    fun aClearedFieldIsSentAsAnExplicitNull() {
        val body =
            testJson.encodePartialUpdate(
                EntryUpdate(servings = 2.0),
                setOf(EntryField.QUICK_PROTEIN).jsonKeys(),
            )

        assertEquals(JsonNull, body["quickProtein"])
        assertTrue(body.toString().contains("\"quickProtein\":null"))
    }

    @Test
    fun clearingTheLastNutrientStillReachesTheServer() {
        // Removing one of two nutrients sends the shrunken map; removing the last one
        // leaves an empty map the UI turns into null, which used to vanish on the wire.
        val body =
            testJson.encodePartialUpdate(
                EntryUpdate(quickNutrients = null),
                setOf(EntryField.QUICK_NUTRIENTS).jsonKeys(),
            )

        assertEquals(JsonNull, body["quickNutrients"])
    }

    @Test
    fun clearingBiologicalSexSurvivesEncoding() {
        val body =
            testJson.encodePartialUpdate(
                PreferencesUpdate(biologicalSex = null),
                setOf(PreferencesField.BIOLOGICAL_SEX).jsonKeys(),
            )

        assertEquals(JsonNull, body["biologicalSex"])
    }

    @Test
    fun aClearWinsOverAValueForTheSameKey() {
        val body =
            testJson.encodePartialUpdate(
                EntryUpdate(notes = "kept?"),
                setOf(EntryField.NOTES).jsonKeys(),
            )

        assertEquals(JsonNull, body["notes"])
    }

    @Test
    fun jsonKeysAreSortedAndDeduplicated() {
        val keys = listOf(EntryField.QUICK_NAME, EntryField.NOTES, EntryField.NOTES).jsonKeys()

        assertEquals(listOf("notes", "quickName"), keys)
    }

    @Test
    fun clearingAnAiTaskMealTypeSurvivesEncoding() {
        // An edited task can be set to have no specific meal at all, which the
        // generated model cannot tell apart from "leave the meal type alone".
        val body =
            testJson.encodePartialUpdate(
                AiTaskUpdate(description = "Oatmeal"),
                setOf(AiTaskField.MEAL_TYPE).jsonKeys(),
            )

        assertEquals(JsonNull, body["mealType"])
        assertTrue(body.toString().contains("\"description\":\"Oatmeal\""))
    }

    @Test
    fun clearingAnAiTasksEatenAtSurvivesEncoding() {
        val body =
            testJson.encodePartialUpdate(
                AiTaskUpdate(eatenAt = null),
                setOf(AiTaskField.EATEN_AT).jsonKeys(),
            )

        assertEquals(JsonNull, body["eatenAt"])
    }

    @Test
    fun weightAndSleepNullableFieldsClearAsExplicitNulls() {
        val weight =
            testJson.encodePartialUpdate(
                com.bissbilanz.api.generated.model
                    .WeightUpdate(weightKg = 80.0),
                setOf(WeightField.NOTES).jsonKeys(),
            )
        assertEquals(JsonNull, weight["notes"])

        val sleep =
            testJson.encodePartialUpdate(
                com.bissbilanz.api.generated.model
                    .SleepUpdate(quality = 7.0),
                SleepField.entries.toSet().jsonKeys(),
            )
        assertEquals(setOf("quality", "bedtime", "wakeTime", "wakeUps", "notes"), sleep.keys)
        assertEquals(JsonNull, sleep["wakeUps"])
    }

    @Test
    fun aBlankValueTheFormLoadedIsNeverSentAsAClear() {
        val loaded = TestFixtures.food().copy(brand = "", barcode = "  ", sodium = 0.2)
        val saved =
            FoodCreate(
                name = "Test Food",
                servingSize = 100.0,
                servingUnit = ServingUnit.g,
                calories = 200.0,
                protein = 20.0,
                carbs = 25.0,
                fat = 8.0,
                fiber = 3.0,
                sodium = 0.2,
            )

        assertEquals(emptyList(), testJson.clearedFoodKeys(loaded, saved))
    }

    @Test
    fun onlyAValueTheFormLoadedAndTheUserEmptiedIsCleared() {
        val loaded = TestFixtures.food().copy(brand = "Emmi", barcode = "7610000000000", sodium = 0.2)
        val saved =
            FoodCreate(
                name = "Test Food",
                brand = " ",
                servingSize = 100.0,
                servingUnit = ServingUnit.g,
                calories = 200.0,
                protein = 20.0,
                carbs = 25.0,
                fat = 8.0,
                fiber = 3.0,
                barcode = "7610000000000",
                iron = 1.0,
            )

        assertEquals(listOf("brand", "sodium"), testJson.clearedFoodKeys(loaded, saved))
    }

    @Test
    fun aFoodEditClearsTheBrandTheBarcodeAndTheOptionalNutrientsOnly() {
        val descriptor = FoodCreate.serializer().descriptor
        val elements = (0 until descriptor.elementsCount).associate { descriptor.getElementName(it) to descriptor.getElementDescriptor(it) }
        val optionalNumbers = elements.filterValues { it.isNullable && it.kind == PrimitiveKind.DOUBLE }.keys

        assertEquals(optionalNumbers, EXTENDED_NUTRIENT_KEYS.toSet())
        assertEquals(listOf("brand", "barcode") + EXTENDED_NUTRIENT_KEYS, FOOD_CLEARABLE_KEYS)
        assertTrue(FOOD_CLEARABLE_KEYS.all { it in elements })
        for (key in listOf("nutriScore", "novaGroup", "additives", "ingredientsText", "imageUrl", "categoriesTags", "isFavorite")) {
            assertFalse(key in FOOD_CLEARABLE_KEYS, key)
        }
    }
}
