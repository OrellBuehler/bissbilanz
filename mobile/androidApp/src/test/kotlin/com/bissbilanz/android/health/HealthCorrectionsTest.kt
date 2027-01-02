package com.bissbilanz.android.health

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.health.HealthImportLedger.Kind
import com.bissbilanz.android.health.HealthImportLedger.Reading
import com.bissbilanz.api.generated.model.SleepEntry
import com.bissbilanz.api.generated.model.SleepUpdate
import com.bissbilanz.api.generated.model.WeightCreate
import com.bissbilanz.api.generated.model.WeightEntry
import com.bissbilanz.api.generated.model.WeightUpdate
import com.bissbilanz.repository.SleepRepository
import com.bissbilanz.repository.WeightRepository
import io.mockk.clearMocks
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.test.runTest
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Edits and deletions between Health Connect and the app, both ways. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = android.app.Application::class)
class HealthCorrectionsTest {
    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val prefs =
        HealthSyncPreferences(context).apply {
            readWeight = true
            writeWeight = true
            readSleep = true
            writeSleep = true
        }
    private val ledger = HealthImportLedger(context)
    private val health =
        mockk<HealthConnectService> {
            every { isAvailable() } returns true
            coEvery { hasOwnWeight(any()) } returns false
            coEvery { deleteOwnWeight(any()) } returns true
            coEvery { writeWeight(any(), any()) } returns true
            coEvery { hasOwnSleep(any()) } returns false
            coEvery { deleteOwnSleep(any()) } returns true
            coEvery { writeSleep(any(), any(), any()) } returns true
        }
    private val weights = mockk<WeightRepository>(relaxed = true)
    private val sleep = mockk<SleepRepository>(relaxed = true)
    private val errors = mockk<ErrorReporter>()
    private val importer = HealthImporter(health, prefs, weights, sleep, mockk(), errors, ledger)
    private val exporter = HealthExporter(context, health, prefs, weights, sleep, mockk(), errors, ledger, mockk())

    private val today: LocalDate = LocalDate.now()
    private val day = today.minusDays(2).toString()
    private val newest = today.toString()

    private fun at(hour: Int): Instant = today.minusDays(2).atTime(hour, 0).toInstant(ZoneOffset.UTC)

    private fun weight(
        date: String,
        kg: Double,
    ) = WeightEntry(id = "w-$date", userId = "u1", weightKg = kg, entryDate = date, notes = null)

    private fun storedWeights(vararg kg: Pair<String, Double>) {
        every { weights.entries() } returns flowOf(kg.map { (date, value) -> weight(date, value) })
    }

    private fun inHealth(vararg samples: Pair<Instant, Double>) {
        coEvery { health.readWeights(any()) } returns samples.map { (time, kg) -> WeightSample(day, kg, time) }
    }

    @Test
    fun `a new day takes its latest reading and remembers it`() =
        runTest {
            storedWeights()
            inHealth(at(20) to 80.456, at(7) to 81.0)

            assertTrue(importer.importWeightsIfEnabled())

            coVerify(exactly = 1) { weights.createEntry(WeightCreate(weightKg = 80.46, entryDate = day)) }
            assertEquals(Reading(HealthImportLedger.weightValue(80.46), at(20)), ledger.readings(Kind.WEIGHT)[day])
        }

    @Test
    fun `a day another device has logged is not added`() =
        runTest {
            every { weights.entries() } returnsMany listOf(flowOf(emptyList()), flowOf(listOf(weight(day, 79.0))))
            inHealth(at(7) to 80.0)

            assertFalse(importer.importWeightsIfEnabled())

            coVerify(exactly = 1) { weights.refresh(any()) }
            coVerify(exactly = 0) { weights.createEntry(any<WeightCreate>()) }
        }

    @Test
    fun `an untouched import follows a reading that was replaced in Health Connect`() =
        runTest {
            ledger.record(Kind.WEIGHT, day, Reading(HealthImportLedger.weightValue(800.0), at(7)))
            storedWeights(day to 800.0)
            inHealth(at(8) to 80.0)

            assertTrue(importer.importWeightsIfEnabled())

            coVerify(exactly = 1) { weights.updateEntry("w-$day", WeightUpdate(weightKg = 80.0)) }
        }

    @Test
    fun `a second reading, an edited import and an entry from elsewhere change nothing`() =
        runTest {
            val known = mapOf(day to Reading(HealthImportLedger.weightValue(80.0), at(7)))

            fun changes(
                samples: List<WeightSample>,
                kg: Double,
                ledger: Map<String, Reading>,
            ) = weightChanges(samples, listOf(weight(day, kg)), ledger)

            val second = listOf(WeightSample(day, 80.0, at(7)), WeightSample(day, 81.0, at(20)))
            assertEquals(emptyList(), changes(second, 80.0, known))
            assertEquals(emptyList(), changes(second.drop(1), 79.5, known))
            assertEquals(emptyList(), changes(second, 79.5, emptyMap()))
        }

    @Test
    fun `a deleted day stays deleted until a later reading`() =
        runTest {
            storedWeights(newest to 79.0)
            exporter.exportWeights(edited = setOf(day))
            inHealth(at(7) to 80.0)

            assertFalse(importer.importWeightsIfEnabled())

            val deletedAt = ledger.readings(Kind.WEIGHT).getValue(day).at
            inHealth(at(7) to 80.0, deletedAt.plusSeconds(60) to 81.0)
            assertTrue(importer.importWeightsIfEnabled())
        }

    @Test
    fun `the newest weight is written once and an import never`() =
        runTest {
            storedWeights(newest to 79.0)
            exporter.exportWeights()
            exporter.exportWeights()
            coVerify(exactly = 1) { health.writeWeight(79.0, newest) }

            clearMocks(health, answers = false)
            ledger.record(Kind.WEIGHT, newest, Reading(HealthImportLedger.weightValue(78.0), Instant.now()))
            storedWeights(newest to 78.0)
            exporter.exportWeights()
            coVerify(exactly = 0) { health.writeWeight(any(), any()) }
        }

    @Test
    fun `an edited day is corrected only where the app wrote it`() =
        runTest {
            storedWeights(newest to 79.0, day to 80.5)
            exporter.exportWeights()
            exporter.exportWeights(edited = setOf(day))
            coVerify(exactly = 0) { health.writeWeight(80.5, day) }

            coEvery { health.hasOwnWeight(day) } returns true
            exporter.exportWeights(edited = setOf(day))
            coVerify(exactly = 1) { health.writeWeight(80.5, day) }
        }

    @Test
    fun `a deleted day disappears from Health Connect and no older day takes its place`() =
        runTest {
            storedWeights(newest to 79.0, day to 80.5)
            exporter.exportWeights()
            coEvery { health.hasOwnWeight(newest) } returns true

            storedWeights(day to 80.5)
            exporter.exportWeights(edited = setOf(newest))
            exporter.exportWeights()

            coVerify(exactly = 1) { health.deleteOwnWeight(newest) }
            coVerify(exactly = 0) { health.writeWeight(any(), day) }
        }

    @Test
    fun `a failed write is tried again`() =
        runTest {
            storedWeights(newest to 79.0)
            coEvery { health.writeWeight(any(), any()) } returns false
            exporter.exportWeights()
            assertNull(prefs.lastSyncedAt)
            exporter.exportWeights()
            coVerify(exactly = 2) { health.writeWeight(79.0, newest) }
        }

    private fun night(
        wakeTime: Instant,
        minutes: Int,
    ) = SleepNight(day, minutes, quality = 7.0, bedtime = at(0), wakeTime = wakeTime, wakeUps = 1)

    private fun sleepEntry(
        night: SleepNight,
        quality: Double = night.quality,
    ) = SleepEntry(
        id = "s1",
        userId = "u1",
        entryDate = night.date,
        durationMinutes = night.durationMinutes,
        quality = quality,
        // As the server writes them, with milliseconds.
        bedtime = night.bedtime.toString().replace("Z", ".000Z"),
        wakeTime = night.wakeTime.toString().replace("Z", ".000Z"),
        wakeUps = night.wakeUps,
        sleepLatencyMinutes = null,
        deepSleepMinutes = null,
        lightSleepMinutes = null,
        remSleepMinutes = null,
        source = null,
        notes = null,
    )

    @Test
    fun `an untouched night follows the rest of it and keeps the user's own rating`() =
        runTest {
            val part = night(at(4), 230)
            val whole = night(at(7), 400)
            val known = Reading(part.ledgerValue(), part.wakeTime, part.quality)
            ledger.record(Kind.SLEEP, day, known)
            coEvery { health.readSleep(any()) } returns listOf(whole)

            every { sleep.entries() } returns flowOf(listOf(sleepEntry(part, quality = 9.0)))
            assertTrue(importer.importSleepIfEnabled())

            val update =
                SleepUpdate(
                    durationMinutes = 400,
                    quality = null,
                    bedtime = whole.bedtime.toString(),
                    wakeTime = whole.wakeTime.toString(),
                    wakeUps = 1,
                )
            coVerify(exactly = 1) { sleep.updateEntry("s1", update) }
            assertEquals(Reading(whole.ledgerValue(), whole.wakeTime, whole.quality), ledger.readings(Kind.SLEEP)[day])

            assertFalse(sleepChanges(listOf(whole), listOf(sleepEntry(part)), mapOf(day to known)).single().keepsQuality)
        }

    @Test
    fun `an unchanged, an edited, an unknown and a deleted night are left alone`() {
        val part = night(at(4), 230)
        val whole = night(at(7), 400)
        val known = mapOf(day to Reading(part.ledgerValue(), part.wakeTime, part.quality))
        assertEquals(emptyList(), sleepChanges(listOf(part), listOf(sleepEntry(part)), known))
        assertEquals(emptyList(), sleepChanges(listOf(whole), listOf(sleepEntry(night(at(5), 300))), known))
        assertEquals(emptyList(), sleepChanges(listOf(whole), listOf(sleepEntry(part)), emptyMap()))
        assertEquals(emptyList(), sleepChanges(listOf(whole), emptyList(), mapOf(day to Reading(null, Instant.now()))))
    }

    @Test
    fun `an imported night is not written back, an edited one replaces what the app wrote`() =
        runTest {
            val night = night(at(7), 400)
            ledger.record(Kind.SLEEP, day, Reading(night.ledgerValue(), night.wakeTime, night.quality))
            every { sleep.entries() } returns flowOf(listOf(sleepEntry(night)))
            exporter.exportSleep()
            coVerify(exactly = 0) { health.writeSleep(any(), any(), any()) }

            every { sleep.entries() } returns flowOf(listOf(sleepEntry(night(at(6), 340))))
            exporter.exportSleep(edited = setOf(day))
            coVerify(exactly = 1) { health.writeSleep(at(0), at(6), day) }
        }

    @Test
    fun `the ledger forgets days no import reaches`() {
        val old = today.minusDays(101).toString()
        ledger.record(Kind.SLEEP, old, Reading("x", Instant.EPOCH))
        ledger.record(Kind.WEIGHT, day, Reading("8000", at(7)))
        ledger.record(Kind.SLEEP, day, Reading("1|2|3|-", at(7), quality = 6.5))

        assertEquals(mapOf(day to Reading("1|2|3|-", at(7), quality = 6.5)), ledger.readings(Kind.SLEEP))
        assertEquals(setOf(day), ledger.readings(Kind.WEIGHT).keys)
        ledger.clear()
        assertEquals(emptyMap(), ledger.readings(Kind.WEIGHT))
    }
}
