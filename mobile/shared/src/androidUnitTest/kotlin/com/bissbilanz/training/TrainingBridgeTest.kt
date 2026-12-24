package com.bissbilanz.training

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** What the iOS app sends and reads, which leaves out what has no value. */
class TrainingBridgeTest {
    private fun dist(file: String) = File("../../training-data/dist/$file").readText()

    private fun results(session: String) =
        Json.parseToJsonElement(trainingResults(session, dist("activities.json"), dist("rules.json"))).jsonObject

    private val run =
        """
        {"id":"r1","date":"2026-03-02","startedAt":"2026-03-02T17:00:00.000Z","endedAt":"2026-03-02T17:30:00.000Z",
        "doc":{"schemaVersion":1,"rev":3,"origin":"logged","activity":"running","bodyWeightKg":80,"distanceM":5000,
        "items":[],"exported":[]}}
        """

    @Test
    fun aRunGetsItsMinutesAndCalories() {
        val session = results(run)
        val doc = session.getValue("doc").jsonObject

        assertEquals(300, session.getValue("netKcal").jsonPrimitive.int)
        assertEquals(
            30,
            doc
                .getValue("cardio")
                .jsonObject
                .getValue("hardMin")
                .jsonPrimitive.double
                .toInt(),
        )
        assertEquals(
            "estimate",
            doc
                .getValue("energy")
                .jsonObject
                .getValue("source")
                .jsonPrimitive.content,
        )
    }

    @Test
    fun whatTheSwiftModelNeedsIsAlwaysThere() {
        val doc = results(run).getValue("doc").jsonObject

        assertEquals(1, doc.getValue("schemaVersion").jsonPrimitive.int)
        assertEquals(3, doc.getValue("rev").jsonPrimitive.int)
        assertTrue(doc.getValue("items").jsonArray.isEmpty())
        assertTrue(doc.getValue("exported").jsonArray.isEmpty())
        assertFalse("notes" in doc)
    }

    @Test
    fun anUnreadableWorkoutIsAnIllegalArgument() {
        assertFailsWith<IllegalArgumentException> { results("""{"id":"r1"}""") }
    }
}
