package com.bissbilanz.android.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.LocalMinimumInteractiveComponentSize
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger

/** Upper-case, tracked caption: section headers and the line above a screen title. */
@Composable
fun Eyebrow(
    text: String,
    modifier: Modifier = Modifier,
    color: Color = Ledger.colors.secondary,
    maxLines: Int = 1,
) {
    Text(
        text.uppercase(LocalConfiguration.current.locales[0]),
        modifier = modifier,
        style = Ledger.type.eyebrow,
        color = color,
        maxLines = maxLines,
        overflow = TextOverflow.Ellipsis,
    )
}

/**
 * The header of a sheet or a screen drawn without a top app bar: an [eyebrow] line (date,
 * range, "Log to") above a 22sp [title], with trailing [actions] ([HeaderIconAction],
 * [HeaderTextAction]). [titleContent] replaces the plain title, e.g. for a tappable one.
 * Screens with a top app bar get the same look from [AppTopBar].
 */
@Composable
fun ScreenHeader(
    title: String,
    modifier: Modifier = Modifier,
    eyebrow: String? = null,
    titleContent: (@Composable () -> Unit)? = null,
    leading: (@Composable RowScope.() -> Unit)? = null,
    actions: @Composable RowScope.() -> Unit = {},
) {
    Row(
        modifier = modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        leading?.invoke(this)
        Column(
            modifier = Modifier.weight(1f).semantics(mergeDescendants = true) { heading() },
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            eyebrow?.let { Eyebrow(it) }
            if (titleContent != null) {
                titleContent()
            } else {
                Text(
                    title,
                    style = Ledger.type.title,
                    color = Ledger.colors.ink,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically, content = actions)
    }
}

/**
 * A 44dp icon action for a header; header actions sit 4dp apart. Disabled actions draw in
 * the tertiary colour.
 */
@Composable
fun HeaderIconAction(
    icon: ImageVector,
    contentDescription: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    tint: Color = Ledger.colors.ink,
) {
    // Ledger's touch target is 44dp; Material would pad every icon button out to 48.
    CompositionLocalProvider(LocalMinimumInteractiveComponentSize provides Dimens.TouchTarget) {
        IconButton(
            onClick = onClick,
            enabled = enabled,
            modifier = modifier.size(Dimens.TouchTarget),
            colors =
                IconButtonDefaults.iconButtonColors(
                    contentColor = tint,
                    disabledContentColor = Ledger.colors.tertiary,
                ),
        ) {
            Icon(icon, contentDescription = contentDescription, modifier = Modifier.size(22.dp))
        }
    }
}

/**
 * A text action for a header ("Close", "Edit", "Save"). [dismiss] draws it in the secondary
 * colour, the way a sheet's Close reads in Ledger.
 */
@Composable
fun HeaderTextAction(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    dismiss: Boolean = false,
) {
    // At least 44dp both ways, but no wider than its text needs, so "Edit" ends 4dp inside
    // the screen padding line rather than centred in Material's 58dp minimum.
    TextButton(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.heightIn(min = Dimens.TouchTarget).widthIn(min = Dimens.TouchTarget),
        shape = RoundedCornerShape(Dimens.ControlRadius),
        contentPadding = PaddingValues(horizontal = 4.dp),
        colors =
            ButtonDefaults.textButtonColors(
                contentColor = if (dismiss) Ledger.colors.secondary else Ledger.colors.ink,
                disabledContentColor = Ledger.colors.tertiary,
            ),
    ) {
        Text(text, style = Ledger.type.headerAction, maxLines = 1)
    }
}

/** The 1.5dp ink rule under a section header. */
@Composable
fun StrongRule(modifier: Modifier = Modifier) {
    HorizontalDivider(modifier = modifier, thickness = Dimens.StrongRule, color = Ledger.colors.ink)
}

/** The 1dp hairline between rows. */
@Composable
fun HairlineRule(modifier: Modifier = Modifier) {
    HorizontalDivider(modifier = modifier, thickness = Dimens.Hairline, color = Ledger.colors.hairline)
}

/**
 * Eyebrow text left, an optional [trailing] (a mono total, a status, a text action) right,
 * 8dp below, then the 1.5dp ink rule. The way every group of rows starts.
 */
@Composable
fun SectionHeader(
    title: String,
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    trailing: (@Composable RowScope.() -> Unit)? = null,
) {
    Column(modifier = modifier.fillMaxWidth()) {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
                    .padding(bottom = Dimens.SectionRuleGap),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Eyebrow(
                title,
                color = Ledger.colors.ink,
                maxLines = 2,
                modifier = Modifier.weight(1f).semantics { heading() },
            )
            trailing?.invoke(this)
        }
        StrongRule()
    }
}

/** [SectionHeader] with a mono figure on the right (a meal's kcal total). */
@Composable
fun SectionHeader(
    title: String,
    value: String,
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    trailing: (@Composable RowScope.() -> Unit)? = null,
) {
    SectionHeader(title = title, modifier = modifier, onClick = onClick) {
        Text(value, style = Ledger.type.rowTotal, color = Ledger.colors.ink, maxLines = 1)
        trailing?.invoke(this)
    }
}

/**
 * A small icon action inside a [SectionHeader] (add to a meal, clear a value). Drawn at 20dp
 * in a 24dp box so the header keeps its height; the touch target around it is 44dp.
 */
@Composable
fun SectionIconAction(
    icon: ImageVector,
    contentDescription: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    tint: Color = Ledger.colors.secondary,
) {
    Box(
        modifier =
            modifier
                .compactTouchTarget()
                .clickable(enabled = enabled, role = Role.Button, onClickLabel = contentDescription, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            icon,
            contentDescription = contentDescription,
            tint = if (enabled) tint else Ledger.colors.tertiary,
            modifier = Modifier.padding(2.dp).size(20.dp),
        )
    }
}

/** A link inside a [SectionHeader] ("View all"): 13sp in the accent colour, with a 44dp touch target. */
@Composable
fun SectionTextAction(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    Box(
        modifier =
            modifier
                .compactTouchTarget()
                .clickable(enabled = enabled, role = Role.Button, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text,
            style = Ledger.type.labelMedium,
            color = if (enabled) Ledger.colors.accent else Ledger.colors.tertiary,
            maxLines = 1,
        )
    }
}

/**
 * Lays a small action out at the size of its content, so a header keeps its height, while the
 * element itself (and with it the touch target and what TalkBack outlines) is at least
 * [Dimens.TouchTarget] both ways, centred on the content and overhanging its neighbours.
 */
fun Modifier.compactTouchTarget(): Modifier =
    layout { measurable, constraints ->
        val target = Dimens.TouchTarget.roundToPx()
        val width = measurable.maxIntrinsicWidth(constraints.maxHeight).coerceAtMost(constraints.maxWidth)
        val height = measurable.maxIntrinsicHeight(width).coerceAtMost(constraints.maxHeight)
        val placeable =
            measurable.measure(
                Constraints(
                    minWidth = maxOf(width, target),
                    maxWidth = maxOf(width, target),
                    minHeight = maxOf(height, target),
                    maxHeight = maxOf(height, target),
                ),
            )
        layout(width, height) { placeable.place((width - placeable.width) / 2, (height - placeable.height) / 2) }
    }

/** A section header status ("Optimal", "94 entries"): 12sp, [color] for a verdict. */
@Composable
fun SectionStatus(
    text: String,
    modifier: Modifier = Modifier,
    color: Color = Ledger.colors.secondary,
    strong: Boolean = color != Ledger.colors.secondary,
) {
    Text(
        text,
        modifier = modifier,
        style = if (strong) Ledger.type.caption.copy(fontWeight = Ledger.type.eyebrow.fontWeight) else Ledger.type.caption,
        color = color,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
    )
}

/**
 * One line of a ledger: [label] left (with an optional 13sp secondary [suffix] such as
 * "1.2×"), a mono [value] right in the secondary colour, a hairline below. Tappable rows keep
 * this look; [trailing] adds a control after the value (an add button, a switch).
 */
@Composable
fun LedgerRow(
    label: String,
    modifier: Modifier = Modifier,
    value: String? = null,
    suffix: String? = null,
    onClick: (() -> Unit)? = null,
    minHeight: Dp = Dimens.RowHeight,
    labelStyle: TextStyle = Ledger.type.bodyDense,
    labelColor: Color = Ledger.colors.ink,
    valueStyle: TextStyle = Ledger.type.rowValue,
    valueColor: Color = Ledger.colors.secondary,
    divider: Boolean = true,
    leading: (@Composable RowScope.() -> Unit)? = null,
    trailing: (@Composable RowScope.() -> Unit)? = null,
) {
    val secondary = Ledger.colors.secondary
    val suffixStyle = Ledger.type.label
    Column(modifier = modifier.fillMaxWidth()) {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = minHeight)
                    .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
                    .padding(vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            leading?.invoke(this)
            Text(
                buildAnnotatedString {
                    append(label)
                    if (!suffix.isNullOrEmpty()) {
                        append(" ")
                        withStyle(SpanStyle(fontSize = suffixStyle.fontSize, color = secondary)) { append(suffix) }
                    }
                },
                style = labelStyle,
                color = labelColor,
                modifier = Modifier.weight(1f),
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            if (value != null) {
                Text(value, style = valueStyle, color = valueColor, maxLines = 1)
            }
            trailing?.invoke(this)
        }
        if (divider) HairlineRule()
    }
}

/**
 * In-screen section tabs: text tabs 22dp apart on a hairline baseline, the selected one in ink
 * at 600 with a 2dp ink underline. Scrolls sideways when the labels do not fit (German).
 */
@Composable
fun UnderlineTabs(
    tabs: List<String>,
    selectedIndex: Int,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    val hairline = Ledger.colors.hairline
    val ink = Ledger.colors.ink
    Box(
        modifier =
            modifier
                .fillMaxWidth()
                .drawBehind {
                    val y = size.height - 0.5.dp.toPx()
                    drawLine(hairline, Offset(0f, y), Offset(size.width, y), strokeWidth = 1.dp.toPx())
                },
    ) {
        Row(
            modifier = Modifier.horizontalScroll(rememberScrollState()).selectableGroup(),
            horizontalArrangement = Arrangement.spacedBy(Dimens.TabGap),
        ) {
            tabs.forEachIndexed { index, label ->
                val selected = index == selectedIndex
                Box(
                    modifier =
                        Modifier
                            .height(Dimens.TabHeight)
                            .selectable(selected = selected, role = Role.Tab, onClick = { onSelect(index) })
                            .drawBehind {
                                if (selected) {
                                    val stroke = 2.dp.toPx()
                                    val y = size.height - stroke / 2
                                    drawLine(ink, Offset(0f, y), Offset(size.width, y), strokeWidth = stroke)
                                }
                            },
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        label,
                        style = if (selected) Ledger.type.tabSelected else Ledger.type.tab,
                        color = if (selected) ink else Ledger.colors.secondary,
                        maxLines = 1,
                    )
                }
            }
        }
    }
}

/**
 * The bar at the bottom of a detail screen or sheet: ground colour, hairline top border,
 * 14/24 padding, typically a [Stepper] and a large [PrimaryButton].
 */
@Composable
fun BottomActionBar(
    modifier: Modifier = Modifier,
    content: @Composable RowScope.() -> Unit,
) {
    Column(modifier = modifier.fillMaxWidth().background(Ledger.colors.ground)) {
        HairlineRule()
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .windowInsetsPadding(WindowInsets.navigationBars)
                    .padding(horizontal = Dimens.ScreenPadding, vertical = 14.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.CenterVertically,
            content = content,
        )
    }
}

/**
 * The one raised surface: a block in the raised colour, radius 12, bleeding [bleed] past the
 * list edges so its content stays aligned with the rows around it (Log food's expanded row).
 */
@Composable
fun ExpandedBlock(
    modifier: Modifier = Modifier,
    bleed: Dp = Dimens.ExpandedRowBleed,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(
        modifier =
            modifier
                .horizontalBleed(bleed)
                .background(Ledger.colors.raised, RoundedCornerShape(Dimens.LargeRadius))
                .padding(start = bleed, end = bleed, top = 14.dp, bottom = 16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
        content = content,
    )
}

/** Widens the element by [bleed] on both sides without moving its neighbours. */
fun Modifier.horizontalBleed(bleed: Dp): Modifier =
    layout { measurable, constraints ->
        val extra = (bleed * 2).roundToPx()
        val maxWidth = if (constraints.hasBoundedWidth) constraints.maxWidth + extra else constraints.maxWidth
        val placeable =
            measurable.measure(
                constraints.copy(minWidth = (constraints.minWidth + extra).coerceAtMost(maxWidth), maxWidth = maxWidth),
            )
        val width = (placeable.width - extra).coerceAtLeast(0)
        layout(width, placeable.height) { placeable.place(-bleed.roundToPx(), 0) }
    }

/** A fixed vertical gap between blocks. */
@Composable
fun BlockGap(height: Dp = Dimens.CardGap) {
    Spacer(Modifier.height(height))
}
