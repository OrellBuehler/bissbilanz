package com.bissbilanz.android.outbox

import com.bissbilanz.api.ApiException
import com.bissbilanz.api.HTTP_STATUS_UPDATE_REQUIRED
import com.bissbilanz.api.UnauthorizedException
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeoutOrNull
import java.io.IOException

private val OUTAGE_STATUSES = setOf(401, 408, 425, HTTP_STATUS_UPDATE_REQUIRED, 429, 502, 503, 504)

/**
 * No answer, or one that says the server is down or busy, wants the user to sign in again or the
 * app to be updated: the same request can go through later, however long that takes.
 */
fun Throwable.isOutage(): Boolean =
    when (this) {
        is UnauthorizedException -> true
        is ApiException -> statusCode in OUTAGE_STATUSES
        else -> generateSequence(this) { it.cause }.any { it is IOException }
    }

/**
 * Runs [attempt] again and again while [needed]: after a while that grows from 10 s to a minute,
 * and as soon as the connection is back.
 */
suspend fun retryThroughOutage(
    isOnline: StateFlow<Boolean>,
    needed: () -> Boolean,
    attempt: suspend () -> Unit,
) {
    var wait = 10_000L
    while (needed()) {
        withTimeoutOrNull(wait) { isOnline.drop(1).first { it } }
        wait = (wait * 2).coerceAtMost(60_000L)
        attempt()
    }
}
