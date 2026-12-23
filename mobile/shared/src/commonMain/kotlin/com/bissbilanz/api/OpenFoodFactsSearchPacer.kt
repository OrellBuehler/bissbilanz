package com.bissbilanz.api

import com.bissbilanz.api.generated.model.OpenFoodFactsProduct
import kotlin.time.Clock
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlin.time.Instant

/**
 * Keeps a device's direct text searches within what Open Food Facts allows (10 a minute per IP
 * address), like the server's `createProductSearch`: answers of the last day, at most
 * [SEARCHES_PER_MINUTE] requests in any 60 s and a pause after a refusal. Not thread-safe.
 */
class OpenFoodFactsSearchPacer(
    private val clock: Clock = Clock.System,
) {
    private class Answer(
        val products: List<OpenFoodFactsProduct>,
        val at: Instant,
    )

    // Oldest first: a query answered again moves to the end.
    private val answers = LinkedHashMap<String, Answer>()
    private val sentAt = ArrayDeque<Instant>()
    private var pausedUntil = Instant.DISTANT_PAST

    fun cached(query: String): List<OpenFoodFactsProduct>? = answers[key(query)]?.takeIf { clock.now() - it.at < CACHE_TTL }?.products

    fun remember(
        query: String,
        products: List<OpenFoodFactsProduct>,
    ) {
        val key = key(query)
        answers.remove(key)
        answers[key] = Answer(products, clock.now())
        if (answers.size > CACHE_ENTRIES) answers.remove(answers.keys.first())
    }

    /** Whether a request may be sent now; a yes counts it. */
    fun mayAsk(): Boolean {
        val now = clock.now()
        if (now < pausedUntil) return false
        while (sentAt.isNotEmpty() && now - sentAt.first() >= WINDOW) sentAt.removeFirst()
        if (sentAt.size >= SEARCHES_PER_MINUTE) return false
        sentAt.addLast(now)
        return true
    }

    /** After a refusal nothing is sent for a minute, or for `Retry-After` when that is longer. */
    fun refused(retryAfterSeconds: Long?) {
        pausedUntil = clock.now() + (retryAfterSeconds ?: 0L).coerceIn(MIN_PAUSE_SECONDS, MAX_PAUSE_SECONDS).seconds
    }

    private fun key(query: String) = term(query).lowercase()

    companion object {
        const val SEARCHES_PER_MINUTE = 9
        private const val CACHE_ENTRIES = 50
        private const val MIN_PAUSE_SECONDS = 60L
        private const val MAX_PAUSE_SECONDS = 3600L
        private val CACHE_TTL = 24.hours
        private val WINDOW = 1.minutes
        private val WHITESPACE = Regex("\\s+")

        /** [query] as it is sent: trimmed, each run of whitespace one space. */
        fun term(query: String): String = query.trim().replace(WHITESPACE, " ")
    }
}
