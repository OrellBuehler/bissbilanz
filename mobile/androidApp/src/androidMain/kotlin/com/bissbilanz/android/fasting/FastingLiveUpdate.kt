package com.bissbilanz.android.fasting

import android.os.Build
import kotlinx.datetime.DateTimeUnit
import kotlinx.datetime.TimeZone
import kotlinx.datetime.atStartOfDayIn
import kotlinx.datetime.plus
import kotlinx.datetime.toLocalDateTime
import kotlin.time.Duration
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Instant

object FastingLiveUpdate {
    const val PROGRESS_MAX = 100

    private const val STEPS_PER_FAST = 40
    private val minStep = 10.minutes
    private val maxStep = 30.minutes

    fun progress(
        session: FastingSession,
        now: Instant,
    ): Int = (session.progress(now) * PROGRESS_MAX).toInt()

    fun reached(
        session: FastingSession,
        now: Instant,
    ): Boolean = now >= session.targetEnd

    fun refreshStep(session: FastingSession): Duration = (session.targetHours.hours / STEPS_PER_FAST).coerceIn(minStep, maxStep)

    /**
     * The next redraw: the next progress step until the target, then once more at the
     * following midnight so "reached at 22:48" gains its date, then none.
     */
    fun nextRefresh(
        session: FastingSession,
        now: Instant,
        zone: TimeZone = TimeZone.currentSystemDefault(),
    ): Instant? {
        if (reached(session, now)) {
            val reachedOn = session.targetEnd.toLocalDateTime(zone).date
            if (reachedOn != now.toLocalDateTime(zone).date) return null
            return reachedOn.plus(1, DateTimeUnit.DAY).atStartOfDayIn(zone)
        }
        val step = refreshStep(session)
        val stepsDone = ((now - session.startedAt) / step).toInt().coerceAtLeast(0)
        return minOf(session.startedAt + step * (stepsDone + 1), session.targetEnd)
    }

    /** The promotion request and its permission are API 36.1; 36.0 gets the plain ongoing notification. */
    fun requestsPromotion(
        sdkInt: Int,
        sdkIntFull: Int,
    ): Boolean = sdkInt >= Build.VERSION_CODES.BAKLAVA && sdkIntFull >= Build.VERSION_CODES_FULL.BAKLAVA_1

    fun requestsPromotion(): Boolean =
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.BAKLAVA &&
            requestsPromotion(Build.VERSION.SDK_INT, Build.VERSION.SDK_INT_FULL)
}
