package com.bissbilanz.repository

import com.bissbilanz.analytics.RDA_VALUES
import com.bissbilanz.analytics.SODIUM_CDRR_MG
import com.bissbilanz.test.NoopErrorReporter
import com.bissbilanz.test.inMemoryUserDataDatabase
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull

class AnalyticsReferenceSetTest {
    private val repository =
        AnalyticsRepository(LocalAnalytics(inMemoryUserDataDatabase(), Json { ignoreUnknownKeys = true }), NoopErrorReporter())

    private suspend fun insights(
        set: String?,
        custom: Map<String, Double>? = null,
    ) = assertNotNull(repository.getInsights("2026-11-01", "2026-11-30", "Europe/Zurich", null, set, custom))

    @Test
    fun theSwissSetReachesTheInsights() =
        runTest {
            val bundle = insights("ch")

            assertEquals("ch", bundle.nutrientReferenceSet)
            assertEquals(2000.0, bundle.sodiumWeight.ceilingMg)
            assertEquals(
                "ch",
                bundle.nutrientAdequacy
                    .first { it.rda.nutrientKey == "vitaminC" }
                    .rda.source,
            )
        }

    @Test
    fun customValuesReachTheInsights() =
        runTest {
            val bundle = insights("custom", mapOf("sodium" to 1500.0))

            assertEquals("custom", bundle.nutrientReferenceSet)
            assertEquals(1500.0, bundle.sodiumWeight.ceilingMg)
            assertEquals("custom", bundle.nutrientReferences.first { it.nutrientKey == "sodium" }.source)
            assertEquals("us", bundle.nutrientReferences.first { it.nutrientKey == "iron" }.source)
        }

    @Test
    fun withoutASetTheInsightsKeepTheUsTable() =
        runTest {
            val bundle = insights(null, mapOf("sodium" to 1500.0))

            assertEquals("us", bundle.nutrientReferenceSet)
            assertEquals(SODIUM_CDRR_MG, bundle.sodiumWeight.ceilingMg)
            assertEquals(RDA_VALUES, bundle.nutrientReferences)
        }
}
