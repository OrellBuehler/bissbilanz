package com.bissbilanz.android.workflow

import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.bissbilanz.android.R
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.android.waitForNode
import org.junit.Test
import org.junit.runner.RunWith
import kotlin.random.Random

/** Smoke tests of the two trackers beside food: a weight entry, and a fast started and ended. */
@RunWith(AndroidJUnit4::class)
class WeightAndFastingWorkflowTest : WorkflowTest() {
    @Test
    fun logTodaysWeight() {
        val kg = Random.nextInt(600, 1000) / 10.0
        val date = today
        cleanUp { TestServer.weightsOn(date).forEach { TestServer.deleteWeight(it.getString("id")) } }

        launchApp()
        awaitToday()
        openFromMore(R.string.weight_screen_title)
        click(hasContentDescription(str(R.string.weight_add_content_desc)) and hasClickAction())
        typeIntoField(R.string.weight_input_label, formatLocalizedNumber(kg, 1))
        confirm(R.string.weight_save)

        awaitShown(hasText(str(R.string.weight_kg_value, formatLocalizedNumber(kg, 1, minDecimals = 1))))
        awaitServer("today's weight of $kg kg on the server") {
            TestServer.weightsOn(date).any { it.getDouble("weightKg") == kg }
        }
    }

    @Test
    fun startAndEndAFast() {
        val before = TestServer.fasts().map { it.getString("id") }.toSet()
        val date = today
        cleanUp { TestServer.fasts().filter { it.getString("id") !in before }.forEach { TestServer.deleteFast(it.getString("id")) } }
        cleanUp { TestServer.deleteDayProperties(date) }

        launchApp()
        awaitToday()
        openFromMore(R.string.fasting_title)
        clickText(R.string.fasting_start)
        clickText(R.string.fasting_end)
        confirm(R.string.fasting_end)
        compose.waitForNode(hasText(str(R.string.fasting_start)) and hasClickAction())

        awaitServer("the ended fast on the server") {
            TestServer.fasts().any { it.getString("id") !in before && !it.isNull("endedAt") }
        }
    }
}
