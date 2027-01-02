package com.bissbilanz.android.health

import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.health.HealthImportLedger.Kind
import com.bissbilanz.api.generated.model.DayProperties
import com.bissbilanz.api.generated.model.SleepCreate
import com.bissbilanz.api.generated.model.SleepEntry
import com.bissbilanz.api.generated.model.SleepUpdate
import com.bissbilanz.api.generated.model.WeightEntry
import com.bissbilanz.api.generated.model.WeightUpdate
import com.bissbilanz.model.WeightCreate
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.SleepRepository
import com.bissbilanz.repository.WeightRepository
import com.bissbilanz.util.DayPropertiesField
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlin.math.roundToLong

/**
 * Pulls weight, sleep and activity calories out of Health Connect into the app's own
 * store, matching the iOS HealthKitImporter: a fixed look-back window, one entry per
 * day, and days that already have an entry are left alone so a manual log always wins.
 * The [HealthImportLedger] tells an untouched import, which follows a correction made in
 * Health Connect, from one the user edited or deleted.
 */
class HealthImporter(
    private val health: HealthConnectService,
    private val prefs: HealthSyncPreferences,
    private val weightRepository: WeightRepository,
    private val sleepRepository: SleepRepository,
    private val entryRepository: EntryRepository,
    private val errorReporter: ErrorReporter,
    private val ledger: HealthImportLedger,
) {
    /** One import at a time: two at once would both add the day neither of them finds. */
    private val lock = Mutex()

    suspend fun importAllIfEnabled(): Boolean {
        if (!health.isAvailable()) return false
        val weights = importWeightsIfEnabled()
        val sleep = importSleepIfEnabled()
        val activity = importActivityIfEnabled()
        return weights || sleep || activity
    }

    /**
     * The latest reading of a day wins. A day that already has an entry is left alone unless
     * that is an untouched import whose reading was corrected in Health Connect.
     */
    suspend fun importWeightsIfEnabled(): Boolean = lock.withLock { importWeights() }

    private suspend fun importWeights(): Boolean {
        if (!prefs.readWeight) return false
        return try {
            val samples = health.readWeights(since())
            if (samples.isEmpty()) return false
            val known = ledger.readings(Kind.WEIGHT)
            val changes =
                knowingTheServer({ it.entryId == null }, weightRepository::refresh) {
                    weightChanges(samples, weightRepository.entries().first(), known)
                }
            for (change in changes) {
                // Recorded before the save, whose export asks the ledger what Health
                // Connect already has.
                val reading = HealthImportLedger.Reading(HealthImportLedger.weightValue(change.weightKg), change.readAt)
                recording(Kind.WEIGHT, change.day, reading, known[change.day]) {
                    if (change.entryId == null) {
                        weightRepository.createEntry(WeightCreate(weightKg = change.weightKg, entryDate = change.day))
                    } else {
                        weightRepository.updateEntry(change.entryId, WeightUpdate(weightKg = change.weightKg))
                    }
                }
            }
            if (changes.isNotEmpty()) prefs.lastSyncedAt = Instant.now()
            changes.isNotEmpty()
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            errorReporter.captureException(e)
            false
        }
    }

    /**
     * One night per day. A day that already has an entry is left alone unless that is an
     * untouched import and Health Connect has since changed the night.
     */
    suspend fun importSleepIfEnabled(): Boolean = lock.withLock { importSleep() }

    private suspend fun importSleep(): Boolean {
        if (!prefs.readSleep) return false
        return try {
            val nights = readNights()
            if (nights.isEmpty()) return false
            val known = ledger.readings(Kind.SLEEP)
            val changes =
                knowingTheServer({ it.entryId == null }, sleepRepository::refresh) {
                    sleepChanges(nights, sleepRepository.entries().first(), known)
                }
            changes.forEach { save(it, known[it.night.date]) }
            if (changes.isNotEmpty()) prefs.lastSyncedAt = Instant.now()
            changes.isNotEmpty()
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            errorReporter.captureException(e)
            false
        }
    }

    /**
     * What an import [changes]. Before it adds a day it asks the server once, since the day may
     * have been logged on another device and the import would replace that entry. Offline it
     * goes by what is here.
     */
    private suspend fun <T> knowingTheServer(
        isNew: (T) -> Boolean,
        refresh: suspend () -> Unit,
        changes: suspend () -> List<T>,
    ): List<T> {
        val local = changes()
        if (local.none(isNew)) return local
        try {
            refresh()
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            errorReporter.captureException(e)
            return local
        }
        return changes()
    }

    /**
     * The longest session of each day: Health Connect files a nap and the night it ends on
     * under the same date, and importing both would leave the day with two sleep entries.
     */
    private suspend fun readNights(): List<SleepNight> =
        health
            .readSleep(since())
            .groupBy { it.date }
            .map { (_, sessions) -> sessions.maxBy { it.durationMinutes } }

    private suspend fun save(
        change: SleepChange,
        known: HealthImportLedger.Reading?,
    ) {
        val night = change.night
        val reading = HealthImportLedger.Reading(night.ledgerValue(), night.wakeTime, night.quality)
        recording(Kind.SLEEP, night.date, reading, known) {
            if (change.entryId == null) {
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
            } else {
                sleepRepository.updateEntry(
                    change.entryId,
                    SleepUpdate(
                        durationMinutes = night.durationMinutes,
                        quality = night.quality.takeUnless { change.keepsQuality },
                        bedtime = night.bedtime.toString(),
                        wakeTime = night.wakeTime.toString(),
                        wakeUps = night.wakeUps,
                    ),
                )
            }
        }
    }

    /** Records the reading, saves it, and puts back what was [known] if that fails. */
    private suspend fun recording(
        kind: Kind,
        day: String,
        reading: HealthImportLedger.Reading,
        known: HealthImportLedger.Reading?,
        save: suspend () -> Unit,
    ) {
        ledger.record(kind, day, reading)
        try {
            save()
        } catch (e: Exception) {
            ledger.record(kind, day, known)
            throw e
        }
    }

    /**
     * Pulls active calories into each day's `activityCalories`: the workouts' or the whole
     * day's ([HealthSyncPreferences.activityScope]). The first import, and the first after
     * the scope changed, covers the full [IMPORT_WINDOW_DAYS]; a steady-state one starts
     * [ACTIVITY_RESCAN_WINDOW_DAYS] days before the last.
     */
    suspend fun importActivityIfEnabled(): Boolean =
        lock.withLock {
            if (!prefs.readActivity) return@withLock false
            try {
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
     * Rewrites nights already imported with freshly derived values, which the normal import
     * can't do because it leaves a date with an entry alone. Needed after the quality
     * derivation changes. Destructive by design: it overwrites hand-edited nights and brings
     * back deleted ones, so it is only ever reached through an explicit, confirmed action in
     * the UI. Returns how many nights actually changed.
     */
    suspend fun reimportSleep(): Int = lock.withLock { rewriteNights() }

    private suspend fun rewriteNights(): Int {
        if (!health.isAvailable()) return 0
        return try {
            val existing = sleepRepository.entries().first().associateBy { it.entryDate }
            val known = ledger.readings(Kind.SLEEP)
            // Skip untouched nights so an unchanged re-import doesn't queue 90
            // pointless uploads.
            val changed =
                readNights().filterNot { night ->
                    val entry = existing[night.date]
                    entry?.durationMinutes == night.durationMinutes &&
                        entry.quality == night.quality &&
                        entry.wakeUps == night.wakeUps
                }
            changed.forEach { save(SleepChange(it, existing[it.date]?.id), known[it.date]) }
            if (changed.isNotEmpty()) prefs.lastSyncedAt = Instant.now()
            changed.size
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            errorReporter.captureException(e)
            0
        }
    }

    /** Whole days only: a reading before the cut would look deleted. */
    private fun since(): Instant {
        val zone = ZoneId.systemDefault()
        return LocalDate
            .now(zone)
            .minusDays(IMPORT_WINDOW_DAYS)
            .atStartOfDay(zone)
            .toInstant()
    }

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

/** The day's new weight, and the entry to correct or null for a new one. */
internal data class WeightChange(
    val day: String,
    val weightKg: Double,
    val readAt: Instant,
    val entryId: String?,
)

/**
 * The days a weight import changes, oldest first. A day the user deleted comes back only with
 * a later reading. An entry follows Health Connect while it still has the imported value and
 * the reading behind it is gone, which is how a correction looks there.
 */
internal fun weightChanges(
    samples: List<WeightSample>,
    stored: List<WeightEntry>,
    ledger: Map<String, HealthImportLedger.Reading>,
): List<WeightChange> {
    val entries = stored.associateBy { it.entryDate }
    return samples
        .groupBy { it.date }
        .mapNotNull { (day, readings) ->
            val latest = readings.maxBy { it.time }
            val weightKg = (latest.weightKg * 100).roundToLong() / 100.0
            val known = ledger[day]
            val entry = entries[day]
            val isChange =
                when {
                    entry == null -> known == null || latest.time > known.at
                    known?.value != HealthImportLedger.weightValue(entry.weightKg) -> false
                    known.value == HealthImportLedger.weightValue(weightKg) -> false
                    else -> readings.none { it.time == known.at && HealthImportLedger.weightValue(it.weightKg) == known.value }
                }
            if (isChange) WeightChange(day, weightKg, latest.time, entry?.id) else null
        }.sortedBy { it.day }
}

/** The night to save, and the entry to correct or null for a new one. */
internal data class SleepChange(
    val night: SleepNight,
    val entryId: String?,
    /** The user rated the night themselves. */
    val keepsQuality: Boolean = false,
)

/**
 * The nights a sleep import changes. A night the user deleted stays away, and one whose times
 * they edited is never touched; an untouched import follows what Health Connect has now.
 */
internal fun sleepChanges(
    nights: List<SleepNight>,
    stored: List<SleepEntry>,
    ledger: Map<String, HealthImportLedger.Reading>,
): List<SleepChange> {
    val entries = stored.associateBy { it.entryDate }
    return nights.mapNotNull { night ->
        val known = ledger[night.date]
        val entry = entries[night.date]
        when {
            entry == null -> if (known == null) SleepChange(night, entryId = null) else null
            known?.value == null || known.value != entry.ledgerValue() || known.value == night.ledgerValue() -> null
            else -> SleepChange(night, entry.id, keepsQuality = entry.quality != known.quality)
        }
    }
}

internal fun SleepNight.ledgerValue(): String = HealthImportLedger.nightValue(bedtime, wakeTime, durationMinutes, wakeUps)

internal fun SleepEntry.ledgerValue(): String = HealthImportLedger.nightValue(instant(bedtime), instant(wakeTime), durationMinutes, wakeUps)

/** When the night began and ended, null without both times. */
internal fun SleepEntry.interval(): Pair<Instant, Instant>? {
    val start = instant(bedtime) ?: return null
    val end = instant(wakeTime) ?: return null
    return if (start < end) start to end else null
}

private fun instant(time: String?): Instant? = time?.let { runCatching { Instant.parse(it) }.getOrNull() }
