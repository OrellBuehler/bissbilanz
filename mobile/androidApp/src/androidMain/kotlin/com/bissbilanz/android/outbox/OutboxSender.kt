package com.bissbilanz.android.outbox

/** Knows how one kind of item reaches the server. */
interface OutboxSender {
    fun sends(payload: OutboxPayload): Boolean

    /**
     * Sends [item]. [keep] stores what is done so far (uploaded photos) for the next attempt.
     * Returns what to do with the answer, which is left out when the item was taken back meanwhile.
     */
    suspend fun send(
        item: OutboxItem,
        photos: List<DevicePhoto>,
        keep: suspend (OutboxPayload) -> Unit,
    ): () -> Unit

    /**
     * Why the server does not take the item, or null while the same request can still go through.
     * [last] when it has failed too often for the server to be the reason.
     */
    fun refusalOf(
        payload: OutboxPayload,
        error: Exception,
        last: Boolean,
    ): OutboxRefusal?

    /** The item was refused, and nobody was waiting for the answer. */
    fun refusedLate(item: OutboxItem)
}
