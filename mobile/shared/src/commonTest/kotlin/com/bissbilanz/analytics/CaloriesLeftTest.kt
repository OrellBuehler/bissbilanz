package com.bissbilanz.analytics

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals

class CaloriesLeftTest {
    @Test
    fun eatenAndGoalAreRoundedBeforeSubtracting() {
        assertEquals(765, caloriesLeft(eaten = 1234.5, goal = 2000.0))
        assertEquals(0, caloriesLeft(eaten = 2000.4, goal = 2000.0))
        assertEquals(-1, caloriesLeft(eaten = 2000.5, goal = 2000.0))
    }

    @Test
    fun itAgreesWithTodaysHeroInRemainingMode() {
        listOf(1234.5 to 2000.0, 2000.4 to 2000.0, 2412.0 to 2199.5).forEach { (eaten, goal) ->
            val hero = todayHero(mode = null, eaten = eaten, goal = goal, activityBonus = 0)
            val left = caloriesLeft(eaten, goal)
            assertEquals(hero.over, left < 0)
            assertEquals(hero.figure, abs(left))
        }
    }
}
