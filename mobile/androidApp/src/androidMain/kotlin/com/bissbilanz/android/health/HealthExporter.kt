package com.bissbilanz.android.health

import android.content.Context
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.health.HealthImportLedger.Kind
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.SleepRepository
import com.bissbilanz.repository.WeightRepository
import com.bissbilanz.util.resolvedCalories
import com.bissbilanz.util.resolvedCarbs
import com.bissbilanz.util.resolvedFat
import com.bissbilanz.util.resolvedFiber
import com.bissbilanz.util.resolvedProtein
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.time.Instant
import java.time.LocalDate

/**
 * Pushes the app's own entries out to Health Connect.
 *
 * Health Connect has no upsert, so each export records what it last wrote in
 * [markers] and skips when nothing changed. Without that, every unrelated
 * repository change — a food edit, a widget refresh — would append another
 * duplicate record for the same day.
 */
class HealthExporter(
    context: Context,
    private val health: HealthConnectService,
    private val prefs: HealthSyncPreferences,
    private val weightRepository: WeightRepository,
    private val sleepRepository: SleepRepository,
    private val entryRepository: EntryRepository,
    private val errorReporter: ErrorReporter,
    private val ledger: HealthImportLedger,
    private val nutrition: HealthNutritionReader,
) {
    private val markers = context.getSharedPreferences("health_export_markers", Context.MODE_PRIVATE)

    /** One export at a time, so two quick edits of a day arrive in order. */
    private val writeBackLock = Mutex()

    /**
     * Brings Health Connect in line with the weights: the newest is written once, and the
     * [edited] days (changed or deleted since) correct what the app wrote for them before.
     * The import ledger hears of deleted days first, so they are not imported again.
     */
    suspend fun exportWeights(edited: Set<String> = emptySet()) =
        writeBackLock.withLock {
            runSafely {
                val weights = weightRepository.entries().first().associateBy { it.entryDate }
                ledger.dismiss(Kind.WEIGHT, edited - weights.keys)
                if (!prefs.writeWeight || !health.isAvailable()) return@runSafely
                val imported = ledger.readings(Kind.WEIGHT)
                val latest = weights.keys.maxOrNull()
                for (day in (edited + setOfNotNull(latest)).sorted()) {
                    val weightKg = weights[day]?.weightKg
                    writeBack(
                        WriteBack(
                            day = day,
                            value = weightKg?.toString(),
                            isLatest = day == latest,
                            isEdited = day in edited,
                            isInHealth = weightKg != null && imported[day]?.value == HealthImportLedger.weightValue(weightKg),
                        ),
                        markerKey = KEY_WEIGHT,
                        hasOwn = { health.hasOwnWeight(day) },
                        deleteOwn = { health.deleteOwnWeight(day) },
                        write = { weightKg != null && health.writeWeight(weightKg, day) },
                    )
                }
            }
        }

    /**
     * The same for the nights. One without both times is not written: Health Connect needs a
     * real interval.
     */
    suspend fun exportSleep(edited: Set<String> = emptySet()) =
        writeBackLock.withLock {
            runSafely {
                val nights = sleepRepository.entries().first().associateBy { it.entryDate }
                ledger.dismiss(Kind.SLEEP, edited - nights.keys)
                if (!prefs.writeSleep || !health.isAvailable()) return@runSafely
                val imported = ledger.readings(Kind.SLEEP)
                val latest = nights.keys.maxOrNull()
                for (day in (edited + setOfNotNull(latest)).sorted()) {
                    val (bedtime, wakeTime) = nights[day]?.interval() ?: (null to null)
                    val interval = HealthImportLedger.intervalValue(bedtime, wakeTime)
                    writeBack(
                        WriteBack(
                            day = day,
                            value = if (bedtime == null) null else "$bedtime:$wakeTime",
                            isLatest = day == latest,
                            isEdited = day in edited,
                            isInHealth = bedtime != null && imported[day]?.value?.startsWith(interval) == true,
                        ),
                        markerKey = KEY_SLEEP,
                        hasOwn = { health.hasOwnSleep(day) },
                        deleteOwn = { health.deleteOwnSleep(day) },
                        write = { bedtime != null && wakeTime != null && health.writeSleep(bedtime, wakeTime, day) },
                    )
                }
            }
        }

    /**
     * Writes the day, or deletes what the app wrote for it where there is nothing to write
     * any more. An older day is only written if it was before.
     */
    private suspend fun writeBack(
        change: WriteBack,
        markerKey: String,
        hasOwn: suspend () -> Boolean,
        deleteOwn: suspend () -> Boolean,
        write: suspend () -> Boolean,
    ) {
        val marker = markers.getString(markerKey, null)
        if (!change.isNeeded(marker)) return
        val writes = change.value != null && !change.isInHealth
        val isStale = if (writes) change.isLatest || hasOwn() else hasOwn()
        // Only remember what actually landed: a marker stored after a denied
        // permission or a failed write would skip that value forever.
        if (isStale && !(if (writes) write() else deleteOwn())) return
        if (change.isLatest || marker?.startsWith(change.day) == true) {
            markers.edit().putString(markerKey, change.marker).apply()
        }
        if (isStale) prefs.lastSyncedAt = Instant.now()
    }

    /**
     * Markers are per date: refreshes export whichever day was refreshed, so a
     * single last-write marker would see today and a viewed past day alternate
     * and rewrite both on every visit.
     */
    suspend fun exportNutrition(date: String) {
        if (!prefs.writeNutrition || !health.isAvailable()) return
        runSafely {
            val entries = entryRepository.entriesByDate(date).first()
            val key = "$KEY_NUTRITION_PREFIX$date"
            val previous = markers.getString(key, null)
            // An empty day that was never exported has nothing to zero out;
            // one that was exported before must be rewritten to zeros.
            if (entries.isEmpty() && previous == null) return@runSafely
            val calories = entries.sumOf { it.resolvedCalories() }
            val protein = entries.sumOf { it.resolvedProtein() }
            val carbs = entries.sumOf { it.resolvedCarbs() }
            val fat = entries.sumOf { it.resolvedFat() }
            val fiber = entries.sumOf { it.resolvedFiber() }
            val extended = nutrition.totals(entries, prefs.enabledNutrientKeys())
            val marker = "$calories:$protein:$carbs:$fat:$fiber:${extended.toSortedMap()}"
            if (previous == marker) return@runSafely
            if (health.writeNutrition(date, calories, protein, carbs, fat, fiber, extended)) {
                markers.edit().putString(key, marker).apply()
                pruneMarkers(KEY_NUTRITION_PREFIX, date)
                prefs.lastSyncedAt = Instant.now()
            }
        }
    }

    /** Writes the day's water counter; a day cleared after it was written is deleted again. */
    suspend fun exportWater(date: String) =
        writeBackLock.withLock {
            if (!prefs.writeWater || !health.isAvailable()) return@withLock
            runSafely {
                val waterMl = entryRepository.localDayProperties(date)?.waterMl ?: 0
                val key = "$KEY_WATER_PREFIX$date"
                val previous = markers.getString(key, null)
                if (previous == "$waterMl" || (waterMl <= 0 && previous == null)) return@runSafely
                val landed = if (waterMl > 0) health.writeWater(date, waterMl) else health.deleteWater(date)
                if (landed) {
                    markers.edit().putString(key, "$waterMl").apply()
                    pruneMarkers(KEY_WATER_PREFIX, date)
                    prefs.lastSyncedAt = Instant.now()
                }
            }
        }

    /**
     * Drops a kind's markers older than 30 days so the prefs file doesn't
     * grow one key per day forever. Keys embed yyyy-MM-dd dates, so string
     * order is date order.
     */
    private fun pruneMarkers(
        prefix: String,
        currentDate: String,
    ) {
        val cutoff = "$prefix${LocalDate.parse(currentDate).minusDays(30)}"
        val stale = markers.all.keys.filter { it.startsWith(prefix) && it < cutoff }
        if (stale.isEmpty()) return
        val editor = markers.edit()
        stale.forEach(editor::remove)
        editor.apply()
    }

    private inline fun runSafely(block: () -> Unit) {
        try {
            block()
        } catch (e: Exception) {
            if (e is CancellationException) throw e
            errorReporter.captureException(e)
        }
    }

    private companion object {
        const val KEY_WEIGHT = "last_weight"
        const val KEY_SLEEP = "last_sleep"
        const val KEY_NUTRITION_PREFIX = "last_nutrition_"
        const val KEY_WATER_PREFIX = "last_water_"
    }
}

/**
 * What the app has for one day, for Health Connect to follow: [value] is null where there is
 * none to write, and [isInHealth] says that it came out of Health Connect, where its own
 * source keeps it and a copy would only duplicate it.
 */
internal data class WriteBack(
    val day: String,
    val value: String?,
    val isLatest: Boolean,
    val isEdited: Boolean,
    val isInHealth: Boolean,
) {
    val marker = "$day:${value ?: "deleted"}"

    /**
     * The newest day is written when it differs from what was [lastWritten]. That never goes
     * back to an older day, which a deleted newest one would otherwise bring up.
     */
    fun isNeeded(lastWritten: String?): Boolean =
        isEdited || (isLatest && value != null && lastWritten != marker && lastWritten.orEmpty().take(day.length) <= day)
}
