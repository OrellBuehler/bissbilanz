package com.bissbilanz.repository

import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.generated.model.DayProperties
import com.bissbilanz.api.generated.model.DayPropertiesSet
import com.bissbilanz.cache.BissbilanzDatabase
import com.bissbilanz.mode.AppMode
import com.bissbilanz.sync.SyncOperation
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.test.NoopErrorReporter
import com.bissbilanz.test.appModeManager
import com.bissbilanz.test.inMemoryCacheDatabase
import com.bissbilanz.test.inMemoryUserDataDatabase
import com.bissbilanz.userdata.UserDataDatabase
import io.mockk.coEvery
import io.mockk.mockk
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.Json
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class DayPropertiesRepositoryTest {
    private lateinit var api: BissbilanzApi
    private lateinit var db: UserDataDatabase
    private lateinit var cacheDb: BissbilanzDatabase
    private val json = Json { ignoreUnknownKeys = true }

    @BeforeTest
    fun setup() {
        api = mockk()
        db = inMemoryUserDataDatabase()
        cacheDb = inMemoryCacheDatabase()
    }

    private fun repository(
        mode: AppMode?,
        syncQueue: SyncQueue,
    ): EntryRepository =
        EntryRepository(
            api,
            db,
            cacheDb,
            syncQueue,
            json,
            NoopErrorReporter(),
            appModeManager(mode),
        )

    @Test
    fun localModeSetGetDeleteRoundTripsViaCacheWithEmptyQueue() =
        runTest {
            val localMode = appModeManager(AppMode.LOCAL)
            val syncQueue = SyncQueue(cacheDb, json, localMode)
            val repo = repository(AppMode.LOCAL, syncQueue)

            // Strict api mock: any API call would fail the test.
            assertNull(repo.getDayProperties("2024-01-15"))

            val set = repo.setDayProperties("2024-01-15", isFastingDay = true)
            assertEquals(
                DayProperties(
                    date = "2024-01-15",
                    isFastingDay = true,
                    notes = null,
                    waterMl = null,
                    activityCalories = null,
                    activityNote = null,
                    activityCaloriesSource = null,
                ),
                set,
            )
            assertEquals(set, repo.getDayProperties("2024-01-15"))

            repo.deleteDayProperties("2024-01-15")
            assertNull(repo.getDayProperties("2024-01-15"))

            assertEquals(0, syncQueue.pendingCount())
        }

    @Test
    fun onlyActivityCalorieChangesAreAnnounced() =
        runTest {
            val localMode = appModeManager(AppMode.LOCAL)
            val repo = repository(AppMode.LOCAL, SyncQueue(cacheDb, json, localMode))
            val changed = mutableListOf<String>()
            repo.onDayPropertiesChanged = { changed += it }

            repo.setDayProperties("2024-01-15", activityCalories = 300)
            repo.setDayProperties("2024-01-15", waterMl = 500)
            repo.setDayProperties("2024-01-16", notes = "rest day")
            repo.deleteDayProperties("2024-01-16")
            repo.deleteDayProperties("2024-01-15")

            assertEquals(listOf("2024-01-15", "2024-01-15"), changed)
        }

    @Test
    fun activityFromAnotherDeviceIsAnnouncedWhenFetched() =
        runTest {
            val repo = repository(AppMode.SYNCED, SyncQueue(cacheDb, json, appModeManager(AppMode.SYNCED)))
            val changed = mutableListOf<String>()
            repo.onDayPropertiesChanged = { changed += it }
            val day =
                DayProperties(
                    date = "2024-01-15",
                    isFastingDay = false,
                    notes = null,
                    waterMl = 750,
                    activityCalories = 400,
                    activityNote = null,
                    activityCaloriesSource = DayProperties.ActivityCaloriesSource.apple_health,
                )
            coEvery { api.getDayProperties("2024-01-15") } returnsMany
                listOf(day, day, day.copy(waterMl = 1000), day.copy(activityCalories = 520), null)

            repeat(5) { repo.getDayProperties("2024-01-15") }

            // The first fetch, the new value and the removal move the goal; a fetch that
            // brings the same activity (or only new water) does not.
            assertEquals(listOf("2024-01-15", "2024-01-15", "2024-01-15"), changed)
        }

    @Test
    fun waterChangesAreAnnouncedOnTheirOwn() =
        runTest {
            val repo = repository(AppMode.SYNCED, SyncQueue(cacheDb, json, appModeManager(AppMode.SYNCED)))
            val changed = mutableListOf<String>()
            repo.onWaterChanged = { changed += it }
            val day =
                DayProperties(
                    date = "2024-01-15",
                    isFastingDay = false,
                    notes = null,
                    waterMl = 750,
                    activityCalories = null,
                    activityNote = null,
                    activityCaloriesSource = null,
                )
            coEvery { api.getDayProperties("2024-01-15") } returnsMany listOf(day, day.copy(activityCalories = 400), null)
            coEvery { api.getDayPropertiesRange("2024-01-14", "2024-01-14") } returns listOf(day.copy(date = "2024-01-14"))

            repeat(3) { repo.getDayProperties("2024-01-15") }
            repo.refreshDayProperties("2024-01-14", "2024-01-14")
            repo.setDayProperties("2024-01-16", waterMl = 250)
            repo.setDayProperties("2024-01-16", notes = "rest day")
            repo.deleteDayProperties("2024-01-16")

            assertEquals(listOf("2024-01-15", "2024-01-15", "2024-01-14", "2024-01-16", "2024-01-16"), changed)
        }

    @Test
    fun aSpanFollowsTheServerAndKeepsADayStillWaitingToUpload() =
        runTest {
            val repo = repository(AppMode.SYNCED, SyncQueue(cacheDb, json, appModeManager(AppMode.SYNCED)))
            val imported = DayProperties.ActivityCaloriesSource.apple_health
            repo.setDayProperties("2024-01-16", waterMl = 500)
            val day =
                DayProperties(
                    date = "2024-01-15",
                    isFastingDay = false,
                    notes = null,
                    waterMl = null,
                    activityCalories = 400,
                    activityNote = null,
                    activityCaloriesSource = imported,
                )
            coEvery { api.getDayPropertiesRange("2024-01-14", "2024-01-17") } returnsMany
                listOf(
                    listOf(day.copy(date = "2024-01-14"), day, day.copy(date = "2024-01-16")),
                    listOf(day.copy(activityCalories = 200, activityCaloriesSource = DayProperties.ActivityCaloriesSource.manual)),
                )
            assertTrue(repo.refreshDayProperties("2024-01-14", "2024-01-17"))
            val changed = mutableListOf<String>()
            repo.onDayPropertiesChanged = { changed += it }

            assertTrue(repo.refreshDayProperties("2024-01-14", "2024-01-17"))

            val stored = repo.localDayProperties("2024-01-14", "2024-01-17")
            assertEquals(setOf("2024-01-15", "2024-01-16"), stored.keys)
            assertEquals(200, stored.getValue("2024-01-15").activityCalories)
            assertEquals(500, stored.getValue("2024-01-16").waterMl)
            assertNull(stored.getValue("2024-01-16").activityCalories)
            assertEquals(listOf("2024-01-14", "2024-01-15"), changed)
        }

    @Test
    fun aSpanThatCannotBeFetchedSaysSo() =
        runTest {
            val repo = repository(AppMode.SYNCED, SyncQueue(cacheDb, json, appModeManager(AppMode.SYNCED)))
            coEvery { api.getDayPropertiesRange(any(), any()) } throws IllegalStateException("offline")

            assertFalse(repo.refreshDayProperties("2024-01-14", "2024-01-17"))
        }

    @Test
    fun aFailingListenerDoesNotFailTheSave() =
        runTest {
            val localMode = appModeManager(AppMode.LOCAL)
            val repo = repository(AppMode.LOCAL, SyncQueue(cacheDb, json, localMode))
            repo.onDayPropertiesChanged = { throw IllegalStateException("widget down") }

            val saved = repo.setDayProperties("2024-01-15", activityCalories = 300)

            assertEquals(300, saved.activityCalories)
            assertEquals(saved, repo.getDayProperties("2024-01-15"))
        }

    @Test
    fun syncedSetEnqueuesSetDayProperties() =
        runTest {
            val syncQueue = SyncQueue(cacheDb, json, appModeManager(AppMode.SYNCED))
            val repo = repository(AppMode.SYNCED, syncQueue)

            repo.setDayProperties("2024-01-15", isFastingDay = true)

            val queued = syncQueue.findByAffected("day_properties", "2024-01-15")
            val op = queued.single().operation as SyncOperation.SetDayProperties
            assertEquals("2024-01-15", op.date)
            val body = json.decodeFromString<DayPropertiesSet>(op.body)
            assertEquals(true, body.isFastingDay)
            assertTrue(op.clearedKeys.isEmpty())
        }

    @Test
    fun togglingFastingOffPreservesOtherCachedFields() =
        runTest {
            val syncQueue = SyncQueue(cacheDb, json, appModeManager(AppMode.SYNCED))
            val repo = repository(AppMode.SYNCED, syncQueue)

            repo.setDayProperties("2024-01-15", isFastingDay = true, notes = "long run", waterMl = 500)
            val updated = repo.setDayProperties("2024-01-15", isFastingDay = false)

            assertEquals(false, updated.isFastingDay)
            assertEquals("long run", updated.notes)
            assertEquals(500, updated.waterMl)
            assertEquals(updated, repo.getDayProperties("2024-01-15"))
        }

    @Test
    fun clearingWaterSendsExplicitClearWithoutTouchingOtherFields() =
        runTest {
            val syncQueue = SyncQueue(cacheDb, json, appModeManager(AppMode.SYNCED))
            val repo = repository(AppMode.SYNCED, syncQueue)

            repo.setDayProperties("2024-01-15", notes = "hydrated", waterMl = 750)
            val updated =
                repo.setDayProperties(
                    "2024-01-15",
                    cleared = setOf(com.bissbilanz.util.DayPropertiesField.WATER_ML),
                )

            assertEquals("hydrated", updated.notes)
            assertNull(updated.waterMl)

            val queued = syncQueue.findByAffected("day_properties", "2024-01-15").last()
            val op = queued.operation as SyncOperation.SetDayProperties
            assertEquals(listOf("waterMl"), op.clearedKeys)
        }

    @Test
    fun syncedDeleteEnqueuesDeleteDayProperties() =
        runTest {
            val syncQueue = SyncQueue(cacheDb, json, appModeManager(AppMode.SYNCED))
            val repo = repository(AppMode.SYNCED, syncQueue)

            repo.deleteDayProperties("2024-01-15")

            val queued = syncQueue.findByAffected("day_properties", "2024-01-15")
            val op = queued.single().operation as SyncOperation.DeleteDayProperties
            assertEquals("2024-01-15", op.date)
        }

    @Test
    fun aChangeWaitingToUploadIsNotRevertedByTheServerCopy() =
        runTest {
            val syncQueue = SyncQueue(cacheDb, json, appModeManager(AppMode.SYNCED))
            val repo = repository(AppMode.SYNCED, syncQueue)
            coEvery { api.getDayProperties("2024-01-15") } returns
                DayProperties(
                    date = "2024-01-15",
                    isFastingDay = false,
                    notes = null,
                    waterMl = 250,
                    activityCalories = null,
                    activityNote = null,
                    activityCaloriesSource = null,
                )

            repo.setDayProperties("2024-01-15", waterMl = 1000)

            assertEquals(1000, repo.getDayProperties("2024-01-15")?.waterMl)
            assertEquals(1000, repo.localDayProperties("2024-01-15")?.waterMl)
        }

    @Test
    fun syncedGetCachesApiResultAndFallsBackToCacheOnError() =
        runTest {
            val syncQueue = SyncQueue(cacheDb, json, appModeManager(AppMode.SYNCED))
            val repo = repository(AppMode.SYNCED, syncQueue)
            coEvery { api.getDayProperties("2024-01-15") } returns
                DayProperties(
                    date = "2024-01-15",
                    isFastingDay = true,
                    notes = null,
                    waterMl = null,
                    activityCalories = null,
                    activityNote = null,
                    activityCaloriesSource = null,
                )

            val fromApi = repo.getDayProperties("2024-01-15")
            assertEquals(true, fromApi?.isFastingDay)

            coEvery { api.getDayProperties("2024-01-15") } throws RuntimeException("offline")
            val fromCache = repo.getDayProperties("2024-01-15")
            assertEquals(true, fromCache?.isFastingDay)
        }
}
