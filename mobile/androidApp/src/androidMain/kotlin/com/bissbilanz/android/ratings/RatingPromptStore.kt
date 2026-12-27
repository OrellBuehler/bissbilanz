package com.bissbilanz.android.ratings

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** What Today's "How was it?" has asked on this device: the last day it was settled and every item asked about. */
data class RatingPromptAsked(
    val answeredOn: String? = null,
    val items: Set<String> = emptySet(),
)

class RatingPromptStore(
    context: Context,
) {
    private val prefs = context.getSharedPreferences("bissbilanz_rating_prompt", Context.MODE_PRIVATE)

    private val _asked =
        MutableStateFlow(RatingPromptAsked(prefs.getString(KEY_ANSWERED_ON, null), prefs.getStringSet(KEY_ITEMS, null).orEmpty().toSet()))
    val asked: StateFlow<RatingPromptAsked> = _asked.asStateFlow()

    /** Rated or put away: no question again today, and never again about [itemId]. */
    fun settle(
        itemId: String,
        today: String,
    ) {
        val settled = RatingPromptAsked(today, _asked.value.items + itemId)
        _asked.value = settled
        prefs
            .edit()
            .putString(KEY_ANSWERED_ON, settled.answeredOn)
            .putStringSet(KEY_ITEMS, settled.items)
            .apply()
    }

    private companion object {
        const val KEY_ANSWERED_ON = "answered_on"
        const val KEY_ITEMS = "items"
    }
}
