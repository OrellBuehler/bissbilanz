package com.bissbilanz.android.health

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.bissbilanz.ErrorReporter
import com.bissbilanz.sync.SyncManager
import kotlinx.coroutines.CancellationException
import org.koin.java.KoinJavaComponent
import java.util.concurrent.TimeUnit

/**
 * Imports from Health Connect while the app is closed, so a weigh-in or the day's activity
 * reaches the widgets, the watch and the other devices without opening the app. Health
 * Connect has no push for this: its background reads are meant for periodic work.
 */
class HealthImportWorker(
    context: Context,
    params: WorkerParameters,
) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val koin = KoinJavaComponent.getKoin()
        val prefs = koin.get<HealthSyncPreferences>()
        val health = koin.get<HealthConnectService>()
        if (!prefs.readInBackground || !prefs.anyReadEnabled) return Result.success()
        return try {
            if (!health.isAvailable() || !health.has(health.backgroundPermission)) return Result.success()
            if (koin.get<HealthImporter>().importAllIfEnabled()) koin.get<SyncManager>().syncPendingQueue()
            Result.success()
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            koin.get<ErrorReporter>().captureException(e)
            // The next run comes by itself.
            Result.success()
        }
    }

    companion object {
        const val WORK_NAME = "health_import"
        private const val INTERVAL_MINUTES = 60L

        /** Starts or stops the hourly import, as the switch says. */
        fun update(
            context: Context,
            prefs: HealthSyncPreferences,
        ) {
            val workManager = WorkManager.getInstance(context)
            if (!prefs.readInBackground) {
                workManager.cancelUniqueWork(WORK_NAME)
                return
            }
            val work =
                PeriodicWorkRequestBuilder<HealthImportWorker>(INTERVAL_MINUTES, TimeUnit.MINUTES)
                    .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                    .build()
            workManager.enqueueUniquePeriodicWork(WORK_NAME, ExistingPeriodicWorkPolicy.KEEP, work)
        }
    }
}
