package com.bissbilanz.android.outbox

/** Tells the user about something the server refused after they had gone on with something else. */
interface OutboxAlerts {
    fun mealRefused(description: String?)

    fun replyRefused(text: String)

    fun taskChangeRefused()

    fun chatMessageRefused(text: String)
}
