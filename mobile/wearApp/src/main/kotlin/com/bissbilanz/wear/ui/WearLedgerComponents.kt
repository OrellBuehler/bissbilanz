package com.bissbilanz.wear.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.wear.compose.material.ButtonDefaults
import androidx.wear.compose.material.Chip
import androidx.wear.compose.material.ChipDefaults
import androidx.wear.compose.material.CompactButton
import androidx.wear.compose.material.Icon
import androidx.wear.compose.material.OutlinedChip
import androidx.wear.compose.material.OutlinedCompactButton
import androidx.wear.compose.material.Text
import com.bissbilanz.wear.R

private val ChipShape = RoundedCornerShape(12.dp)

/** Upper-case, tracked caption: a page's section header or the line above its figure. */
@Composable
fun WearEyebrow(
    text: String,
    modifier: Modifier = Modifier,
    color: Color = WearLedger.secondary,
) {
    Text(
        text.uppercase(LocalConfiguration.current.locales[0]),
        modifier = modifier.fillMaxWidth(),
        style = WearType.eyebrow,
        color = color,
        textAlign = TextAlign.Center,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
    )
}

/** The 1dp hairline between rows. */
@Composable
fun WearHairline(modifier: Modifier = Modifier) {
    Spacer(modifier = modifier.fillMaxWidth().height(1.dp).background(WearLedger.hairline))
}

/** A thin progress bar: hairline track, [color] fill, rounded ends. */
@Composable
fun WearBar(
    progress: Float,
    color: Color,
    modifier: Modifier = Modifier,
    height: Dp = 4.dp,
) {
    val shape = RoundedCornerShape(height / 2)
    Box(modifier = modifier.height(height).clip(shape).background(WearLedger.hairline)) {
        Box(
            Modifier
                .fillMaxWidth(progress.coerceIn(0f, 1f))
                .fillMaxHeight()
                .clip(shape)
                .background(color),
        )
    }
}

/** The primary action: a solid ink chip with on-ink text, radius 12. */
@Composable
fun WearPrimaryChip(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    Chip(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.fillMaxWidth(),
        shape = ChipShape,
        colors =
            ChipDefaults.chipColors(
                backgroundColor = WearLedger.ink,
                contentColor = WearLedger.onInk,
                disabledBackgroundColor = WearLedger.hairline,
                disabledContentColor = WearLedger.secondary,
            ),
        label = {
            Text(
                label,
                style = WearType.button,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.fillMaxWidth(),
                textAlign = TextAlign.Center,
            )
        },
    )
}

/** The secondary look: a 1.5dp ink outline with ink text, radius 12, and an optional value line. */
@Composable
fun WearSecondaryChip(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    secondaryLabel: String? = null,
) {
    OutlinedChip(
        onClick = onClick,
        modifier = modifier.fillMaxWidth(),
        shape = ChipShape,
        colors = ChipDefaults.outlinedChipColors(contentColor = WearLedger.ink, secondaryContentColor = WearLedger.secondary),
        border = ChipDefaults.outlinedChipBorder(borderColor = WearLedger.ink, borderWidth = 1.5.dp),
        label = { Text(label, style = WearType.button, maxLines = 1, overflow = TextOverflow.Ellipsis) },
        secondaryLabel = secondaryLabel?.let { { Text(it, style = WearType.label, maxLines = 1, overflow = TextOverflow.Ellipsis) } },
    )
}

/**
 * A ledger row as a native chip: no fill, the label in ink with an optional mono line under it,
 * an optional [trailing] mark, and the hairline below.
 */
@Composable
fun WearLedgerRow(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    secondaryLabel: String? = null,
    trailing: (@Composable RowScope.() -> Unit)? = null,
) {
    Column(modifier = modifier.fillMaxWidth()) {
        Chip(
            onClick = onClick,
            modifier = Modifier.fillMaxWidth(),
            shape = RectangleShape,
            contentPadding = PaddingValues(horizontal = 6.dp, vertical = 4.dp),
            colors =
                ChipDefaults.chipColors(
                    backgroundColor = Color.Transparent,
                    contentColor = WearLedger.ink,
                    secondaryContentColor = WearLedger.secondary,
                ),
            label = {
                Text(label, style = WearType.body, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                trailing?.invoke(this)
            },
            secondaryLabel = secondaryLabel?.let { { Text(it, style = WearType.rowValue, maxLines = 1) } },
        )
        WearHairline()
    }
}

/** A read-only ledger row: label left, mono value right in the secondary colour, hairline below. */
@Composable
fun WearValueRow(
    label: String,
    value: String,
    labelColor: Color = WearLedger.ink,
) {
    Column(modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 9.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                label,
                style = WearType.body,
                color = labelColor,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Spacer(Modifier.width(8.dp))
            Text(value, style = WearType.rowValue, color = WearLedger.secondary, maxLines = 1)
        }
        WearHairline()
    }
}

/**
 * The Ledger stepper: an outlined box with minus and plus either side of a mono value. The
 * outline is ink while the crown steps this value ([active]) and a hairline otherwise.
 * [onValueClick] lets a tap on the value hand it the crown.
 */
@Composable
fun WearStepper(
    value: String,
    onDecrement: () -> Unit,
    onIncrement: () -> Unit,
    decrementDescription: String,
    incrementDescription: String,
    modifier: Modifier = Modifier,
    active: Boolean = true,
    onValueClick: (() -> Unit)? = null,
) {
    val shape = RoundedCornerShape(12.dp)
    Row(
        modifier =
            modifier
                .fillMaxWidth()
                .height(48.dp)
                .clip(shape)
                .border(if (active) 1.5.dp else 1.dp, if (active) WearLedger.ink else WearLedger.hairline, shape),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        StepButton(R.drawable.ic_wear_remove, decrementDescription, onDecrement)
        Text(
            value,
            style = WearType.stepper,
            color = WearLedger.ink,
            textAlign = TextAlign.Center,
            maxLines = 1,
            modifier =
                Modifier
                    .weight(1f)
                    .then(if (onValueClick != null) Modifier.clickable(role = Role.Button, onClick = onValueClick) else Modifier),
        )
        StepButton(R.drawable.ic_wear_add, incrementDescription, onIncrement)
    }
}

@Composable
private fun StepButton(
    icon: Int,
    description: String,
    onClick: () -> Unit,
) {
    CompactButton(
        onClick = onClick,
        colors = ButtonDefaults.buttonColors(backgroundColor = Color.Transparent, contentColor = WearLedger.ink),
        backgroundPadding = 0.dp,
        modifier = Modifier.size(48.dp),
    ) {
        Icon(painterResource(icon), contentDescription = description, modifier = Modifier.size(20.dp))
    }
}

/** A small outlined icon button, the secondary look (cancel). */
@Composable
fun WearOutlinedIconButton(
    icon: Int,
    description: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    OutlinedCompactButton(
        onClick = onClick,
        modifier = modifier,
        colors = ButtonDefaults.outlinedButtonColors(contentColor = WearLedger.ink),
        border = ButtonDefaults.outlinedButtonBorder(borderColor = WearLedger.ink, borderWidth = 1.5.dp),
    ) {
        Icon(painterResource(icon), contentDescription = description, modifier = Modifier.size(18.dp))
    }
}

/** A one-line status under an action, in the colour of what it says. */
@Composable
fun WearStatusLine(
    message: String,
    color: Color = WearLedger.secondary,
) {
    Text(
        message,
        style = WearType.label,
        color = color,
        textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
    )
}
