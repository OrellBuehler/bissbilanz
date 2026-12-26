package com.bissbilanz.util

const val RATING_PROMPT_MIN_KCAL = 250.0

/** One of yesterday's entries: [itemId] is its food or recipe (null for a quick entry), [kcal] the whole entry's. */
data class RatingPromptEntry(
    val id: String,
    val itemId: String?,
    val kcal: Double,
)

data class RatingPromptInput(
    val today: String,
    /** The day a question was last answered or put away on this device. */
    val answeredOn: String?,
    /** Items asked about before: each is asked about once. */
    val asked: Set<String>,
    /** Whether the user has rated anything yet; someone who never rates is not asked. */
    val hasRatings: Boolean,
    /** Foods and recipes without a rating; supplements are left out. */
    val unrated: Set<String>,
    val yesterday: List<RatingPromptEntry>,
)

/**
 * The entry Today asks "How was it?" about, or null: yesterday's biggest unrated food or recipe,
 * at most one a day (root CLAUDE.md, "Ratings"). Mirrors ratingPrompt in
 * src/lib/utils/rating-prompt.ts; pinned by tests/fixtures/shared/rating-prompt.json.
 */
fun ratingPrompt(input: RatingPromptInput): String? {
    if (!input.hasRatings || input.answeredOn == input.today) return null
    return input.yesterday
        .filter { it.itemId != null && it.kcal >= RATING_PROMPT_MIN_KCAL }
        .filter { it.itemId in input.unrated && it.itemId !in input.asked }
        .minWithOrNull(compareByDescending<RatingPromptEntry> { it.kcal }.thenBy { it.id })
        ?.id
}
