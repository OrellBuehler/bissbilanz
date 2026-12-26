package com.bissbilanz.android.ui.components

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.RatingQuestion

/** Today's question about yesterday's biggest unrated meal; a star or the x ends the questions for the day. */
@Composable
fun RatingPromptCard(
    question: RatingQuestion,
    onRate: (Int) -> Unit,
    onDismiss: () -> Unit,
    onOpen: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val title = stringResource(R.string.rating_prompt_title)
    Column(modifier = modifier.fillMaxWidth()) {
        SectionHeader(title) {
            SectionIconAction(Icons.Default.Close, stringResource(R.string.rating_prompt_dismiss, question.name), onDismiss)
        }
        Column(
            modifier = Modifier.fillMaxWidth().clickable(onClick = onOpen).padding(top = 12.dp, bottom = 4.dp),
            verticalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            Text(question.name, style = Ledger.type.body, color = Ledger.colors.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(
                listOfNotNull(
                    question.brand?.takeIf { it.isNotBlank() },
                    stringResource(R.string.dashboard_yesterday),
                    mealTypeDisplayName(question.mealType),
                ).joinToString(" · "),
                style = Ledger.type.label,
                color = Ledger.colors.secondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        StarRating(value = null, onChange = { stars -> if (stars != null) onRate(stars) }, label = title)
    }
}
