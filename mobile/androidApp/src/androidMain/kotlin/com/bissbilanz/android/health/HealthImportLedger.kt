package com.bissbilanz.android.health

import android.content.Context
import java.time.Instant
import java.time.LocalDate
import kotlin.math.roundToLong

/**
 * What the Health Connect import took over, by day and kept on this phone. Without it a day
 * the user deleted looks like one that was never imported, and a value they edited like one
 * that was corrected in Health Connect.
 */
class HealthImportLedger(
    context: Context,
) {
    enum class Kind(
        val key: String,
    ) {
        WEIGHT("weight"),
        SLEEP("sleep"),
    }

    /**
     * [value] is the imported one ([weightValue], [nightValue]), null once the user deleted
     * the day, [quality] a night's estimate, which the user may change on its own, and [at]
     * when the reading was taken or the day deleted.
     */
    data class Reading(
        val value: String?,
        val at: Instant,
        val quality: Double? = null,
    )

    private val prefs = context.getSharedPreferences("health_import_ledger", Context.MODE_PRIVATE)

    fun readings(kind: Kind): Map<String, Reading> =
        prefs.all
            .mapNotNull { (key, stored) ->
                if (!key.startsWith(prefix(kind))) return@mapNotNull null
                decode(stored as? String)?.let { key.removePrefix(prefix(kind)) to it }
            }.toMap()

    /** Null forgets the day. */
    fun record(
        kind: Kind,
        day: String,
        reading: Reading?,
    ) {
        val editor = prefs.edit()
        val oldest = prefix(kind) + LocalDate.now().minusDays(KEPT_DAYS)
        prefs.all.keys
            .filter { it.startsWith(prefix(kind)) && it < oldest }
            .forEach(editor::remove)
        if (reading == null) {
            editor.remove(prefix(kind) + day)
        } else {
            editor.putString(prefix(kind) + day, encode(reading))
        }
        editor.apply()
    }

    /** Days the user deleted: the readings Health Connect has for them so far stay out. */
    fun dismiss(
        kind: Kind,
        days: Collection<String>,
    ) {
        days.forEach { record(kind, it, Reading(value = null, at = Instant.now())) }
    }

    fun clear() {
        prefs.edit().clear().apply()
    }

    private fun prefix(kind: Kind) = "${kind.key}_"

    private fun encode(reading: Reading) =
        listOf(reading.at.toEpochMilli(), reading.quality ?: "", reading.value ?: "").joinToString(SEPARATOR)

    private fun decode(stored: String?): Reading? {
        val (at, quality, value) = stored?.split(SEPARATOR, limit = 3)?.takeIf { it.size == 3 } ?: return null
        return Reading(
            value = value.ifEmpty { null },
            at = Instant.ofEpochMilli(at.toLongOrNull() ?: return null),
            quality = quality.toDoubleOrNull(),
        )
    }

    companion object {
        /** Longer than an import looks back. */
        private const val KEPT_DAYS = 100L
        private const val SEPARATOR = ";"

        /** A weight as it is compared with the ledger: two decimals, as imported. */
        fun weightValue(weightKg: Double): String = (weightKg * 100).roundToLong().toString()

        /**
         * A night's measured figures, beginning with its [intervalValue]. The times are compared
         * as instants, since the server writes them differently than the app.
         */
        fun nightValue(
            bedtime: Instant?,
            wakeTime: Instant?,
            minutes: Int,
            wakeUps: Int?,
        ): String = intervalValue(bedtime, wakeTime) + "$minutes|${wakeUps ?: "-"}"

        fun intervalValue(
            bedtime: Instant?,
            wakeTime: Instant?,
        ): String = "${bedtime?.epochSecond ?: "-"}|${wakeTime?.epochSecond ?: "-"}|"
    }
}
