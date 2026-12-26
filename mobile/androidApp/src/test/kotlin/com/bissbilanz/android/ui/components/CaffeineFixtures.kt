package com.bissbilanz.android.ui.components

import com.bissbilanz.analytics.CaffeineEntry
import com.bissbilanz.analytics.CaffeineSleepResult
import com.bissbilanz.analytics.SleepDataPoint
import com.bissbilanz.analytics.computeCaffeineSleepCutoff
import java.time.LocalDate

object CaffeineFixtures {
    private val firstDay = LocalDate.parse("2026-11-01")

    private class Coffee(
        val time: String,
        val mg: Double,
        val quality: Double,
    )

    private fun result(
        coffees: List<Coffee>,
        bedtime: String?,
    ): CaffeineSleepResult =
        computeCaffeineSleepCutoff(
            coffees.mapIndexed { day, coffee ->
                val date = firstDay.plusDays(day.toLong())
                CaffeineEntry(date.toString(), "${date}T${coffee.time}:00Z", coffee.mg)
            },
            coffees.mapIndexed { day, coffee ->
                val date = firstDay.plusDays(day + 1L)
                SleepDataPoint(date.toString(), coffee.quality, 450.0, bedtime?.let { "${date}T$it:00Z" })
            },
            "UTC",
        )

    /** Coffee at 07:00 and 15:00 by turns, 130 mg, with no effect on the night. */
    fun usualDose(
        nights: Int = 28,
        bedtime: String? = "23:45",
    ): CaffeineSleepResult =
        result(
            List(nights) { Coffee(if (it % 2 == 0) "07:00" else "15:00", 130.0, if (it % 4 < 2) 7.0 else 6.8) },
            bedtime,
        )

    /** Nights after coffee at 17:00 or 19:00 are clearly worse than those after 09:00 or 15:00. */
    fun personalCutoff(): CaffeineSleepResult =
        result(
            List(28) {
                when (it % 4) {
                    0 -> Coffee("09:00", 160.0, if (it % 8 == 0) 8.1 else 7.7)
                    1 -> Coffee("15:00", 160.0, if (it % 8 == 1) 7.8 else 7.4)
                    2 -> Coffee("17:00", 160.0, if (it % 8 == 2) 5.6 else 5.2)
                    else -> Coffee("19:00", 160.0, if (it % 8 == 3) 4.7 else 4.4)
                }
            },
            "22:30",
        )
}
