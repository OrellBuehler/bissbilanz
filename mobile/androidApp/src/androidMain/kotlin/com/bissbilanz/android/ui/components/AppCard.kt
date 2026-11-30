package com.bissbilanz.android.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Card
import androidx.compose.material3.CardColors
import androidx.compose.material3.CardDefaults
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger

object AppCardDefaults {
    /**
     * Ledger has no cards: a group is flat on the ground. A caller passing a container
     * colour (a highlighted row, a hint) still gets it.
     */
    @Composable
    fun colors(containerColor: Color = Color.Transparent): CardColors =
        CardDefaults.cardColors(
            containerColor = containerColor,
            contentColor = Ledger.colors.ink,
            disabledContainerColor = containerColor,
        )

    @Composable
    fun border(): BorderStroke? = null
}

/**
 * What used to be a card is a flat group in Ledger: no fill, no border, no shadow, a hairline
 * rule under it. Content keeps the call site's own padding; a full-width group is widened so
 * that padding lands its content on the screen padding line, aligned with section headers.
 * New code builds groups from [SectionHeader] and [LedgerRow] instead.
 */
@Composable
fun AppCard(
    modifier: Modifier = Modifier,
    shape: Shape = RectangleShape,
    colors: CardColors = AppCardDefaults.colors(),
    border: BorderStroke? = AppCardDefaults.border(),
    content: @Composable ColumnScope.() -> Unit,
) {
    val flat = colors.containerColor == Color.Transparent
    Card(
        modifier = modifier.ledgerGroup(flat),
        shape = if (!flat && shape == RectangleShape) RoundedCornerShape(Dimens.LargeRadius) else shape,
        colors = colors,
        border = border,
        elevation = CardDefaults.cardElevation(0.dp, 0.dp, 0.dp, 0.dp, 0.dp, 0.dp),
        content = content,
    )
}

@Composable
fun AppCard(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    shape: Shape = RectangleShape,
    colors: CardColors = AppCardDefaults.colors(),
    border: BorderStroke? = AppCardDefaults.border(),
    content: @Composable ColumnScope.() -> Unit,
) {
    val flat = colors.containerColor == Color.Transparent
    Card(
        onClick = onClick,
        modifier = modifier.ledgerGroup(flat),
        enabled = enabled,
        shape = if (!flat && shape == RectangleShape) RoundedCornerShape(Dimens.LargeRadius) else shape,
        colors = colors,
        border = border,
        elevation = CardDefaults.cardElevation(0.dp, 0.dp, 0.dp, 0.dp, 0.dp, 0.dp),
        content = content,
    )
}

/**
 * Bleeds a full-width group so its inner [Dimens.CardPadding] puts the content on the screen
 * padding line, and draws the hairline rule under the content. Groups narrower than the
 * content width (side by side in a row, nested) are left in place.
 */
@Composable
private fun Modifier.ledgerGroup(flat: Boolean): Modifier {
    val screenWidth = LocalConfiguration.current.screenWidthDp.dp
    val hairline = Ledger.colors.hairline
    val inset = Dimens.CardPadding
    return this
        .layout { measurable, constraints ->
            val bleed =
                if (constraints.hasBoundedWidth) {
                    val margin = (screenWidth.roundToPx() - constraints.maxWidth) / 2
                    val wanted = margin + inset.roundToPx() - Dimens.ScreenPadding.roundToPx()
                    val fullWidth = margin in inset.roundToPx()..Dimens.ScreenPadding.roundToPx()
                    if (fullWidth) wanted.coerceIn(0, inset.roundToPx()) else 0
                } else {
                    0
                }
            val placeable =
                measurable.measure(
                    constraints.copy(
                        minWidth = (constraints.minWidth + bleed * 2).coerceAtMost(constraints.maxWidth + bleed * 2),
                        maxWidth = constraints.maxWidth + bleed * 2,
                    ),
                )
            layout((placeable.width - bleed * 2).coerceAtLeast(0), placeable.height) { placeable.place(-bleed, 0) }
        }.then(
            if (flat) {
                Modifier.drawBehind {
                    val stroke = Dimens.Hairline.toPx()
                    val start = inset.toPx()
                    val y = size.height - stroke / 2
                    drawLine(hairline, Offset(start, y), Offset(size.width - start, y), strokeWidth = stroke)
                }
            } else {
                Modifier
            },
        )
}
