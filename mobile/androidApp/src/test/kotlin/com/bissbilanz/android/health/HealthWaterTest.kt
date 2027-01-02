package com.bissbilanz.android.health

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.generated.model.DayProperties
import com.bissbilanz.repository.EntryRepository
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.coVerifySequence
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.test.runTest
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import kotlin.test.Test

/** The water counter on its way to Health Connect. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = android.app.Application::class)
class HealthWaterTest {
    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val prefs = HealthSyncPreferences(context).apply { writeWater = true }
    private val health =
        mockk<HealthConnectService> {
            every { isAvailable() } returns true
            coEvery { writeWater(any(), any()) } returns true
            coEvery { deleteWater(any()) } returns true
        }
    private val entries = mockk<EntryRepository>()
    private val exporter =
        HealthExporter(context, health, prefs, mockk(), mockk(), entries, mockk<ErrorReporter>(), HealthImportLedger(context), mockk())

    private fun logged(waterMl: Int?) {
        coEvery { entries.localDayProperties(DAY) } returns
            DayProperties(
                date = DAY,
                isFastingDay = false,
                notes = null,
                waterMl = waterMl,
                activityCalories = null,
                activityNote = null,
                activityCaloriesSource = null,
            )
    }

    @Test
    fun `a day's total is written when it changed and deleted once cleared`() =
        runTest {
            for (waterMl in listOf(null, 250, 250, 500, null, null)) {
                logged(waterMl)
                exporter.exportWater(DAY)
            }

            coVerifySequence {
                health.isAvailable()
                health.isAvailable()
                health.writeWater(DAY, 250)
                health.isAvailable()
                health.isAvailable()
                health.writeWater(DAY, 500)
                health.isAvailable()
                health.deleteWater(DAY)
                health.isAvailable()
            }
        }

    @Test
    fun `a refused write is tried again`() =
        runTest {
            logged(250)
            coEvery { health.writeWater(any(), any()) } returnsMany listOf(false, true)

            repeat(3) { exporter.exportWater(DAY) }

            coVerify(exactly = 2) { health.writeWater(DAY, 250) }
        }

    @Test
    fun `nothing is written while the switch is off`() =
        runTest {
            prefs.writeWater = false
            logged(250)

            exporter.exportWater(DAY)

            coVerify(exactly = 0) { health.writeWater(any(), any()) }
        }

    private companion object {
        const val DAY = "2026-11-30"
    }
}
