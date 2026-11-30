package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.ledgerTone
import com.bissbilanz.android.ui.theme.macroTextTone

/** A titled group: the Ledger [SectionHeader] (eyebrow, optional [action], ink rule). */
@Composable
fun SectionTitle(
    text: String,
    modifier: Modifier = Modifier,
    action: (@Composable () -> Unit)? = null,
) {
    SectionHeader(
        title = text,
        modifier = modifier,
        trailing = action?.let { { it() } },
    )
}

/**
 * An icon in its slot. Ledger has no tinted tiles, so this is just the icon, in the secondary
 * colour; [tint] is kept for call sites and ignored unless it is not a theme default.
 */
@Composable
fun IconTile(
    icon: ImageVector,
    tint: Color,
    modifier: Modifier = Modifier,
    size: Dp = 36.dp,
) {
    Box(modifier = modifier.size(size), contentAlignment = Alignment.Center) {
        Icon(
            icon,
            contentDescription = null,
            tint = Ledger.colors.secondary,
            modifier = Modifier.size(size * 0.6f),
        )
    }
}

/** A short status: 12sp semibold text in the readable tone of [tint], no capsule. */
@Composable
fun Pill(
    text: String,
    tint: Color,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
) {
    Row(
        modifier = modifier,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) {
            Icon(icon, contentDescription = null, tint = tint.macroTextTone(), modifier = Modifier.size(14.dp))
        }
        Text(
            text,
            style = Ledger.type.caption,
            fontWeight = FontWeight.SemiBold,
            color = tint.macroTextTone(),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/** A thin bar on a hairline track, in the Ledger tone of [color]. */
@Composable
fun AppProgressBar(
    progress: Float,
    color: Color,
    modifier: Modifier = Modifier,
    height: Dp = Dimens.MacroBarHeight,
) {
    LedgerBar(progress = progress, color = color.ledgerTone(), modifier = modifier, height = height)
}
