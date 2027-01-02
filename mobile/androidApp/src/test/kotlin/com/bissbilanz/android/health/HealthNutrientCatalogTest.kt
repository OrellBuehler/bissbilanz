package com.bissbilanz.android.health

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class HealthNutrientCatalogTest {
    @Test
    fun `massOf converts each nutrient to the unit its NutritionRecord field expects`() {
        val totals = mapOf("sugar" to 10.0, "cholesterol" to 25.0, "vitaminB7" to 30.0)
        assertEquals(10.0, totals.massOf("sugar")?.inGrams)
        assertEquals(25.0, totals.massOf("cholesterol")?.inMilligrams)
        assertEquals(30.0, totals.massOf("vitaminB7")?.inMicrograms)
    }

    @Test
    fun `massOf returns null for a missing or unknown key`() {
        val totals = mapOf("sugar" to 10.0)
        assertNull(totals.massOf("vitaminC"))
        assertNull(totals.massOf("notARealNutrient"))
    }
}
