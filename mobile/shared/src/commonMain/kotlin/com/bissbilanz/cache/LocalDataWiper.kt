package com.bissbilanz.cache

import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.userdata.UserDataDatabase
import com.bissbilanz.util.Failures
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.IO
import kotlinx.coroutines.withContext

/**
 * Wipes every piece of locally stored user data: all user-data tables, the sync queue,
 * all sync metadata (including the one-shot `migration_normalized` marker) and the
 * meal-type cache. Used on deliberate logout — leftover rows would leak into the next
 * account or be re-uploaded as "local data" — and by "start fresh" during migration.
 *
 * The `LocalMeta` table is deliberately kept: it only holds the one-time structural
 * "legacy data copied out of bissbilanz.db" marker, not user data.
 */
class LocalDataWiper(
    private val db: UserDataDatabase,
    private val cacheDb: BissbilanzDatabase,
    private val syncQueue: SyncQueue,
) {
    /**
     * Runs after the tables are cleared. Images live on the file system, not in
     * SQLDelight, so the platform has to remove its own copies — a logout that
     * left them behind would carry one account's photos into the next.
     */
    var onWiped: (suspend () -> Unit)? = null

    suspend fun wipeAll() {
        withContext(Dispatchers.IO) {
            syncQueue.clear()
            val queries = db.userDataDatabaseQueries
            queries.transaction {
                queries.clearAllData()
                queries.clearAllFoods()
                queries.clearAllFoodLabels()
                queries.clearAllGoals()
                queries.clearAllRecipes()
                queries.clearAllRecipeLabels()
                queries.clearAllSupplements()
                queries.clearAllSupplementLogs()
                queries.clearAllReminders()
                queries.clearAllWeightEntries()
                queries.clearAllSleepEntries()
                queries.clearAllTraining()
                queries.clearAllPreferences()
                queries.clearAllDayProperties()
                queries.clearAllBulkUploadJobs()
                queries.clearAllPlannedMeals()
                queries.clearAllShoppingItems()
                queries.clearAllShoppingPrefs()
            }
            val cacheQueries = cacheDb.bissbilanzDatabaseQueries
            cacheQueries.transaction {
                cacheQueries.clearAllMealTypes()
                cacheQueries.clearAllSyncMeta()
            }
        }
        // The data is gone either way; a failing image cleanup must not fail the logout.
        try {
            onWiped?.invoke()
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            Failures.report(e)
        }
    }
}
