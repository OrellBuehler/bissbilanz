package com.bissbilanz.android.navigation

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger

/** One entry of the [LedgerTabBar]. [decorate] wraps the label, e.g. in a badge or a tip. */
class LedgerTab(
    val key: String,
    val label: String,
    val selected: Boolean,
    val onClick: () -> Unit,
    val decorate: (@Composable (label: @Composable () -> Unit) -> Unit)? = null,
)

fun ledgerTabTestTag(key: String) = "ledgerTab-$key"

private val BarPadding = 12.dp
private val MinBarPadding = 4.dp
private val ContentHeight = 66.dp
private val PlusSlot = 64.dp
private val MinPlusSlot = 56.dp

/** The least space between two neighbouring labels; half of it sits inside each item. */
private val LabelGap = 12.dp

/**
 * The app's bottom bar in the Ledger look: ground colour, hairline top border, text-only
 * items (13/500 secondary; the selected one 13/600 ink with a 2dp ink bar at the top edge of
 * the item) and a 52dp round ink "+" in the middle that opens Log food.
 *
 * Items get the width their label needs plus [LabelGap] and an equal share of what is left, so
 * long German labels fit at full size. When space runs short the room around the "+" and the
 * side padding give way first; only then do the labels shrink, together, never closer than
 * [LabelGap] to each other.
 */
@Composable
fun LedgerTabBar(
    tabs: List<LedgerTab>,
    onPlus: () -> Unit,
    plusDescription: String,
    modifier: Modifier = Modifier,
) {
    val ink = Ledger.colors.ink
    val measurer = rememberTextMeasurer()
    val selectedStyle = Ledger.type.labelStrong
    val naturalWidths =
        remember(tabs.map { it.label }, selectedStyle) {
            tabs.map { measurer.measure(it.label, selectedStyle).size.width }
        }
    // The "+" sits between the two halves; an odd count puts the extra item on the right.
    val leftCount = tabs.size / 2

    Column(modifier = modifier.fillMaxWidth().background(Ledger.colors.ground)) {
        HairlineRule()
        BoxWithConstraints(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .windowInsetsPadding(WindowInsets.navigationBars)
                    .height(ContentHeight),
        ) {
            val density = LocalDensity.current
            val layout =
                with(density) {
                    val needed = naturalWidths.sum().toDp() + LabelGap * tabs.size
                    var spare = maxWidth - BarPadding * 2 - PlusSlot - needed
                    val plusSlot = if (spare < 0.dp) maxOf(MinPlusSlot, PlusSlot + spare) else PlusSlot
                    spare = maxWidth - BarPadding * 2 - plusSlot - needed
                    val side = if (spare < 0.dp) maxOf(MinBarPadding, BarPadding + spare / 2) else BarPadding
                    val available = maxWidth - side * 2 - plusSlot
                    val widths =
                        if (needed <= available) {
                            val extra = (available - needed) / tabs.size.coerceAtLeast(1)
                            naturalWidths.map { it.toDp() + LabelGap + extra }
                        } else {
                            val labels = (available - LabelGap * tabs.size).coerceAtLeast(0.dp)
                            val scale = labels / naturalWidths.sum().toDp()
                            naturalWidths.map { it.toDp() * scale + LabelGap }
                        }
                    TabBarLayout(side, plusSlot, widths)
                }
            Row(
                modifier = Modifier.fillMaxSize().padding(horizontal = layout.side).selectableGroup(),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                tabs.forEachIndexed { index, tab ->
                    if (index == leftCount) {
                        PlusButton(onPlus, plusDescription, Modifier.width(layout.plusSlot))
                    }
                    TabItem(tab, Modifier.width(layout.widths[index]), ink)
                }
            }
        }
    }
}

private class TabBarLayout(
    val side: Dp,
    val plusSlot: Dp,
    val widths: List<Dp>,
)

@Composable
private fun TabItem(
    tab: LedgerTab,
    modifier: Modifier,
    ink: Color,
) {
    Box(
        modifier =
            modifier
                .height(Dimens.TabBarItemHeight)
                .testTag(ledgerTabTestTag(tab.key))
                .selectable(selected = tab.selected, role = Role.Tab, onClick = tab.onClick)
                .drawBehind {
                    if (tab.selected) {
                        val stroke = 2.dp.toPx()
                        drawLine(ink, Offset(0f, stroke / 2), Offset(size.width, stroke / 2), strokeWidth = stroke)
                    }
                },
        contentAlignment = Alignment.Center,
    ) {
        val label: @Composable () -> Unit = {
            Text(
                tab.label,
                style = if (tab.selected) Ledger.type.labelStrong else Ledger.type.labelMedium,
                color = if (tab.selected) ink else Ledger.colors.secondary,
                maxLines = 1,
                autoSize = TextAutoSize.StepBased(minFontSize = 9.sp, maxFontSize = Ledger.type.labelStrong.fontSize),
                modifier = Modifier.padding(horizontal = LabelGap / 2),
            )
        }
        val decorate = tab.decorate
        if (decorate != null) decorate(label) else label()
    }
}

@Composable
private fun PlusButton(
    onClick: () -> Unit,
    description: String,
    modifier: Modifier,
) {
    Box(modifier = modifier, contentAlignment = Alignment.Center) {
        Box(
            modifier =
                Modifier
                    .size(Dimens.TabBarPlusSize)
                    .clip(CircleShape)
                    .background(Ledger.colors.ink)
                    .clickable(role = Role.Button, onClickLabel = description, onClick = onClick)
                    .semantics { contentDescription = description },
            contentAlignment = Alignment.Center,
        ) {
            Icon(Icons.Default.Add, contentDescription = null, tint = Ledger.colors.onInk, modifier = Modifier.size(24.dp))
        }
    }
}
