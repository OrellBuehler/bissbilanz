package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.StarBorder
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.rememberHaptic
import com.bissbilanz.util.MAX_RATING
import com.bissbilanz.util.MAX_RATING_NOTE
import com.bissbilanz.util.RatingEdit
import com.bissbilanz.util.ratingNoteOrNull
import com.bissbilanz.util.ratingOrNull
import kotlinx.coroutines.delay

private const val NOTE_DEBOUNCE_MS = 1200L

/** Five stars to tap, 44dp each; tapping the set one again clears the rating ([onChange] gets null). */
@Composable
fun StarRating(
    value: Int?,
    onChange: (Int?) -> Unit,
    label: String,
    modifier: Modifier = Modifier,
) {
    val haptic = rememberHaptic()
    // The first star lines up with the text above it, not its touch target.
    Row(
        modifier = modifier.offset(x = (-8).dp).selectableGroup().semantics { contentDescription = label },
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        for (star in 1..MAX_RATING) {
            val name = pluralStringResource(R.plurals.rating_stars, star, star)
            Box(
                modifier =
                    Modifier
                        .size(Dimens.TouchTarget)
                        .clip(RoundedCornerShape(Dimens.ControlRadius))
                        .selectable(
                            selected = value == star,
                            role = Role.RadioButton,
                            onClick = {
                                haptic(HapticFeedbackType.LongPress)
                                onChange(if (value == star) null else star)
                            },
                        ).semantics { contentDescription = name },
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    if (star <= (value ?: 0)) Icons.Default.Star else Icons.Default.StarBorder,
                    contentDescription = null,
                    tint = Ledger.colors.ink,
                    modifier = Modifier.size(30.dp),
                )
            }
        }
    }
}

/** The user's stars in a list row: one star and the number. */
@Composable
fun RatingMark(
    rating: Int,
    modifier: Modifier = Modifier,
) {
    val spoken = stringResource(R.string.rating_spoken, rating)
    Row(
        modifier = modifier.clearAndSetSemantics { contentDescription = spoken },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Icon(Icons.Default.Star, contentDescription = null, tint = Ledger.colors.ink, modifier = Modifier.size(14.dp))
        Text(rating.toString(), style = Ledger.type.meta, color = Ledger.colors.ink, maxLines = 1)
    }
}

/** The five stars of a group in the Rated list, for the eye only: its title names them. */
@Composable
fun RatingStars(
    rating: Int,
    modifier: Modifier = Modifier,
) {
    Row(modifier = modifier.clearAndSetSemantics { }, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
        for (star in 1..MAX_RATING) {
            Icon(
                if (star <= rating) Icons.Default.Star else Icons.Default.StarBorder,
                contentDescription = null,
                tint = if (star <= rating) Ledger.colors.ink else Ledger.colors.tertiary,
                modifier = Modifier.size(16.dp),
            )
        }
    }
}

/**
 * The user's own verdict on a food or recipe: stars, then a note once there is something to note.
 * The note is saved 1.2 s after the last key, on blur and when the screen is left, so [onEdit] has
 * to outlive the screen. "Remove" clears both and turns into "Undo" until the next star.
 */
@Composable
fun RatingSection(
    rating: Int?,
    note: String?,
    onEdit: (RatingEdit) -> Unit,
    modifier: Modifier = Modifier,
) {
    val stars = ratingOrNull(rating)
    val stored = note.orEmpty()
    val rated = stars != null || stored.isNotBlank()
    var draft by remember { mutableStateOf(stored) }
    var focused by remember { mutableStateOf(false) }
    var removed by remember { mutableStateOf<RatingEdit.Verdict?>(null) }
    val focusManager = LocalFocusManager.current
    val currentDraft by rememberUpdatedState(draft)
    val currentStored by rememberUpdatedState(stored)
    val currentOnEdit by rememberUpdatedState(onEdit)

    fun commit() {
        if (removed != null) return
        if (ratingNoteOrNull(currentDraft) != ratingNoteOrNull(currentStored)) currentOnEdit(RatingEdit.Note(currentDraft))
    }

    // Replacing the draft while it is typed would eat a trailing space the stored note has not.
    LaunchedEffect(stored) {
        if (!focused && ratingNoteOrNull(stored) != ratingNoteOrNull(draft)) draft = stored
    }
    LaunchedEffect(draft) {
        if (ratingNoteOrNull(draft) == ratingNoteOrNull(stored)) return@LaunchedEffect
        delay(NOTE_DEBOUNCE_MS)
        commit()
    }
    // Not on the tap: the action would be gone, and TalkBack's focus with it, until the stars are back.
    LaunchedEffect(rated) {
        if (rated) removed = null
    }
    DisposableEffect(Unit) {
        onDispose { commit() }
    }

    Column(modifier = modifier) {
        SectionHeader(stringResource(R.string.rating_title)) {
            if (stars != null) {
                Text(
                    stringResource(R.string.rating_of_five, stars),
                    style = Ledger.type.meta,
                    color = Ledger.colors.secondary,
                    maxLines = 1,
                )
            }
            val taken = removed
            if (rated) {
                val spoken = stringResource(R.string.rating_remove_spoken)
                SectionTextAction(
                    stringResource(R.string.rating_remove),
                    onClick = {
                        if (removed == null) {
                            removed = RatingEdit.Verdict(stars, draft)
                            draft = ""
                            focusManager.clearFocus()
                            onEdit(RatingEdit.Removed)
                        }
                    },
                    modifier = Modifier.semantics { contentDescription = spoken },
                )
            } else if (taken != null) {
                SectionTextAction(
                    stringResource(R.string.undo),
                    onClick = {
                        draft = taken.note.orEmpty()
                        onEdit(taken)
                    },
                )
            }
        }
        Spacer(modifier = Modifier.height(4.dp))
        StarRating(
            value = stars,
            onChange = {
                removed = null
                onEdit(RatingEdit.Stars(it))
            },
            label = stringResource(R.string.rating_title),
        )
        if (rated || draft.isNotBlank() || focused) {
            Spacer(modifier = Modifier.height(8.dp))
            LedgerTextArea(
                value = draft,
                onValueChange = {
                    removed = null
                    draft = it.take(MAX_RATING_NOTE)
                },
                label = stringResource(R.string.rating_note),
                placeholder = stringResource(R.string.rating_note_placeholder),
                modifier =
                    Modifier.fillMaxWidth().onFocusChanged { focus ->
                        val left = focused && !focus.isFocused
                        focused = focus.isFocused
                        if (left) commit()
                    },
                minLines = 2,
            )
        }
    }
}
