package com.bissbilanz.android.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonColors
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ButtonElevation
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.FloatingActionButtonDefaults
import androidx.compose.material3.FloatingActionButtonElevation
import androidx.compose.material3.Icon
import androidx.compose.material3.MenuDefaults
import androidx.compose.material3.MultiChoiceSegmentedButtonRow
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.ProvideTextStyle
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.SingleChoiceSegmentedButtonRowScope
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.SliderState
import androidx.compose.material3.SnackbarData
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.OffsetMapping
import androidx.compose.ui.text.input.TransformedText
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.PopupProperties
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger

private val ControlShape = RoundedCornerShape(Dimens.ControlRadius)
private val LargeShape = RoundedCornerShape(Dimens.LargeRadius)

object LedgerButtonDefaults {
    val ContentPadding = PaddingValues(horizontal = 18.dp, vertical = 10.dp)

    @Composable
    fun primaryColors(): ButtonColors =
        ButtonDefaults.buttonColors(
            containerColor = Ledger.colors.ink,
            contentColor = Ledger.colors.onInk,
            disabledContainerColor = Ledger.colors.hairline,
            disabledContentColor = Ledger.colors.tertiary,
        )

    @Composable
    fun secondaryColors(): ButtonColors =
        ButtonDefaults.outlinedButtonColors(
            containerColor = Color.Transparent,
            contentColor = Ledger.colors.ink,
            disabledContentColor = Ledger.colors.tertiary,
        )

    /** Destructive actions are destructive-coloured text or outline, never a filled red slab. */
    @Composable
    fun destructiveColors(): ButtonColors =
        ButtonDefaults.outlinedButtonColors(
            containerColor = Color.Transparent,
            contentColor = Ledger.colors.destructive,
            disabledContentColor = Ledger.colors.tertiary,
        )

    @Composable
    fun border(
        enabled: Boolean = true,
        color: Color = Ledger.colors.ink,
    ): BorderStroke = BorderStroke(Dimens.StrongRule, if (enabled) color else Ledger.colors.hairline)

    @Composable
    fun noElevation(): ButtonElevation = ButtonDefaults.buttonElevation(0.dp, 0.dp, 0.dp, 0.dp, 0.dp)
}

/**
 * Solid ink button with on-ink text: the primary action. 44dp inline, 52dp with [large] (the
 * bottom action bar). Parameters mirror Material's Button, so a call site switches by name.
 */
@Composable
fun PrimaryButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    large: Boolean = false,
    shape: Shape = if (large) LargeShape else ControlShape,
    colors: ButtonColors = LedgerButtonDefaults.primaryColors(),
    elevation: ButtonElevation? = LedgerButtonDefaults.noElevation(),
    border: BorderStroke? = null,
    contentPadding: PaddingValues = LedgerButtonDefaults.ContentPadding,
    interactionSource: MutableInteractionSource? = null,
    content: @Composable RowScope.() -> Unit,
) {
    Button(
        onClick = onClick,
        modifier = modifier.heightIn(min = if (large) Dimens.BarButtonHeight else Dimens.ButtonHeight),
        enabled = enabled,
        shape = shape,
        colors = colors,
        elevation = elevation,
        border = border,
        contentPadding = contentPadding,
        interactionSource = interactionSource,
    ) {
        ProvideTextStyle(if (large) Ledger.type.buttonLarge else Ledger.type.button) { content() }
    }
}

@Composable
fun PrimaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    large: Boolean = false,
) {
    PrimaryButton(onClick = onClick, modifier = modifier, enabled = enabled, large = large) {
        Text(text, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** Outlined (1.5dp ink) button: the secondary action. Mirrors Material's OutlinedButton. */
@Composable
fun SecondaryButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    large: Boolean = false,
    shape: Shape = if (large) LargeShape else ControlShape,
    colors: ButtonColors = LedgerButtonDefaults.secondaryColors(),
    elevation: ButtonElevation? = null,
    border: BorderStroke? = LedgerButtonDefaults.border(enabled, colors.contentColor),
    contentPadding: PaddingValues = LedgerButtonDefaults.ContentPadding,
    interactionSource: MutableInteractionSource? = null,
    content: @Composable RowScope.() -> Unit,
) {
    OutlinedButton(
        onClick = onClick,
        modifier = modifier.heightIn(min = if (large) Dimens.BarButtonHeight else Dimens.ButtonHeight),
        enabled = enabled,
        shape = shape,
        colors = colors,
        elevation = elevation,
        border = border,
        contentPadding = contentPadding,
        interactionSource = interactionSource,
    ) {
        ProvideTextStyle(if (large) Ledger.type.buttonLarge else Ledger.type.button) { content() }
    }
}

@Composable
fun SecondaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    large: Boolean = false,
) {
    SecondaryButton(onClick = onClick, modifier = modifier, enabled = enabled, large = large) {
        Text(text, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** Plain text button in ink (or [color]): the tertiary action. */
@Composable
fun TertiaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    color: Color = Ledger.colors.ink,
) {
    TextButton(
        onClick = onClick,
        modifier = modifier.heightIn(min = Dimens.ButtonHeight),
        enabled = enabled,
        shape = ControlShape,
        colors = ButtonDefaults.textButtonColors(contentColor = color, disabledContentColor = Ledger.colors.tertiary),
    ) {
        Text(text, style = Ledger.type.button, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** A destructive action as destructive-coloured outline and text. */
@Composable
fun DestructiveButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    SecondaryButton(
        onClick = onClick,
        modifier = modifier,
        enabled = enabled,
        colors = LedgerButtonDefaults.destructiveColors(),
        border = LedgerButtonDefaults.border(enabled, Ledger.colors.destructive),
    ) {
        Text(text, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/**
 * Outlined stepper: 44dp minus and plus around a mono value. [height] 44 inline, 52 in the
 * bottom action bar. With [onValueChange] the value is typed in place ([suffix] stays put, e.g.
 * " ×" or " g"); otherwise it is plain text. Sits directly beside the primary action.
 */
@Composable
fun Stepper(
    value: String,
    onDecrement: () -> Unit,
    onIncrement: () -> Unit,
    decrementDescription: String,
    incrementDescription: String,
    modifier: Modifier = Modifier,
    height: Dp = Dimens.ButtonHeight,
    decrementEnabled: Boolean = true,
    incrementEnabled: Boolean = true,
    suffix: String = "",
    onValueChange: ((String) -> Unit)? = null,
    valueMinWidth: Dp = 64.dp,
) {
    val ink = Ledger.colors.ink
    val shape = if (height > Dimens.ButtonHeight) LargeShape else ControlShape
    Row(
        modifier =
            modifier
                .height(height)
                .border(Dimens.StrongRule, ink, shape)
                .background(Ledger.colors.ground, shape),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        StepperButton(Icons.Default.Remove, decrementDescription, decrementEnabled, onDecrement)
        Box(modifier = Modifier.widthIn(min = valueMinWidth).fillMaxHeight(), contentAlignment = Alignment.Center) {
            val style = Ledger.type.stepper.copy(color = ink, textAlign = TextAlign.Center)
            if (onValueChange != null) {
                BasicTextField(
                    value = value,
                    onValueChange = onValueChange,
                    textStyle = style,
                    singleLine = true,
                    cursorBrush = SolidColor(ink),
                    visualTransformation = SuffixTransformation(suffix),
                    keyboardOptions = KeyboardOptions(keyboardType = androidx.compose.ui.text.input.KeyboardType.Decimal),
                    keyboardActions = KeyboardActions.Default,
                    modifier = Modifier.width(valueMinWidth),
                )
            } else {
                Text(value + suffix, style = style, maxLines = 1)
            }
        }
        StepperButton(Icons.Default.Add, incrementDescription, incrementEnabled, onIncrement)
    }
}

@Composable
private fun StepperButton(
    icon: ImageVector,
    description: String,
    enabled: Boolean,
    onClick: () -> Unit,
) {
    Box(
        modifier =
            Modifier
                .width(Dimens.StepperButtonWidth)
                .fillMaxHeight()
                .clickable(enabled = enabled, role = Role.Button, onClickLabel = description, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            icon,
            contentDescription = description,
            tint = if (enabled) Ledger.colors.ink else Ledger.colors.tertiary,
            modifier = Modifier.size(20.dp),
        )
    }
}

/** Appends a fixed [suffix] to what a text field shows, without it being editable. */
private class SuffixTransformation(
    private val suffix: String,
) : VisualTransformation {
    override fun filter(text: AnnotatedString): TransformedText {
        if (suffix.isEmpty()) return TransformedText(text, OffsetMapping.Identity)
        val length = text.length
        return TransformedText(
            AnnotatedString(text.text + suffix),
            object : OffsetMapping {
                override fun originalToTransformed(offset: Int): Int = offset

                override fun transformedToOriginal(offset: Int): Int = offset.coerceAtMost(length)
            },
        )
    }

    override fun equals(other: Any?): Boolean = other is SuffixTransformation && other.suffix == suffix

    override fun hashCode(): Int = suffix.hashCode()
}

/**
 * The Ledger outlined field: 48dp high, 1.5dp ink outline, radius 10, a leading icon and 16sp
 * text. Material's outlined text field container, sized for search fields; forms with a
 * floating label keep using OutlinedTextField, which the theme styles the same way.
 */
@Composable
fun LedgerSearchField(
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier,
    leadingIcon: ImageVector? = null,
    trailing: (@Composable () -> Unit)? = null,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
    enabled: Boolean = true,
) {
    val interactionSource = remember { MutableInteractionSource() }
    val ink = Ledger.colors.ink
    val colors =
        OutlinedTextFieldDefaults.colors(
            focusedBorderColor = ink,
            unfocusedBorderColor = ink,
            cursorColor = ink,
            focusedContainerColor = Ledger.colors.ground,
            unfocusedContainerColor = Ledger.colors.ground,
            focusedPlaceholderColor = Ledger.colors.secondary,
            unfocusedPlaceholderColor = Ledger.colors.secondary,
            focusedLeadingIconColor = ink,
            unfocusedLeadingIconColor = ink,
        )
    BasicTextField(
        value = value,
        onValueChange = onValueChange,
        modifier = modifier.height(Dimens.FieldHeight),
        enabled = enabled,
        singleLine = true,
        textStyle = Ledger.type.body.copy(color = ink),
        cursorBrush = SolidColor(ink),
        keyboardOptions = keyboardOptions,
        keyboardActions = keyboardActions,
        interactionSource = interactionSource,
    ) { innerTextField ->
        OutlinedTextFieldDefaults.DecorationBox(
            value = value,
            innerTextField = innerTextField,
            enabled = enabled,
            singleLine = true,
            visualTransformation = VisualTransformation.None,
            interactionSource = interactionSource,
            placeholder = { Text(placeholder, style = Ledger.type.body, maxLines = 1, overflow = TextOverflow.Ellipsis) },
            leadingIcon = leadingIcon?.let { { Icon(it, contentDescription = null, modifier = Modifier.size(18.dp)) } },
            trailingIcon = trailing,
            colors = colors,
            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 0.dp),
            container = {
                OutlinedTextFieldDefaults.Container(
                    enabled = enabled,
                    isError = false,
                    interactionSource = interactionSource,
                    colors = colors,
                    shape = ControlShape,
                    focusedBorderThickness = Dimens.StrongRule,
                    unfocusedBorderThickness = Dimens.StrongRule,
                )
            },
        )
    }
}

/**
 * The segmented range (7d / 30d / 90d): 36dp, 1.5dp ink outline, radius 10, mono 13 labels,
 * the selected segment solid ink. Material's segmented buttons, styled.
 */
@Composable
fun SegmentedRange(
    options: List<String>,
    selectedIndex: Int,
    onSelect: (Int) -> Unit,
    modifier: Modifier = Modifier,
    segmentWidth: Dp? = 48.dp,
    descriptions: List<String>? = null,
    numeric: Boolean = true,
) {
    SingleChoiceSegmentedButtonRow(modifier = modifier.height(Dimens.SegmentHeight)) {
        options.forEachIndexed { index, label ->
            LedgerSegmentedButton(
                selected = index == selectedIndex,
                onClick = { onSelect(index) },
                index = index,
                count = options.size,
                numeric = numeric,
                modifier =
                    (if (segmentWidth != null) Modifier.width(segmentWidth) else Modifier.weight(1f))
                        .then(
                            descriptions?.getOrNull(index)?.let { description ->
                                Modifier.semantics { contentDescription = description }
                            } ?: Modifier,
                        ),
            ) {
                Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

/**
 * One segment of a Material segmented button row in the Ledger look: no check mark, 1.5dp ink
 * border, radius 10 at the row's ends, solid ink when selected. The label is set in mono 13
 * for figures (7d, 16:8) and in the 13sp Geist label style for words ([numeric] false), 600
 * when selected. A call site replaces `SegmentedButton(selected, onClick, shape =
 * itemShape(i, n))` by this with `index = i, count = n`.
 */
@Composable
fun SingleChoiceSegmentedButtonRowScope.LedgerSegmentedButton(
    selected: Boolean,
    onClick: () -> Unit,
    index: Int,
    count: Int,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    numeric: Boolean = true,
    label: @Composable () -> Unit,
) {
    val ink = Ledger.colors.ink
    SegmentedButton(
        selected = selected,
        onClick = onClick,
        shape = SegmentedButtonDefaults.itemShape(index, count, baseShape = ControlShape),
        modifier = modifier.heightIn(min = Dimens.SegmentHeight),
        enabled = enabled,
        colors =
            SegmentedButtonDefaults.colors(
                activeContainerColor = ink,
                activeContentColor = Ledger.colors.onInk,
                activeBorderColor = ink,
                inactiveContainerColor = Ledger.colors.ground,
                inactiveContentColor = ink,
                inactiveBorderColor = ink,
                disabledActiveContainerColor = Ledger.colors.hairline,
                disabledActiveContentColor = Ledger.colors.tertiary,
                disabledActiveBorderColor = Ledger.colors.hairline,
                disabledInactiveContainerColor = Ledger.colors.ground,
                disabledInactiveContentColor = Ledger.colors.tertiary,
                disabledInactiveBorderColor = Ledger.colors.hairline,
            ),
        border = SegmentedButtonDefaults.borderStroke(ink, Dimens.StrongRule),
        contentPadding = PaddingValues(horizontal = 8.dp),
        icon = {},
    ) {
        val base = if (numeric) Ledger.type.segment else Ledger.type.labelMedium
        ProvideTextStyle(if (selected) base.copy(fontWeight = FontWeight.SemiBold) else base) { label() }
    }
}

/** Round solid-ink floating button without a shadow. Mirrors Material's FloatingActionButton. */
@Composable
fun LedgerFab(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    shape: Shape = CircleShape,
    containerColor: Color = Ledger.colors.ink,
    contentColor: Color = Ledger.colors.onInk,
    elevation: FloatingActionButtonElevation = FloatingActionButtonDefaults.elevation(0.dp, 0.dp, 0.dp, 0.dp),
    interactionSource: MutableInteractionSource? = null,
    content: @Composable () -> Unit,
) {
    FloatingActionButton(
        onClick = onClick,
        modifier = modifier,
        shape = shape,
        containerColor = containerColor,
        contentColor = contentColor,
        elevation = elevation,
        interactionSource = interactionSource,
        content = content,
    )
}

/**
 * Material's dropdown menu without a shadow: ground colour, radius 10 and a 1.5dp ink outline
 * keep it apart from the screen behind it. Mirrors DropdownMenu's parameters.
 */
@Composable
fun LedgerDropdownMenu(
    expanded: Boolean,
    onDismissRequest: () -> Unit,
    modifier: Modifier = Modifier,
    offset: DpOffset = DpOffset(0.dp, 0.dp),
    scrollState: ScrollState = rememberScrollState(),
    properties: PopupProperties = PopupProperties(focusable = true),
    content: @Composable ColumnScope.() -> Unit,
) {
    DropdownMenu(
        expanded = expanded,
        onDismissRequest = onDismissRequest,
        modifier = modifier,
        offset = offset,
        scrollState = scrollState,
        properties = properties,
        shape = ControlShape,
        containerColor = Ledger.colors.ground,
        tonalElevation = 0.dp,
        shadowElevation = 0.dp,
        border = BorderStroke(Dimens.StrongRule, Ledger.colors.ink),
        content = content,
    )
}

/** Colours for menu items inside a [LedgerDropdownMenu]. */
@Composable
fun ledgerMenuItemColors() =
    MenuDefaults.itemColors(
        textColor = Ledger.colors.ink,
        leadingIconColor = Ledger.colors.ink,
        trailingIconColor = Ledger.colors.secondary,
        disabledTextColor = Ledger.colors.tertiary,
        disabledLeadingIconColor = Ledger.colors.tertiary,
    )

/**
 * SnackbarHost whose snackbars are solid ink with ground-coloured text, radius 10 and no
 * shadow. Mirrors SnackbarHost(hostState, modifier).
 */
@Composable
fun AppSnackbarHost(
    hostState: SnackbarHostState,
    modifier: Modifier = Modifier,
) {
    SnackbarHost(hostState, modifier = modifier) { data -> LedgerSnackbar(data) }
}

@Composable
private fun LedgerSnackbar(data: SnackbarData) {
    val visuals = data.visuals
    Surface(
        modifier = Modifier.padding(horizontal = Dimens.ScreenPadding, vertical = 12.dp).fillMaxWidth(),
        shape = ControlShape,
        color = Ledger.colors.ink,
        contentColor = Ledger.colors.ground,
    ) {
        Row(
            modifier = Modifier.padding(start = 16.dp, end = 4.dp).heightIn(min = 48.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                visuals.message,
                style = Ledger.type.bodyDense,
                modifier = Modifier.weight(1f).padding(vertical = 12.dp),
            )
            val actionLabel = visuals.actionLabel
            if (actionLabel != null) {
                TextButton(
                    onClick = { data.performAction() },
                    colors = ButtonDefaults.textButtonColors(contentColor = Ledger.colors.ground),
                    shape = ControlShape,
                ) {
                    Text(actionLabel, style = Ledger.type.button, maxLines = 1)
                }
            } else {
                Spacer(Modifier.width(12.dp))
            }
        }
    }
}

/**
 * Material's slider in the Ledger look: a 4dp hairline track filled in [color] (a macro colour
 * on goal settings, ink otherwise), no tick dots, and a 4dp-wide ink marker for a thumb, the
 * same mark the insight scales use.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LedgerSlider(
    value: Float,
    onValueChange: (Float) -> Unit,
    modifier: Modifier = Modifier,
    valueRange: ClosedFloatingPointRange<Float> = 0f..1f,
    steps: Int = 0,
    color: Color = Ledger.colors.ink,
    enabled: Boolean = true,
    onValueChangeFinished: (() -> Unit)? = null,
) {
    val interactionSource = remember { MutableInteractionSource() }
    val ink = if (enabled) Ledger.colors.ink else Ledger.colors.tertiary
    val fill = if (enabled) color else Ledger.colors.tertiary
    val track = Ledger.colors.hairline
    val state = remember(steps, valueRange) { SliderState(value, steps, valueRange) }
    // The caller owns the value; the state only mirrors it for the thumb and track.
    if (state.value != value) state.value = value
    Slider(
        state = state,
        onValueChange = onValueChange,
        modifier = modifier,
        enabled = enabled,
        onValueChangeFinished = onValueChangeFinished,
        colors =
            SliderDefaults.colors(
                thumbColor = ink,
                activeTrackColor = fill,
                inactiveTrackColor = track,
                activeTickColor = Color.Transparent,
                inactiveTickColor = Color.Transparent,
            ),
        interactionSource = interactionSource,
        thumb = {
            Box(
                Modifier
                    .size(width = 4.dp, height = 24.dp)
                    .background(ink, RoundedCornerShape(Dimens.BarRadius)),
            )
        },
        track = { sliderState ->
            val fraction = sliderState.coercedValueAsFraction
            val shape = RoundedCornerShape(Dimens.MacroBarHeight / 2)
            Box(
                Modifier
                    .fillMaxWidth()
                    .height(Dimens.MacroBarHeight)
                    .clip(shape)
                    .background(track),
            ) {
                Box(
                    Modifier
                        .fillMaxWidth(fraction)
                        .fillMaxHeight()
                        .clip(shape)
                        .background(fill),
                )
            }
        },
    )
}

/**
 * Several of a few options picked at once (a reminder's or a supplement's weekdays): one
 * outlined row of segments, radius 10 at its ends, a picked option solid ink with on-ink text
 * and a ground-coloured edge between neighbouring picked ones, so a run of them reads as
 * separate days rather than one solid bar. Labels are words, set in Geist, or figures
 * ([numeric], the days of a month) set in mono 13. Material's multi-choice segmented row.
 */
@Composable
fun LedgerWeekdayPicker(
    labels: List<String>,
    selected: Collection<Int>,
    onToggle: (Int) -> Unit,
    modifier: Modifier = Modifier,
    descriptions: List<String>? = null,
    numeric: Boolean = false,
) {
    val ink = Ledger.colors.ink
    MultiChoiceSegmentedButtonRow(modifier = modifier.fillMaxWidth()) {
        labels.forEachIndexed { index, label ->
            val checked = index in selected
            SegmentedButton(
                checked = checked,
                onCheckedChange = { onToggle(index) },
                shape = SegmentedButtonDefaults.itemShape(index, labels.size, baseShape = ControlShape),
                modifier =
                    Modifier
                        .weight(1f)
                        .heightIn(min = Dimens.TouchTarget)
                        .then(
                            descriptions?.getOrNull(index)?.let { description ->
                                Modifier.semantics { contentDescription = description }
                            } ?: Modifier,
                        ),
                colors =
                    SegmentedButtonDefaults.colors(
                        activeContainerColor = ink,
                        activeContentColor = Ledger.colors.onInk,
                        activeBorderColor = Ledger.colors.ground,
                        inactiveContainerColor = Ledger.colors.ground,
                        inactiveContentColor = ink,
                        inactiveBorderColor = ink,
                    ),
                border = SegmentedButtonDefaults.borderStroke(if (checked) Ledger.colors.ground else ink, Dimens.StrongRule),
                contentPadding = PaddingValues(horizontal = 2.dp),
                icon = {},
            ) {
                val style =
                    if (numeric) {
                        Ledger.type.segment.let { if (checked) it.copy(fontWeight = FontWeight.SemiBold) else it }
                    } else {
                        if (checked) Ledger.type.labelStrong else Ledger.type.labelMedium
                    }
                Text(label, style = style, maxLines = 1)
            }
        }
    }
}

/**
 * A link-style action: 13sp/500 in the accent colour with an optional leading [icon], at least
 * the 44dp touch target high. For actions inside a section or under a notice.
 */
@Composable
fun LinkAction(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    icon: ImageVector? = null,
    color: Color = Ledger.colors.accent,
    onClickLabel: String? = null,
) {
    val tint = if (enabled) color else Ledger.colors.tertiary
    Row(
        modifier =
            modifier
                .heightIn(min = Dimens.TouchTarget)
                .clip(ControlShape)
                .clickable(enabled = enabled, onClickLabel = onClickLabel, role = Role.Button, onClick = onClick),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        if (icon != null) Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(18.dp))
        Text(text, style = Ledger.type.labelMedium, color = tint, maxLines = 2)
    }
}

/** The tick box of a checklist row: an empty box outlined in the secondary colour, a ticked one solid ink. */
@Composable
fun LedgerCheckbox(
    checked: Boolean,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    Checkbox(
        checked = checked,
        onCheckedChange = null,
        modifier = modifier,
        enabled = enabled,
        colors =
            CheckboxDefaults.colors(
                checkedColor = Ledger.colors.ink,
                uncheckedColor = Ledger.colors.secondary,
                checkmarkColor = Ledger.colors.onInk,
                disabledCheckedColor = Ledger.colors.tertiary,
                disabledUncheckedColor = Ledger.colors.tertiary,
            ),
    )
}
