package com.bissbilanz.android.ui.components

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class MarkdownTablesTest {
    @Test
    fun aPipeTableIsPulledOutOfTheTextAroundIt() {
        val segments =
            MarkdownTables.split(
                """
                Today so far:

                | Meal | kcal |
                |---|---:|
                | Breakfast | 541 |
                | Lunch | 690 |

                That leaves 969.
                """.trimIndent(),
            )

        assertEquals(3, segments.size)
        val table = segments[1] as MdSegment.Table
        assertEquals(listOf("Meal", "kcal"), table.header)
        assertEquals(listOf(MdAlign.DEFAULT, MdAlign.END), table.align)
        assertEquals(listOf(listOf("Breakfast", "541"), listOf("Lunch", "690")), table.rows)
        assertEquals("That leaves 969.", (segments[2] as MdSegment.Text).markdown.trim())
    }

    @Test
    fun aTableStillStreamingInIsAlreadyATable() {
        val segments = MarkdownTables.split("| Food | g |\n| :-- | :-: |")

        val table = segments.single() as MdSegment.Table
        assertEquals(listOf(MdAlign.START, MdAlign.CENTER), table.align)
        assertTrue(table.rows.isEmpty())
    }

    @Test
    fun shortRowsArePaddedAndEscapedPipesStayInTheCell() {
        val table = MarkdownTables.split("| a | b |\n|---|---|\n| x \\| y |").single() as MdSegment.Table

        assertEquals(listOf(listOf("x | y", "")), table.rows)
    }

    @Test
    fun pipesInCodeOrWithoutASeparatorStayText() {
        val fenced = MarkdownTables.split("```\n| a | b |\n|---|---|\n```")
        val loose = MarkdownTables.split("Either A | B works.\nNo separator here.")

        assertTrue(fenced.all { it is MdSegment.Text })
        assertTrue(loose.all { it is MdSegment.Text })
    }

    @Test
    fun numbersWithUnitsReadAsNumericButWordsDoNot() {
        assertTrue(MarkdownTables.isNumeric("1,240 kcal"))
        assertTrue(MarkdownTables.isNumeric("45%"))
        assertTrue(MarkdownTables.isNumeric("7.5 h"))
        assertTrue(MarkdownTables.isNumeric("**12:30**"))
        assertFalse(MarkdownTables.isNumeric("Breakfast"))
        assertFalse(MarkdownTables.isNumeric("2 slices of bread"))
    }
}
