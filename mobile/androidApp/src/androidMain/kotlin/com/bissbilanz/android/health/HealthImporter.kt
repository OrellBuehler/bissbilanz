package com.bissbilanz.android.health

import com.bissbilanz.ErrorReporter
import com.bissbilanz.api.generated.model.DayProperties
import com.bissbilanz.api.generated.model.SleepCreate
import com.bissbilanz.api.generated.model.SleepUpdate
import com.bissbilanz.model.WeightCreate
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.SleepRepository
import com.bissbilanz.repository.WeightRepository
import com.bissbilanz.util.DayPropertiesField
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.first
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit

/**
 * Pulls weight, sleep and activity calories out of Health Connect into the app's own
 * store, matching the iOS HealthKitImporter: a fixed look-back window, one entry per
 * day, and days that already have an entry are left alone so a manual log always wins.
 */
class HealthImporter(
    private val health: HealthConnectService,
    private val prefs: HealthSyncPreferences,
    private val weightRepository: WeightRepository,
    private val sleepRepository: SleepRepository,
    private val entryRepository: EntryRepository,
    private val errorReporter: ErrorReporter,
) {
    suspend fun importAllIfEnabled(): Boolean {
        if (!health.isAvailable()) return false
        val weights = importWeightsIfEnabled()
        val sleep = importSleepIfEnabled()
        val activity = importActivityIfEnabled()
        return weights || sleep || activity
    }

    suspend fun importWeightsIfEnabled(): Boolean {
        if (!prefs.readWeight) return false
        return try {
            val samples = health.readWeights(since())
            if (samples.isEmpty()) return false
            val existing =
                weightRepository
                    .entries()
                    .first()
                    .map { it.entryDate }
                    .toSet()
            // Latest sample per day wins, mirroring iOS.
            val latestPerDay = samples.associateBy { it.date }
            var imported = false
            latestPerDay.values
                .filter { it.date !in existing }
                .forEach { sample ->
                    weightRepository.createEntry(
                        WeightCreate(weightKg = sample.weightKg, entryDate = sample.date),
                    )
                    imported = true
                }
            if (imported) prefs.lastSyncedAt = Instant.now()
            imported
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            errorReporter.captureException(e)
            false
        }
    }

    suspend fun importSleepIfEnabled(): Boolean {
        if (!prefs.readSleep) return false
        return try {
            val nights = health.readSleep(since())
            if (nights.isEmpty()) return false
            val existing =
                sleepRepository
                    .entries()
                    .first()
                    .map { it.entryDate }
                    .toSet()
            // One night per day, the longest session winning: Health Connect files a
            // nap and the night it ends on under the same date, and importing both
            // would leave the day with two sleep entries.
            val longestPerDay =
                nights
                    .groupBy { it.date }
                    .mapValues { (_, sessions) -> sessions.maxBy { it.durationMinutes } }
            var imported = false
            longestPerDay.values
                .filter { it.date !in existing }
                .forEach { night ->
                    sleepRepository.createEntry(
                        SleepCreate(
                            durationMinutes = night.durationMinutes,
                            quality = night.quality,
                            entryDate = night.date,
                            bedtime = night.bedtime.toString(),
                            wakeTime = night.wakeTime.toString(),
                            wakeUps = night.wakeUps,
                        ),
                    )
                    imported = true
                }
            if (imported) prefs.lastSyncedAt = Instant.now()
            imported
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            errorReporter.captureException(e)
            false
        }
    }

    /**
     * Pulls active calories into each day's `activityCalories`: the workouts' or the whole
     * day's ([HealthSyncPreferences.activityScope]). The first import, and the first after
     * the scope changed, covers the full [IMPORT_WINDOW_DAYS]; a steady-state one starts
     * [ACTIVITY_RESCAN_WINDOW_DAYS] days before the last.
     */
    suspend fun importActivityIfEnabled(): Boolean {
        if (!prefs.readActivity) return false
        return try {
            importActivity(prefs.activityScope)
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            errorReporter.captureException(e)
            false
        }
    }

    private suspend fun importActivity(scope: HealthActivityScope): Boolean {
        val zone = ZoneId.systemDefault()
        val now = Instant.now()
        val lastDay = now.atZone(zone).toLocalDate()
        val isFullImport = prefs.importedActivityScope != scope
        val fullWindowStart = lastDay.minusDays(IMPORT_WINDOW_DAYS)
        val lastImport = prefs.lastActivityImportAt?.atZone(zone)?.toLocalDate()
        // Whole days only: a day cut off at this hour would lose its morning.
        val firstDay =
            if (isFullImport || lastImport == null) {
                fullWindowStart
            } else {
                maxOf(fullWindowStart, lastImport.minusDays(ACTIVITY_RESCAN_WINDOW_DAYS))
            }

        // Most days were never opened on this phone, so only the server knows which of
        // them were entered by hand. A full import waits for it.
        val synced = entryRepository.refreshDayProperties(firstDay.toString(), lastDay.toString())
        if (isFullImport && !synced) return false

        val readings = readActivity(scope, isFullImport, firstDay, lastDay, now, zone) ?: return false
        val stored = entryRepository.localDayProperties(firstDay.toString(), lastDay.toString())
        var imported = false
        for ((date, kcal) in activityChanges(readings, stored)) {
            // Switched off or to the other scope meanwhile: that import decides.
            if (!prefs.readActivity || prefs.activityScope != scope) return imported
            if (kcal == null) {
                entryRepository.setDayProperties(date = date, cleared = CLEARED_ACTIVITY)
            } else {
                entryRepository.setDayProperties(
                    date = date,
                    activityCalories = kcal,
                    activityCaloriesSource = DayProperties.ActivityCaloriesSource.health_connect,
                )
            }
            imported = true
        }
        prefs.lastActivityImportAt = now
        prefs.importedActivityScope = scope
        if (imported) prefs.lastSyncedAt = now
        return imported
    }

    private suspend fun readActivity(
        scope: HealthActivityScope,
        isFullImport: Boolean,
        firstDay: LocalDate,
        lastDay: LocalDate,
        now: Instant,
        zone: ZoneId,
    ): ActivityReadings? {
        if (scope == HealthActivityScope.ALL_ACTIVITY) {
            val kcal = health.readDailyActiveCalories(firstDay, lastDay) ?: return null
            return ActivityReadings(kcal.mapKeys { it.key.toString() })
        }
        val workouts = health.readWorkoutActiveCalories(firstDay.atStartOfDay(zone).toInstant(), now) ?: return null
        val active = if (isFullImport) health.readDailyActiveCalories(firstDay, lastDay) ?: return null else emptyMap()
        return ActivityReadings(
            kcal = workouts.mapKeys { it.key.toString() },
            withoutWorkout = (active.keys - workouts.keys).map { it.toString() }.toSet(),
        )
    }

    /**
     * Rewrites nights already imported with freshly derived values, which the normal
     * import can't do because it skips any date that already has an entry. Needed
     * after the quality derivation changes, or to pull in a night Health Connect
     * only just finished writing. Destructive by design — it overwrites hand-edited
     * nights too, so it is only ever reached through an explicit, confirmed action
     * in the UI. There is no import cursor to reset first: unlike iOS, this importer
     * always rescans the fixed [IMPORT_WINDOW_DAYS] window, so a normal re-run of
     * [importSleepIfEnabled] would just keep skipping the same already-logged dates.
     * Returns how many nights actually changed.
     */
    suspend fun reimportSleep(): Int {
        if (!health.isAvailable()) return 0
        return try {
            val nights = health.readSleep(since())
            if (nights.isEmpty()) return 0
            val longestPerDay =
                nights
                    .groupBy { it.date }
                    .mapValues { (_, sessions) -> sessions.maxBy { it.durationMinutes } }
            val existing = sleepRepository.entries().first().associateBy { it.entryDate }
            var updated = 0
            for (night in longestPerDay.values) {
                val entry = existing[night.date]
                if (entry == null) {
                    sleepRepository.createEntry(
                        SleepCreate(
                            durationMinutes = night.durationMinutes,
                            quality = night.quality,
                            entryDate = night.date,
                            bedtime = night.bedtime.toString(),
                            wakeTime = night.wakeTime.toString(),
                            wakeUps = night.wakeUps,
                        ),
                    )
                    updated++
                    continue
                }
                // Skip untouched nights so an unchanged re-import doesn't queue 90
                // pointless uploads.
                if (entry.durationMinutes == night.durationMinutes &&
                    entry.quality == night.quality &&
                    entry.wakeUps == night.wakeUps
                ) {
                    continue
                }
                sleepRepository.updateEntry(
                    entry.id,
                    SleepUpdate(
                        durationMinutes = night.durationMinutes,
                        quality = night.quality,
                        bedtime = night.bedtime.toString(),
                        wakeTime = night.wakeTime.toString(),
                        wakeUps = night.wakeUps,
                    ),
                )
                updated++
            }
            if (updated > 0) prefs.lastSyncedAt = Instant.now()
            updated
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            errorReporter.captureException(e)
            0
        }
    }

    private fun since(): Instant = Instant.now().minus(IMPORT_WINDOW_DAYS, ChronoUnit.DAYS)

    private companion object {
        /** How far back imports look, matching the iOS window. */
        const val IMPORT_WINDOW_DAYS = 90L

        /** How far back past the last one a steady-state activity import reaches. */
        const val ACTIVITY_RESCAN_WINDOW_DAYS = 3L

        val CLEARED_ACTIVITY = setOf(DayPropertiesField.ACTIVITY_CALORIES, DayPropertiesField.ACTIVITY_CALORIES_SOURCE)
    }
}

/**
 * What Health Connect holds for the days of an activity import: [kcal] by day, and the
 * days [withoutWorkout], which have active calories but no workout. Only a full import of
 * workouts looks for those: they may still hold a whole day's calories from the other scope.
 */
internal data class ActivityReadings(
    val kcal: Map<String, Int>,
    val withoutWorkout: Set<String> = emptySet(),
)

/**
 * The days an import changes, oldest first, each with its new activity calories or null to
 * clear them. It fills days without activity calories and keeps the ones it filled itself up
 * to date; a value entered by hand, from another health app or without a source (entered
 * before sources were kept) is never touched.
 */
internal fun activityChanges(
    readings: ActivityReadings,
    stored: Map<String, DayProperties>,
): List<Pair<String, Int?>> {
    fun isImported(day: String) = stored[day]?.activityCaloriesSource == DayProperties.ActivityCaloriesSource.health_connect

    val written =
        readings.kcal.filter { (day, kcal) ->
            val current = stored[day]?.activityCalories
            kcal > 0 && (current == null || (isImported(day) && current != kcal))
        }
    val cleared = readings.withoutWorkout.filter { isImported(it) && stored[it]?.activityCalories != null }
    return (written.toList() + cleared.map { it to null }).sortedBy { it.first }
}
