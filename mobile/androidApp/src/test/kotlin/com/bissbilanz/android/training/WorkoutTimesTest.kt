package com.bissbilanz.android.training

import com.bissbilanz.android.ui.components.training.movedEnd
import com.bissbilanz.android.ui.components.training.workoutTimes
import com.bissbilanz.training.pastWorkout
import kotlinx.datetime.TimeZone
import org.junit.After
import org.junit.Before
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import java.util.TimeZone as JavaTimeZone

class WorkoutTimesTest {
    private val zone = JavaTimeZone.getDefault()
    private val workout = pastWorkout("2026-11-30", "2026-11-30T17:00:12.000Z", "2026-11-30T18:00:34.000Z", null)

    @Before
    fun setUp() = JavaTimeZone.setDefault(JavaTimeZone.getTimeZone("Europe/Zurich"))

    @After
    fun tearDown() = JavaTimeZone.setDefault(zone)

    private fun times(
        date: String,
        start: String,
        end: String,
    ) = workoutTimes(workout, date, start, end, TimeZone.of("Europe/Zurich"))

    @Test
    fun untouchedTimesKeepTheirSeconds() {
        assertEquals("2026-11-30T17:00:12.000Z" to "2026-11-30T18:00:34.000Z", times("2026-11-30", "18:00", "19:00"))
        assertEquals("2026-11-30T17:00:12.000Z" to "2026-11-30T18:30:00.000Z", times("2026-11-30", "18:00", "19:30"))
    }

    @Test
    fun anEndBeforeTheStartIsOnTheNextDay() {
        assertEquals("2026-11-29T22:30:00.000Z" to "2026-11-29T23:15:00.000Z", times("2026-11-29", "23:30", "00:15"))
        assertNull(times("2026-11-29", "18:00", "10:00"))
    }

    @Test
    fun theEndMovesWithTheStart() {
        assertEquals("09:15", movedEnd("18:00", "19:15", "08:00"))
        assertEquals("00:30", movedEnd("18:00", "19:00", "23:30"))
        assertEquals("23:45", movedEnd("23:30", "00:15", "23:00"))
    }
}
