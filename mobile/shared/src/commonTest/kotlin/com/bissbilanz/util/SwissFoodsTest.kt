package com.bissbilanz.util

import com.bissbilanz.api.generated.model.Food
import com.bissbilanz.api.generated.model.SwissFoodProduct
import com.bissbilanz.test.TestFixtures
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class SwissFoodsTest {
    private val json = Json { ignoreUnknownKeys = true }

    private val productOnlyFields = setOf("id", "brand", "category", "generic", "language", "servingUnit", "sourceName", "sourceUrl")

    @Test
    fun everyValueOfTheProductReachesTheFood() {
        val descriptor = SwissFoodProduct.serializer().descriptor
        val names = (0 until descriptor.elementsCount).map(descriptor::getElementName)
        val values = names.filterNot { it in productOnlyFields || it == "name" }
        val product =
            json.decodeFromJsonElement(
                SwissFoodProduct.serializer(),
                buildJsonObject {
                    put("id", "290")
                    put("name", "Apple, raw")
                    put("brand", "Swiss Food Composition Database, FSVO")
                    put("category", "Fruit")
                    put("generic", true)
                    put("language", "en")
                    put("servingUnit", "g")
                    put("sourceName", "Swiss Food Composition Database, FSVO")
                    put("sourceUrl", SWISS_SOURCE_URL)
                    values.forEachIndexed { i, key -> put(key, i + 1.5) }
                },
            )

        val food = json.encodeToJsonElement(Food.serializer(), product.asFood()).jsonObject

        for ((i, key) in values.withIndex()) {
            assertEquals(JsonPrimitive(i + 1.5), food[key], key)
        }
        assertEquals(JsonPrimitive("Apple, raw"), food["name"])
        assertEquals(JsonPrimitive("Swiss Food Composition Database, FSVO"), food["brand"])
        assertEquals(JsonPrimitive("g"), food["servingUnit"])
    }

    @Test
    fun aNutrientTheDatabaseHasNoValueForStaysEmpty() {
        val food = TestFixtures.swissProduct().asFood()

        assertEquals(7.0, food.vitaminC)
        assertNull(food.iron)
        assertNull(food.barcode)
        assertEquals(Food.ServingUnit.g, food.servingUnit)
    }

    @Test
    fun theSourceIsKnownInBothLanguages() {
        assertTrue(isSwissSource(TestFixtures.swissProduct(language = "en").asFood().brand))
        assertTrue(isSwissSource(TestFixtures.swissProduct(language = "de").asFood().brand))
        assertFalse(isSwissSource("Migros"))
        assertFalse(isSwissSource(null))
    }

    @Test
    fun anAmountPickedOnTheDatabaseFoodIsLoggedInServingsOfTheUsersCopy() {
        val product = TestFixtures.swissProduct()
        val kept = product.asFood().copy(id = "f9")
        val larger = kept.copy(servingSize = 150.0)
        val otherUnit = kept.copy(servingSize = 1.0, servingUnit = Food.ServingUnit.ml)
        val empty = kept.copy(servingSize = 0.0)

        assertEquals(1.5, swissServings(1.5, product, kept))
        assertEquals(1.0, swissServings(1.5, product, larger), 1e-9)
        assertEquals(2.0, swissServings(2.0, product, otherUnit))
        assertEquals(2.0, swissServings(2.0, product, empty))
    }

    @Test
    fun anUnknownServingUnitFallsBackToGrams() {
        val product = TestFixtures.swissProduct().copy(servingUnit = "portion")

        assertEquals(Food.ServingUnit.g, product.asFood().servingUnit)
    }
}
