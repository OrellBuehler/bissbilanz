package com.bissbilanz.analytics

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class NutrientReferenceSetsTest {
    @Test
    fun swissTableCoversEveryUsNutrientButChromium() {
        val us = RDA_VALUES.associateBy { it.nutrientKey }
        assertEquals(RDA_VALUES.map { it.nutrientKey }.toSet() - "chromium", SWISS_REFERENCE_VALUES.map { it.nutrientKey }.toSet())
        for (entry in SWISS_REFERENCE_VALUES) {
            assertEquals(us.getValue(entry.nutrientKey).unit, entry.unit, entry.nutrientKey)
            assertEquals("ch", entry.source, entry.nutrientKey)
            assertTrue(entry.rdaMale > 0 && entry.rdaFemale > 0, entry.nutrientKey)
        }
    }

    @Test
    fun swissPrisCarryEfsaArsExceptVitaminDIodineThiaminAndNiacin() {
        val withoutAr =
            SWISS_REFERENCE_VALUES
                .filter { it.referenceType == "rda" && (it.earMale == null || it.earFemale == null) }
                .map { it.nutrientKey }
        assertEquals(listOf("vitaminD", "vitaminB1", "vitaminB3", "iodine"), withoutAr)
        for (entry in SWISS_REFERENCE_VALUES) {
            val earMale = entry.earMale
            val earFemale = entry.earFemale
            if (entry.referenceType != "rda") {
                assertNull(earMale, entry.nutrientKey)
                assertNull(earFemale, entry.nutrientKey)
            } else if (earMale != null && earFemale != null) {
                assertTrue(earMale > 0 && earMale < entry.rdaMale, entry.nutrientKey)
                assertTrue(earFemale > 0 && earFemale < entry.rdaFemale, entry.nutrientKey)
            }
        }
        val iron = SWISS_REFERENCE_VALUES.first { it.nutrientKey == "iron" }
        assertEquals(6.0, iron.earMale)
        assertEquals(7.0, iron.earFemale)
    }

    @Test
    fun everySetKeepsTheUsOrder() {
        val keys = RDA_VALUES.map { it.nutrientKey }
        for (set in listOf("us", "ch", "custom", "eu", null)) {
            assertEquals(keys, nutrientReferenceTable(set, mapOf("iron" to 18.0)).map { it.nutrientKey }, "$set")
        }
    }

    @Test
    fun usIsTheUntouchedUsTable() {
        assertEquals(RDA_VALUES, nutrientReferenceTable("us"))
        assertEquals(RDA_VALUES, nutrientReferenceTable(null, mapOf("iron" to 18.0)))
    }

    @Test
    fun swissFallsBackToUsForChromium() {
        val table = nutrientReferenceTable("ch").associateBy { it.nutrientKey }
        assertEquals("us", table.getValue("chromium").source)
        assertEquals("ch", table.getValue("iron").source)
        assertEquals(16.0, table.getValue("iron").rdaFemale)
    }

    @Test
    fun customEntriesAreSexNeutralAdequateIntakes() {
        val table =
            nutrientReferenceTable(
                "custom",
                mapOf("iron" to 18.0, "sodium" to 1500.0, "fiber" to 35.0),
            ).associateBy { it.nutrientKey }
        val iron = table.getValue("iron")
        assertEquals(18.0, iron.rdaMale)
        assertEquals(18.0, iron.rdaFemale)
        assertEquals("ai", iron.referenceType)
        assertEquals("custom", iron.source)
        assertNull(iron.earMale)
        assertEquals("cdrr", table.getValue("sodium").referenceType)
        assertNull(table.getValue("fiber").per1000Kcal)
        assertEquals("us", table.getValue("zinc").source)
    }

    @Test
    fun customValuesOutOfBoundsAreIgnored() {
        assertEquals(1800.0, customReferenceMax("iron"))
        assertNull(customReferenceMax("unobtainium"))
        assertNull(customReferenceValue("iron", -1.0))
        assertNull(customReferenceValue("iron", 0.0))
        assertNull(customReferenceValue("iron", Double.NaN))
        assertNull(customReferenceValue("iron", Double.POSITIVE_INFINITY))
        assertNull(customReferenceValue("iron", 1801.0))
        assertEquals(1800.0, customReferenceValue("iron", 1800.0))
        assertNull(customReferenceValue("unobtainium", 5.0))
    }

    @Test
    fun customBoundIsRoundedSoTheShownMaximumIsAccepted() {
        assertEquals(230.0, customReferenceMax("manganese"))
        assertEquals(230.0, customReferenceValue("manganese", 230.0))
        assertNull(customReferenceValue("manganese", 230.01))
    }

    @Test
    fun copyValuesTakeTheStricterValueWithoutSex() {
        val swiss = referenceValues("ch", null)
        assertEquals(16.0, swiss["iron"])
        assertEquals(2000.0, swiss["sodium"])
        assertEquals(31, swiss.size)
        assertEquals(11.0, referenceValues("ch", "male")["iron"])
        assertEquals(18.0, referenceValues("custom", "female")["iron"])
    }

    @Test
    fun storedCustomReferencesListEveryKeyAndDropUnusableValues() {
        val stored = storedCustomReferences(mapOf("vitaminD" to 20.0, "iron" to 0.0, "sodium" to 1_000_000.0, "unobtainium" to 5.0))
        assertEquals(REFERENCE_KEYS, stored.keys.toList())
        assertEquals(31, stored.size)
        assertEquals(20.0, stored["vitaminD"])
        assertNull(stored["iron"])
        assertNull(stored["sodium"])
        assertTrue("unobtainium" !in stored)
        assertTrue(storedCustomReferences(null).values.all { it == null })
    }

    @Test
    fun theFirstInvalidCustomReferenceFollowsTheTableOrder() {
        assertNull(firstInvalidCustomReference(mapOf("vitaminD" to 20.0, "iron" to null)))
        assertNull(firstInvalidCustomReference(emptyMap()))
        assertEquals("vitaminC", firstInvalidCustomReference(mapOf("iron" to 0.0, "vitaminC" to Double.NaN)))
        assertEquals("iron", firstInvalidCustomReference(mapOf("iron" to 1801.0, "vitaminD" to 20.0)))
        assertNull(firstInvalidCustomReference(mapOf("unobtainium" to -1.0)))
    }
}
