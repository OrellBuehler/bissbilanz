package com.bissbilanz.android.health

import android.content.Context
import androidx.health.connect.client.records.MealType
import androidx.health.connect.client.records.metadata.Metadata
import androidx.test.core.app.ApplicationProvider
import com.bissbilanz.ErrorReporter
import com.bissbilanz.health.HealthMeal
import com.bissbilanz.repository.EntryRepository
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.coVerifySequence
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.test.runTest
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.Instant
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** The day's meals on their way to Health Connect. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = android.app.Application::class)
class HealthMealsTest {
    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val prefs = HealthSyncPreferences(context).apply { writeNutrition = true }
    private val health =
        mockk<HealthConnectService> {
            every { isAvailable() } returns true
            coEvery { writeMeals(any(), any()) } returns true
        }
    private val entries = mockk<EntryRepository> { every { entriesByDate(any()) } returns flowOf(emptyList()) }
    private val nutrition = mockk<HealthNutritionReader>()
    private val exporter =
        HealthExporter(context, health, prefs, mockk(), mockk(), entries, mockk<ErrorReporter>(), HealthImportLedger(context), nutrition)

    private val lunch = HealthMeal("Lunch", NOON, NOON, mapOf("calories" to 600.0))

    private suspend fun export(vararg meals: HealthMeal) {
        coEvery { nutrition.meals(DAY, any(), any()) } returns meals.toList()
        exporter.exportNutrition(DAY)
    }

    @Test
    fun `a day is written when a meal changed and emptied once the last is gone`() =
        runTest {
            export(lunch)
            export(lunch)
            export(lunch.copy(startMillis = NOON - 60_000))
            export()
            export()

            coVerifySequence {
                health.isAvailable()
                health.writeMeals(DAY, listOf(lunch))
                health.isAvailable()
                health.isAvailable()
                health.writeMeals(DAY, listOf(lunch.copy(startMillis = NOON - 60_000)))
                health.isAvailable()
                health.writeMeals(DAY, emptyList())
                health.isAvailable()
            }
        }

    @Test
    fun `a refused write is tried again`() =
        runTest {
            coEvery { health.writeMeals(any(), any()) } returnsMany listOf(false, true)

            repeat(3) { export(lunch) }

            coVerify(exactly = 2) { health.writeMeals(DAY, listOf(lunch)) }
        }

    @Test
    fun `a record says which meal it was and lasts at least a minute`() {
        val record = lunch.toRecord(ZoneId.of("Europe/Zurich"), Metadata.manualEntry())

        assertEquals(MealType.MEAL_TYPE_LUNCH, record.mealType)
        assertNull(record.name)
        assertEquals(Instant.ofEpochMilli(NOON), record.startTime)
        assertEquals(Instant.ofEpochMilli(NOON + 60_000), record.endTime)
        assertEquals(600.0, record.energy?.inKilocalories)
        assertNull(record.protein)
    }

    @Test
    fun `a meal of the user's own goes by its name`() {
        val record = lunch.copy(mealType = "Pre-Workout", endMillis = NOON + 600_000).toRecord(ZoneId.of("UTC"), Metadata.manualEntry())

        assertEquals(MealType.MEAL_TYPE_UNKNOWN, record.mealType)
        assertEquals("Pre-Workout", record.name)
        assertEquals(Instant.ofEpochMilli(NOON + 600_000), record.endTime)
    }

    private companion object {
        const val DAY = "2026-06-11"
        const val NOON = 1_781_172_000_000L
    }
}
