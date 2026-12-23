package com.bissbilanz.api

import com.bissbilanz.test.TestFixtures
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Clock
import kotlin.time.Duration
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.seconds
import kotlin.time.Instant

class OpenFoodFactsSearchPacerTest {
    private var now = Instant.parse("2026-11-30T12:00:00Z")
    private val pacer =
        OpenFoodFactsSearchPacer(
            object : Clock {
                override fun now() = now
            },
        )
    private val hits = listOf(TestFixtures.offProduct())

    private fun advance(duration: Duration) {
        now += duration
    }

    @Test
    fun atMostNineSearchesAreSentInAnySixtySeconds() {
        repeat(9) {
            assertTrue(pacer.mayAsk())
            advance(1.seconds)
        }
        assertFalse(pacer.mayAsk())
        advance(50.seconds)
        assertFalse(pacer.mayAsk())

        advance(1.seconds)

        assertTrue(pacer.mayAsk())
        assertFalse(pacer.mayAsk())
    }

    @Test
    fun aRefusalWithoutRetryAfterPausesForAMinute() {
        pacer.refused(null)
        advance(59.seconds)
        assertFalse(pacer.mayAsk())

        advance(1.seconds)

        assertTrue(pacer.mayAsk())
    }

    @Test
    fun aShorterRetryAfterStillPausesForAMinute() {
        pacer.refused(5)
        advance(59.seconds)
        assertFalse(pacer.mayAsk())

        advance(1.seconds)

        assertTrue(pacer.mayAsk())
    }

    @Test
    fun aLongerRetryAfterIsKept() {
        pacer.refused(120)
        advance(119.seconds)
        assertFalse(pacer.mayAsk())

        advance(1.seconds)

        assertTrue(pacer.mayAsk())
    }

    @Test
    fun aRetryAfterOfMoreThanAnHourIsCapped() {
        pacer.refused(Long.MAX_VALUE)

        advance(1.hours)

        assertTrue(pacer.mayAsk())
    }

    @Test
    fun anAnswerIsKeptForADayWhateverTheCaseAndSpacing() {
        pacer.remember("  Oat \t Milk ", hits)

        assertEquals(hits, pacer.cached("oat milk"))
        advance(24.hours - 1.seconds)
        assertEquals(hits, pacer.cached("OAT MILK"))
        advance(1.seconds)
        assertNull(pacer.cached("oat milk"))
    }

    @Test
    fun anAnswerWithNoHitsIsKeptToo() {
        pacer.remember("xyz", emptyList())

        assertEquals(emptyList(), pacer.cached("xyz"))
    }

    @Test
    fun aCachedAnswerStaysReadableDuringAPause() {
        pacer.remember("oat", hits)

        pacer.refused(null)

        assertEquals(hits, pacer.cached("oat"))
        assertFalse(pacer.mayAsk())
    }

    @Test
    fun theOldestAnswerGoesWhenMoreThanFiftyAreKept() {
        (1..51).forEach { pacer.remember("query $it", hits) }

        assertNull(pacer.cached("query 1"))
        assertEquals(hits, pacer.cached("query 2"))
        assertEquals(hits, pacer.cached("query 51"))
    }

    @Test
    fun aQueryAnsweredAgainOutlivesTheOlderOnes() {
        (1..50).forEach { pacer.remember("query $it", hits) }
        pacer.remember("query 1", hits)

        pacer.remember("query 51", hits)

        assertEquals(hits, pacer.cached("query 1"))
        assertNull(pacer.cached("query 2"))
    }
}
