package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.ui.theme.Ledger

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
