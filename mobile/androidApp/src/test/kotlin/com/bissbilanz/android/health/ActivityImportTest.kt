package com.bissbilanz.android.health

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.generated.model.DayProperties
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.util.DayPropertiesField
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import io.mockk.slot
import kotlinx.coroutines.test.runTest
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = android.app.Application::class)
class ActivityImportTest {
    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val prefs = HealthSyncPreferences(context).apply { readActivity = true }
    private val health = mockk<HealthConnectService> { every { isAvailable() } returns true }
    private val entries = mockk<EntryRepository>()
    private val errors = mockk<ErrorReporter>(relaxed = true)
    private val importer = HealthImporter(health, prefs, mockk(), mockk(), entries, errors, mockk())

    private val today: LocalDate = LocalDate.now()
    private val yesterday: LocalDate = today.minusDays(1)

    private fun day(
        date: LocalDate,
        kcal: Int? = null,
        source: DayProperties.ActivityCaloriesSource? = null,
    ) = DayProperties(
        date = date.toString(),
        isFastingDay = false,
        notes = null,
        waterMl = null,
        activityCalories = kcal,
        activityCaloriesSource = source,
        activityNote = null,
    )

    private fun stored(vararg days: DayProperties) {
        coEvery { entries.refreshDayProperties(any(), any()) } returns true
        coEvery { entries.localDayProperties(any(), any()) } returns days.associateBy { it.date }
        coEvery { entries.setDayProperties(any(), any(), any(), any(), any(), any(), any(), any()) } returns day(today)
    }

    private fun verifyWritten(
        date: LocalDate,
        kcal: Int,
        times: Int = 1,
    ) = coVerify(exactly = times) {
        entries.setDayProperties(
            date = date.toString(),
            activityCalories = kcal,
            activityCaloriesSource = DayProperties.ActivityCaloriesSource.health_connect,
        )
    }

    private val imported = DayProperties.ActivityCaloriesSource.health_connect
    private val manual = DayProperties.ActivityCaloriesSource.manual

    @Test
    fun `counts workouts until the whole day is chosen`() =
        runTest {
            stored()
            coEvery { health.readWorkoutActiveCalories(any(), any()) } returns mapOf(today to 723)
            coEvery { health.readDailyActiveCalories(any(), any()) } returns mapOf(today to 1058)

            assertTrue(importer.importActivityIfEnabled())

            verifyWritten(today, 723)
            assertEquals(HealthActivityScope.WORKOUTS, prefs.importedActivityScope)
        }

    @Test
    fun `a changed scope recalculates the whole window and keeps days entered by hand`() =
        runTest {
            prefs.lastActivityImportAt = Instant.now()
            prefs.activityScope = HealthActivityScope.ALL_ACTIVITY
            stored(day(today, 723, imported), day(yesterday, 200, manual))
            val firstDay = slot<LocalDate>()
            coEvery { health.readDailyActiveCalories(capture(firstDay), any()) } returns
                mapOf(today to 1058, yesterday to 410)

            assertTrue(importer.importActivityIfEnabled())

            verifyWritten(today, 1058)
            verifyWritten(yesterday, 410, times = 0)
            assertEquals(today.minusDays(90), firstDay.captured)
            assertEquals(HealthActivityScope.ALL_ACTIVITY, prefs.importedActivityScope)
        }

    @Test
    fun `back on workouts a day without one loses its imported calories`() =
        runTest {
            prefs.lastActivityImportAt = Instant.now()
            prefs.importedActivityScope = HealthActivityScope.ALL_ACTIVITY
            stored(day(today, 1058, imported), day(yesterday, 410, imported))
            coEvery { health.readWorkoutActiveCalories(any(), any()) } returns mapOf(today to 723)
            coEvery { health.readDailyActiveCalories(any(), any()) } returns mapOf(today to 1058, yesterday to 410)

            assertTrue(importer.importActivityIfEnabled())

            verifyWritten(today, 723)
            coVerify(exactly = 1) {
                entries.setDayProperties(
                    date = yesterday.toString(),
                    cleared = setOf(DayPropertiesField.ACTIVITY_CALORIES, DayPropertiesField.ACTIVITY_CALORIES_SOURCE),
                )
            }
        }

    @Test
    fun `a steady import starts at midnight, three days before the last one`() =
        runTest {
            val last = Instant.now().minus(5, ChronoUnit.DAYS)
            prefs.lastActivityImportAt = last
            stored()
            val start = slot<Instant>()
            coEvery { health.readWorkoutActiveCalories(capture(start), any()) } returns emptyMap()

            assertFalse(importer.importActivityIfEnabled())

            val zone = ZoneId.systemDefault()
            val expected =
                last
                    .atZone(zone)
                    .toLocalDate()
                    .minusDays(3)
                    .atStartOfDay(zone)
                    .toInstant()
            assertEquals(expected, start.captured)
            coVerify(exactly = 0) { health.readDailyActiveCalories(any(), any()) }
        }

    @Test
    fun `a full import waits for the server, a steady one does not`() =
        runTest {
            stored()
            coEvery { entries.refreshDayProperties(any(), any()) } returns false
            coEvery { health.readWorkoutActiveCalories(any(), any()) } returns mapOf(today to 723)

            assertFalse(importer.importActivityIfEnabled())
            assertNull(prefs.importedActivityScope)

            prefs.lastActivityImportAt = Instant.now()
            assertTrue(importer.importActivityIfEnabled())
            verifyWritten(today, 723)
        }

    @Test
    fun `an unreadable Health Connect leaves the full import open`() =
        runTest {
            stored()
            coEvery { health.readWorkoutActiveCalories(any(), any()) } returns null

            assertFalse(importer.importActivityIfEnabled())

            assertNull(prefs.importedActivityScope)
            assertNull(prefs.lastActivityImportAt)
        }

    @Test
    fun `only empty days and its own values are written`() {
        val changes =
            activityChanges(
                ActivityReadings(mapOf("2026-06-08" to 900, "2026-06-09" to 900, "2026-06-10" to 900, "2026-06-11" to 900)),
                listOf(
                    day(LocalDate.parse("2026-06-08"), 400, manual),
                    day(LocalDate.parse("2026-06-09"), 400),
                    day(LocalDate.parse("2026-06-10"), 900, imported),
                    day(LocalDate.parse("2026-06-11")),
                ).associateBy { it.date },
            )
        assertEquals(listOf<Pair<String, Int?>>("2026-06-11" to 900), changes)
    }
}
