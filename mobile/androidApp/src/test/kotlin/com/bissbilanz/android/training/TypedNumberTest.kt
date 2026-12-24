package com.bissbilanz.android.training

import com.bissbilanz.android.ui.components.training.reportTyped
import org.junit.Test
import kotlin.test.assertEquals

/** What a number field of the training screens passes on while it is typed. */
class TypedNumberTest {
    private fun reported(
        text: String,
        signed: Boolean = false,
    ): List<Double?> = buildList { reportTyped(text, signed) { add(it) } }

    @Test
    fun aNumberAWorkoutCanHoldIsPassedOn() {
        assertEquals(listOf<Double?>(82.5), reported("82.5"))
        assertEquals(listOf<Double?>(-15.0), reported("−15", signed = true))
        assertEquals(listOf<Double?>(null), reported(" "))
    }

    @Test
    fun whatNoWorkoutCanHoldIsNot() {
        listOf("-", "abc", "-5", "20000", "1e9").forEach { assertEquals(emptyList(), reported(it), it) }
        listOf("20000", "-20000").forEach { assertEquals(emptyList(), reported(it, signed = true), it) }
    }
}
