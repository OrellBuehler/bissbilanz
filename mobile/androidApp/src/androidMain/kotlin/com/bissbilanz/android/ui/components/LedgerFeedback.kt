package com.bissbilanz.android.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger

// How the app says "working on it" and "note this": the progress bar, the spinner and the
// notice block.

/**
 * The one progress bar: a 4dp bar on a hairline track, filled to [progress] in [color] (ink
 * by default), or the same bar moving when the progress is unknown (null).
 */
@Composable
fun LedgerProgressBar(
    progress: Float?,
    modifier: Modifier = Modifier,
    color: Color = Ledger.colors.ink,
) {
    if (progress != null) {
        LedgerBar(progress = progress, color = color, modifier = modifier, height = Dimens.MacroBarHeight)
    } else {
        LinearProgressIndicator(
            modifier =
                modifier
                    .fillMaxWidth()
                    .height(Dimens.MacroBarHeight)
                    .clip(RoundedCornerShape(Dimens.BarRadius)),
            color = color,
            trackColor = Ledger.colors.hairline,
            strokeCap = StrokeCap.Round,
            gapSize = 0.dp,
        )
    }
}

/** A small spinner for a button, a row or a list that is loading: a 2dp arc in [color], no track. */
@Composable
fun InlineSpinner(
    modifier: Modifier = Modifier,
    color: Color = LocalContentColor.current,
    size: Dp = 16.dp,
) {
    CircularProgressIndicator(
        modifier = modifier.size(size),
        color = color,
        strokeWidth = 2.dp,
        trackColor = Color.Transparent,
        strokeCap = StrokeCap.Round,
    )
}

/** A quiet ink spinner centred in a list that is still loading. */
@Composable
fun LedgerLoadingRow(modifier: Modifier = Modifier) {
    Box(modifier = modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
        InlineSpinner(color = Ledger.colors.ink, size = 22.dp)
    }
}

/**
 * How a [LedgerNotice] reads: plain, a warning (amber mark, ink text) or a problem (text and
 * mark in the destructive colour).
 */
enum class NoticeTone { Neutral, Warning, Problem }

/**
 * The one notice block (a banner, a tip, a warning): the raised block (radius 12, bleeding
 * 16dp so its text stays on the row line) with an optional [icon], an optional bold [title],
 * the [text], an [action] line under it (usually [LinkAction]s) and, with [onDismiss], a close
 * mark in its corner. Not a tinted card.
 */
@Composable
fun LedgerNotice(
    text: String,
    modifier: Modifier = Modifier,
    title: String? = null,
    icon: ImageVector? = null,
    tone: NoticeTone = NoticeTone.Neutral,
    onDismiss: (() -> Unit)? = null,
    dismissDescription: String? = null,
    action: (@Composable RowScope.() -> Unit)? = null,
) {
    val textColor = if (tone == NoticeTone.Problem) Ledger.colors.destructiveOnRaised else Ledger.colors.ink
    val markColor =
        when (tone) {
            NoticeTone.Neutral -> Ledger.colors.secondary
            NoticeTone.Warning -> Ledger.colors.warning
            NoticeTone.Problem -> Ledger.colors.destructiveOnRaised
        }
    Column(
        modifier =
            modifier
                .fillMaxWidth()
                .horizontalBleed(Dimens.ExpandedRowBleed)
                .background(Ledger.colors.raised, RoundedCornerShape(Dimens.LargeRadius))
                .padding(
                    start = Dimens.ExpandedRowBleed,
                    end = Dimens.ExpandedRowBleed,
                    top = 14.dp,
                    bottom = if (action != null) 4.dp else 14.dp,
                ),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.Top) {
            if (icon != null) {
                Icon(icon, contentDescription = null, tint = markColor, modifier = Modifier.padding(top = 1.dp).size(18.dp))
            }
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                title?.let { Text(it, style = Ledger.type.labelStrong, color = textColor) }
                Text(text, style = Ledger.type.label, color = if (title != null) Ledger.colors.secondary else textColor)
            }
            if (onDismiss != null) {
                SectionIconAction(Icons.Default.Close, dismissDescription.orEmpty(), onDismiss)
            }
        }
        if (action != null) {
            Row(
                modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(20.dp, Alignment.Start),
                verticalAlignment = Alignment.CenterVertically,
                content = action,
            )
        }
    }
}
