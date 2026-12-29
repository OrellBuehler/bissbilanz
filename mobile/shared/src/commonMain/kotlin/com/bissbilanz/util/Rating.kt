package com.bissbilanz.util

import com.bissbilanz.api.generated.model.FoodUpdate
import com.bissbilanz.api.generated.model.RecipeUpdate

const val MAX_RATING = 5
const val MAX_RATING_NOTE = 500

/**
 * A change of the user's own verdict on a food or recipe (root CLAUDE.md, "Ratings"). Stars and
 * note are saved on their own, so clearing the stars keeps the note; [Verdict] sets both at once.
 */
sealed interface RatingEdit {
    /** One to five stars; null clears the rating. */
    data class Stars(
        val stars: Int?,
    ) : RatingEdit

    /** The note; blank or null clears it. */
    data class Note(
        val text: String?,
    ) : RatingEdit

    /** Stars and note together; a null clears its field. */
    data class Verdict(
        val stars: Int?,
        val note: String?,
    ) : RatingEdit

    companion object {
        /** Takes the whole verdict away. */
        val Removed = Verdict(stars = null, note = null)
    }
}

/** The note as it is stored: trimmed, cut to [MAX_RATING_NOTE], null when nothing is left. */
fun ratingNoteOrNull(text: String?): String? =
    text
        ?.trim()
        ?.take(MAX_RATING_NOTE)
        ?.trim()
        ?.ifEmpty { null }

internal fun RatingEdit.toFoodUpdate(): FoodUpdate =
    when (this) {
        is RatingEdit.Stars -> FoodUpdate(rating = stars)
        is RatingEdit.Note -> FoodUpdate(ratingNote = ratingNoteOrNull(text))
        is RatingEdit.Verdict -> FoodUpdate(rating = stars, ratingNote = ratingNoteOrNull(note))
    }

internal fun RatingEdit.toRecipeUpdate(): RecipeUpdate =
    when (this) {
        is RatingEdit.Stars -> RecipeUpdate(rating = stars)
        is RatingEdit.Note -> RecipeUpdate(ratingNote = ratingNoteOrNull(text))
        is RatingEdit.Verdict -> RecipeUpdate(rating = stars, ratingNote = ratingNoteOrNull(note))
    }

/** The fields an edit empties, see [ClearableField]; foods and recipes name them the same. */
internal fun RatingEdit.cleared(): Set<RecipeField> =
    when (this) {
        is RatingEdit.Stars -> if (stars == null) setOf(RecipeField.RATING) else emptySet()
        is RatingEdit.Note -> if (ratingNoteOrNull(text) == null) setOf(RecipeField.RATING_NOTE) else emptySet()
        is RatingEdit.Verdict -> RatingEdit.Stars(stars).cleared() + RatingEdit.Note(note).cleared()
    }

/** The user's stars when they are ones this build can draw; anything else reads as unrated. */
fun ratingOrNull(rating: Int?): Int? = rating?.takeIf { it in 1..MAX_RATING }

/** Rated items by stars, best first, each group in the order given. */
fun <T> groupByRating(
    items: List<T>,
    rating: (T) -> Int?,
): List<Pair<Int, List<T>>> =
    (MAX_RATING downTo 1).mapNotNull { stars ->
        items.filter { rating(it) == stars }.takeIf { it.isNotEmpty() }?.let { stars to it }
    }
