package com.bissbilanz.android.ui.components

import com.bissbilanz.model.CalendarDay
import com.bissbilanz.model.Preferences
import io.mockk.every
import io.mockk.mockk
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class CalendarDayGoalTest {
    private val activeDay = CalendarDay(date = "2026-12-01", calories = 2300.0, hasEntries = true, activityCalories = 600)

    private fun prefs(
        enabled: Boolean,
        percent: Int,
    ): Preferences =
        mockk(relaxed = true) {
            every { activityGoalAdjustment } returns enabled
            every { activityCreditPercent } returns percent
        }

    @Test
    fun theDaysActivityRaisesItsGoalWhenTheAdjustmentIsOn() {
        assertEquals(2300.0, calendarDayGoal(activeDay, 2000.0, prefs(enabled = true, percent = 50)))
    }

    @Test
    fun theBaseGoalStaysWhenTheAdjustmentIsOff() {
        assertEquals(2000.0, calendarDayGoal(activeDay, 2000.0, prefs(enabled = false, percent = 50)))
    }

    @Test
    fun withoutPreferencesTheBaseGoalStays() {
        assertEquals(2000.0, calendarDayGoal(activeDay, 2000.0, null))
    }

    @Test
    fun aDayWithoutActivityKeepsTheBaseGoal() {
        val day = activeDay.copy(activityCalories = null)
        assertEquals(2000.0, calendarDayGoal(day, 2000.0, prefs(enabled = true, percent = 100)))
        assertEquals(2000.0, calendarDayGoal(null, 2000.0, prefs(enabled = true, percent = 100)))
    }

    @Test
    fun withoutAGoalThereIsNone() {
        assertNull(calendarDayGoal(activeDay, null, prefs(enabled = true, percent = 100)))
    }
}
