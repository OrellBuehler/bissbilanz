package com.bissbilanz.repository

import com.bissbilanz.api.generated.model.SleepEntry
import com.bissbilanz.test.NoopErrorReporter
import com.bissbilanz.test.inMemoryUserDataDatabase
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull

class LocalInsightsBedtimeTest {
    private val json = Json { ignoreUnknownKeys = true }
    private val db = inMemoryUserDataDatabase()
    private val repository = AnalyticsRepository(LocalAnalytics(db, json), NoopErrorReporter())

    @Test
    fun theCachedBedtimesReachTheCaffeineCard() =
        runTest {
            val night = SleepRepositoryTest.sleepEntry("night").copy(entryDate = "2026-11-20", bedtime = "2026-11-19T21:15:00Z")
            db.userDataDatabaseQueries.insertSleepEntry(
                id = night.id,
                entryDate = night.entryDate,
                durationMinutes = night.durationMinutes.toLong(),
                quality = night.quality.toLong(),
                loggedAt = null,
                jsonData = json.encodeToString<SleepEntry>(night),
            )

            val caffeine =
                assertNotNull(
                    repository.getInsights("2026-11-01", "2026-11-30", "Europe/Zurich", null, null, null),
                ).caffeineSleep

            assertEquals(false, caffeine.bedtimeAssumed)
            assertEquals(22 * 60 + 15, caffeine.bedtimeMinutes)
        }
}
