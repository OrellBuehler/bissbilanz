package com.bissbilanz.android.tips

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Lightbulb
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.LedgerNotice
import com.bissbilanz.android.ui.components.LinkAction

/**
 * A dismissible, inline nudge toward a feature that has no single persistent control to
 * anchor an [AnchoredTip] on — a home-screen widget, say. Sits wherever the caller
 * places it (typically as one more item in a list), so eligibility and dismissal both
 * work exactly like [AnchoredTip]: the caller owns [TipStore], this just renders it.
 */
@Composable
fun HintCard(
    title: String,
    text: String,
    onLearnMore: () -> Unit,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
    action: (@Composable () -> Unit)? = null,
) {
    LedgerNotice(
        text = text,
        title = title,
        icon = Icons.Default.Lightbulb,
        onDismiss = onDismiss,
        dismissDescription = stringResource(R.string.tip_dismiss),
        modifier = modifier,
    ) {
        action?.invoke()
        LinkAction(stringResource(R.string.tip_learn_more), onLearnMore)
    }
}
