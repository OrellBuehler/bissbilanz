package com.bissbilanz.android.fasting

import android.os.Build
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

    fun nextRefresh(
        session: FastingSession,
        now: Instant,
    ): Instant? {
        if (reached(session, now)) return null
        val step = refreshStep(session)
        val stepsDone = ((now - session.startedAt) / step).toInt().coerceAtLeast(0)
        return minOf(session.startedAt + step * (stepsDone + 1), session.targetEnd)
    }

    fun requestsPromotion(sdkInt: Int): Boolean = sdkInt >= Build.VERSION_CODES.BAKLAVA
}
