package com.bissbilanz.android.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.UnfoldMore
import androidx.compose.material3.BasicAlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MultiChoiceSegmentedButtonRow
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.ProvideTextStyle
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.SliderState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TimePicker
import androidx.compose.material3.TimePickerDefaults
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger

// Ledger blocks for settings-style screens: a section of rows, one hairline row per setting
// with its current value on the right, and the Ledger look for the controls those rows hold
// (switches come from ToggleRow, menus from LedgerDropdownMenu, sliders, fields, dialogs and
// the time picker from here).

/** A tappable settings row is at least the platform's 48dp touch target. */
private val SettingRowMinHeight = 48.dp

/** How wide a row's right-aligned value may grow before it wraps, so the label keeps room. */
private val SettingValueMaxWidth = 180.dp

private val ControlShape = RoundedCornerShape(Dimens.ControlRadius)
private val LargeShape = RoundedCornerShape(Dimens.LargeRadius)

/**
 * A group of settings: the eyebrow [title] on the ink rule (with an optional [trailing] action
 * or status), an optional [description] line, then the group's rows.
 */
@Composable
fun SettingsSection(
    title: String,
    modifier: Modifier = Modifier,
    description: String? = null,
    trailing: (@Composable RowScope.() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(modifier = modifier.fillMaxWidth()) {
        SectionHeader(title = title, trailing = trailing)
        if (description != null) {
            SettingCaption(description, Modifier.padding(top = 10.dp, bottom = 4.dp))
        }
        content()
    }
}

/** A 13sp secondary line: what a setting does, a hint under a row. */
@Composable
fun SettingCaption(
    text: String,
    modifier: Modifier = Modifier,
    color: Color = Ledger.colors.secondary,
) {
    Text(text, modifier = modifier.fillMaxWidth(), style = Ledger.type.label, color = color)
}

/** A small eyebrow inside a section that splits its rows ("On the bar", "Minerals"). */
@Composable
fun SettingSubheader(
    text: String,
    modifier: Modifier = Modifier,
) {
    Eyebrow(text, modifier = modifier.padding(top = 16.dp, bottom = 4.dp), maxLines = 2)
}

@Composable
private fun SettingLabel(
    label: String,
    supportingText: String?,
    modifier: Modifier = Modifier,
    color: Color = Ledger.colors.ink,
) {
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(label, style = Ledger.type.bodyDense, color = color)
        supportingText?.let { Text(it, style = Ledger.type.label, color = Ledger.colors.secondary) }
    }
}

/**
 * A row that opens another screen: label left, an optional mono [value] (a count) and a quiet
 * chevron right, hairline below.
 */
@Composable
fun SettingNavRow(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    value: String? = null,
    supportingText: String? = null,
    trailingIcon: ImageVector = Icons.AutoMirrored.Filled.KeyboardArrowRight,
    divider: Boolean = true,
) {
    Column(modifier = modifier.fillMaxWidth()) {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = SettingRowMinHeight)
                    .clickable(role = Role.Button, onClick = onClick)
                    .padding(vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            SettingLabel(label, supportingText, Modifier.weight(1f))
            value?.let { Text(it, style = Ledger.type.rowValue, color = Ledger.colors.secondary, maxLines = 1) }
            Icon(trailingIcon, contentDescription = null, tint = Ledger.colors.tertiary, modifier = Modifier.size(18.dp))
        }
        if (divider) HairlineRule()
    }
}

/**
 * A row that does something in place (export, sign out, delete): the label in [color] (the
 * destructive colour for destructive actions), a spinner while [busy].
 */
@Composable
fun SettingActionRow(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    color: Color = Ledger.colors.ink,
    supportingText: String? = null,
    trailingIcon: ImageVector? = null,
    busy: Boolean = false,
    divider: Boolean = true,
) {
    Column(modifier = modifier.fillMaxWidth()) {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = SettingRowMinHeight)
                    .clickable(enabled = enabled && !busy, role = Role.Button, onClick = onClick)
                    .padding(vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            SettingLabel(
                label,
                supportingText,
                Modifier.weight(1f),
                color = if (enabled) color else Ledger.colors.tertiary,
            )
            when {
                busy -> InlineSpinner(color = Ledger.colors.secondary)
                trailingIcon != null ->
                    Icon(trailingIcon, contentDescription = null, tint = Ledger.colors.tertiary, modifier = Modifier.size(18.dp))
            }
        }
        if (divider) HairlineRule()
    }
}

/**
 * A setting picked from a few options: label left, the current choice right in the secondary
 * colour with a small up-down mark, and a Ledger menu of the options under it. The choice wraps
 * to two lines rather than squeezing the label, so long German options stay readable.
 */
@Composable
fun <T> SettingChoiceRow(
    label: String,
    selectedLabel: String,
    options: List<Pair<String, T>>,
    onSelect: (T) -> Unit,
    modifier: Modifier = Modifier,
    supportingText: String? = null,
    enabled: Boolean = true,
    enabledOf: (T) -> Boolean = { true },
    divider: Boolean = true,
    valueMono: Boolean = false,
) {
    var expanded by remember { mutableStateOf(false) }
    Column(modifier = modifier.fillMaxWidth()) {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = SettingRowMinHeight)
                    .clickable(enabled = enabled, role = Role.DropdownList) { expanded = true }
                    .padding(vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            SettingLabel(
                label,
                supportingText,
                Modifier.weight(1f),
                color = if (enabled) Ledger.colors.ink else Ledger.colors.tertiary,
            )
            Box {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        selectedLabel,
                        style = if (valueMono) Ledger.type.rowValueLarge else Ledger.type.bodyDense,
                        color = if (enabled) Ledger.colors.secondary else Ledger.colors.tertiary,
                        textAlign = TextAlign.End,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.widthIn(max = SettingValueMaxWidth),
                    )
                    Icon(
                        Icons.Default.UnfoldMore,
                        contentDescription = null,
                        tint = Ledger.colors.tertiary,
                        modifier = Modifier.size(16.dp),
                    )
                }
                LedgerDropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
                    options.forEach { (optionLabel, value) ->
                        val selected = optionLabel == selectedLabel
                        DropdownMenuItem(
                            text = {
                                Text(
                                    optionLabel,
                                    style =
                                        if (selected) {
                                            Ledger.type.bodyDense.copy(
                                                fontWeight = FontWeight.SemiBold,
                                            )
                                        } else {
                                            Ledger.type.bodyDense
                                        },
                                )
                            },
                            trailingIcon =
                                if (selected) {
                                    {
                                        Icon(
                                            Icons.Default.Check,
                                            contentDescription = null,
                                            tint = Ledger.colors.ink,
                                            modifier = Modifier.size(18.dp),
                                        )
                                    }
                                } else {
                                    null
                                },
                            enabled = enabledOf(value),
                            onClick = {
                                expanded = false
                                onSelect(value)
                            },
                            colors = ledgerMenuItemColors(),
                        )
                    }
                }
            }
        }
        if (divider) HairlineRule()
    }
}

/** [ToggleRow] as a ledger line: the whole row toggles its switch, a hairline below. */
@Composable
fun SettingToggleRow(
    label: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
    supportingText: String? = null,
    enabled: Boolean = true,
    divider: Boolean = true,
) {
    Column(modifier = modifier.fillMaxWidth()) {
        ToggleRow(
            label = label,
            checked = checked,
            onCheckedChange = onCheckedChange,
            supportingText = supportingText,
            enabled = enabled,
        )
        if (divider) HairlineRule()
    }
}

/**
 * A setting with a value of its own: label (and an optional mono [value] with a secondary
 * [valueSuffix]) over a [LedgerSlider] in [color], a hairline below.
 */
@Composable
fun SettingSliderRow(
    label: String,
    value: String,
    sliderValue: Float,
    onValueChange: (Float) -> Unit,
    valueRange: ClosedFloatingPointRange<Float>,
    modifier: Modifier = Modifier,
    valueSuffix: String? = null,
    steps: Int = 0,
    color: Color = Ledger.colors.ink,
    onValueChangeFinished: (() -> Unit)? = null,
    caption: String? = null,
    divider: Boolean = true,
) {
    Column(modifier = modifier.fillMaxWidth().padding(top = 12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(label, style = Ledger.type.bodyDense, color = Ledger.colors.ink, modifier = Modifier.weight(1f))
            MonoValue(value, suffix = valueSuffix)
        }
        LedgerSlider(
            value = sliderValue,
            onValueChange = onValueChange,
            valueRange = valueRange,
            steps = steps,
            color = color,
            onValueChangeFinished = onValueChangeFinished,
            modifier =
                Modifier.fillMaxWidth().semantics {
                    contentDescription = label
                    stateDescription = listOfNotNull(value, valueSuffix).joinToString(" ")
                },
        )
        caption?.let { SettingCaption(it, Modifier.padding(bottom = 10.dp)) }
        if (divider) HairlineRule()
    }
}

/** A mono value in ink with an optional secondary suffix after a middle dot: "149 g · 27%". */
@Composable
fun MonoValue(
    value: String,
    modifier: Modifier = Modifier,
    suffix: String? = null,
    style: TextStyle = Ledger.type.rowValueLarge,
) {
    val secondary = Ledger.colors.secondary
    Text(
        buildAnnotatedString {
            append(value)
            if (suffix != null) {
                withStyle(SpanStyle(color = secondary)) { append(" · " + suffix) }
            }
        },
        modifier = modifier,
        style = style,
        color = Ledger.colors.ink,
        maxLines = 1,
    )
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
    state.value = value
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
 * The Ledger outlined field for forms: 48dp, 1.5dp ink outline (destructive when [isError]),
 * radius 10, 16sp text ([mono] for numbers), a [placeholder] while empty and an optional fixed
 * [suffix] ("kcal", "ml"). [contentDescription] names the field for TalkBack once it has text.
 */
@Composable
fun LedgerTextField(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    placeholder: String? = null,
    suffix: String? = null,
    mono: Boolean = false,
    isError: Boolean = false,
    enabled: Boolean = true,
    singleLine: Boolean = true,
    textAlign: TextAlign = TextAlign.Start,
    contentDescription: String? = null,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
) {
    val interactionSource = remember { MutableInteractionSource() }
    val ink = Ledger.colors.ink
    val outline = if (isError) Ledger.colors.destructive else ink
    val textStyle = (if (mono) Ledger.type.rowValueLarge.copy(fontSize = Ledger.type.body.fontSize) else Ledger.type.body)
    val colors =
        OutlinedTextFieldDefaults.colors(
            focusedBorderColor = outline,
            unfocusedBorderColor = outline,
            disabledBorderColor = Ledger.colors.hairline,
            errorBorderColor = Ledger.colors.destructive,
            cursorColor = ink,
            errorCursorColor = ink,
            focusedContainerColor = Ledger.colors.ground,
            unfocusedContainerColor = Ledger.colors.ground,
            disabledContainerColor = Ledger.colors.ground,
            errorContainerColor = Ledger.colors.ground,
            focusedPlaceholderColor = Ledger.colors.tertiary,
            unfocusedPlaceholderColor = Ledger.colors.tertiary,
            focusedSuffixColor = Ledger.colors.secondary,
            unfocusedSuffixColor = Ledger.colors.secondary,
            errorSuffixColor = Ledger.colors.secondary,
        )
    BasicTextField(
        value = value,
        onValueChange = onValueChange,
        modifier =
            modifier
                .heightIn(min = Dimens.FieldHeight)
                .then(if (contentDescription != null) Modifier.semantics { this.contentDescription = contentDescription } else Modifier),
        enabled = enabled,
        singleLine = singleLine,
        textStyle = textStyle.copy(color = if (enabled) ink else Ledger.colors.tertiary, textAlign = textAlign),
        cursorBrush = SolidColor(ink),
        keyboardOptions = keyboardOptions,
        keyboardActions = keyboardActions,
        interactionSource = interactionSource,
    ) { innerTextField ->
        OutlinedTextFieldDefaults.DecorationBox(
            value = value,
            innerTextField = innerTextField,
            enabled = enabled,
            singleLine = singleLine,
            visualTransformation = VisualTransformation.None,
            interactionSource = interactionSource,
            isError = isError,
            placeholder =
                placeholder?.let {
                    {
                        Text(
                            it,
                            style = textStyle,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            textAlign = textAlign,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                },
            suffix = suffix?.let { { Text(it, style = Ledger.type.label) } },
            colors = colors,
            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 12.dp),
            container = {
                OutlinedTextFieldDefaults.Container(
                    enabled = enabled,
                    isError = isError,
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
 * A setting typed in place: label left, a compact [LedgerTextField] right with the number in
 * mono and its unit as a suffix, a hairline below. [error] goes under the row in the
 * destructive colour.
 */
@Composable
fun SettingFieldRow(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    suffix: String? = null,
    supportingText: String? = null,
    error: String? = null,
    fieldWidth: Dp = 132.dp,
    fieldModifier: Modifier = Modifier,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
    divider: Boolean = true,
) {
    Column(modifier = modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            SettingLabel(label, supportingText, Modifier.weight(1f))
            LedgerTextField(
                value = value,
                onValueChange = onValueChange,
                suffix = suffix,
                mono = true,
                isError = error != null,
                textAlign = TextAlign.End,
                contentDescription = label,
                keyboardOptions = keyboardOptions,
                keyboardActions = keyboardActions,
                modifier = fieldModifier.width(fieldWidth),
            )
        }
        error?.let { SettingCaption(it, Modifier.padding(bottom = 8.dp), color = Ledger.colors.destructive) }
        if (divider) HairlineRule()
    }
}

/** A small spinner for a button or a row, in the content colour. */
@Composable
fun InlineSpinner(
    modifier: Modifier = Modifier,
    color: Color = LocalContentColor.current,
) {
    CircularProgressIndicator(
        modifier = modifier.size(16.dp),
        color = color,
        strokeWidth = 2.dp,
        trackColor = Color.Transparent,
        strokeCap = StrokeCap.Round,
    )
}

/**
 * Progress in the Ledger look: a 4dp ink bar on a hairline track for a known [progress], the
 * same thin bar moving when it is unknown (null).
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
            modifier = modifier.fillMaxWidth().height(Dimens.MacroBarHeight),
            color = color,
            trackColor = Ledger.colors.hairline,
            strokeCap = StrokeCap.Round,
            gapSize = 0.dp,
        )
    }
}

/**
 * How a [LedgerNotice] reads: plain, a warning (amber mark, ink text) or a problem (text and
 * mark in the destructive colour).
 */
enum class NoticeTone { Neutral, Warning, Problem }

/**
 * A banner as Ledger draws one: the raised block (radius 12, bleeding 16dp so its text stays
 * on the row line) with an optional [icon], an optional bold [title], the [text] and an
 * [action] line under it. Not a tinted card.
 */
@Composable
fun LedgerNotice(
    text: String,
    modifier: Modifier = Modifier,
    title: String? = null,
    icon: ImageVector? = null,
    tone: NoticeTone = NoticeTone.Neutral,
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
                .background(Ledger.colors.raised, LargeShape)
                .padding(
                    start = Dimens.ExpandedRowBleed,
                    end = Dimens.ExpandedRowBleed,
                    top = 14.dp,
                    bottom =
                        if (action !=
                            null
                        ) {
                            4.dp
                        } else {
                            14.dp
                        },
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

/** A link-style action: 13sp/600 in the accent colour, with a full touch target. */
@Composable
fun LinkAction(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    color: Color = Ledger.colors.accent,
) {
    Box(
        modifier =
            modifier
                .heightIn(min = Dimens.TouchTarget)
                .clickable(enabled = enabled, role = Role.Button, onClick = onClick),
        contentAlignment = Alignment.CenterStart,
    ) {
        Text(
            text,
            style = Ledger.type.labelStrong,
            color = if (enabled) color else Ledger.colors.tertiary,
            maxLines = 2,
        )
    }
}

/** The tone of a [DialogAction]. */
enum class DialogActionTone { Confirm, Dismiss, Destructive }

/** A dialog's text button: ink to confirm, secondary to dismiss, destructive colour to destroy. */
@Composable
fun DialogAction(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    tone: DialogActionTone = DialogActionTone.Confirm,
    enabled: Boolean = true,
) {
    TertiaryButton(
        text = text,
        onClick = onClick,
        modifier = modifier,
        enabled = enabled,
        color =
            when (tone) {
                DialogActionTone.Confirm -> Ledger.colors.ink
                DialogActionTone.Dismiss -> Ledger.colors.secondary
                DialogActionTone.Destructive -> Ledger.colors.destructive
            },
    )
}

/**
 * Material's alert dialog in the Ledger look: ground, radius 12, a hairline edge (so it stays
 * distinct from the dimmed screen in dark mode), no elevation tint, the 22sp title, 15sp
 * secondary body and text actions ([DialogAction]) at the bottom right. [body] scrolls when it
 * is long.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LedgerAlertDialog(
    onDismissRequest: () -> Unit,
    title: String,
    modifier: Modifier = Modifier,
    text: String? = null,
    properties: DialogProperties = DialogProperties(),
    dismissButton: (@Composable RowScope.() -> Unit)? = null,
    confirmButton: (@Composable RowScope.() -> Unit)? = null,
    body: (@Composable ColumnScope.() -> Unit)? = null,
) {
    BasicAlertDialog(onDismissRequest = onDismissRequest, modifier = modifier, properties = properties) {
        LedgerDialogSurface {
            Column(modifier = Modifier.padding(start = 24.dp, end = 12.dp, top = 24.dp, bottom = 12.dp)) {
                Text(
                    title,
                    style = Ledger.type.title,
                    color = Ledger.colors.ink,
                    modifier = Modifier.padding(end = 12.dp),
                )
                if (text != null || body != null) {
                    Column(
                        modifier =
                            Modifier
                                .padding(top = 12.dp, end = 12.dp)
                                .weight(1f, fill = false)
                                .verticalScroll(rememberScrollState()),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        // The colour goes through the content colour, not the text style, so the
                        // buttons a body may hold keep their own (on-ink, ink).
                        CompositionLocalProvider(LocalContentColor provides Ledger.colors.secondary) {
                            ProvideTextStyle(Ledger.type.bodyDense) {
                                text?.let { Text(it) }
                                body?.invoke(this)
                            }
                        }
                    }
                }
                if (dismissButton != null || confirmButton != null) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(top = 16.dp),
                        horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.End),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        dismissButton?.invoke(this)
                        confirmButton?.invoke(this)
                    }
                }
            }
        }
    }
}

/**
 * A hairline along the top of a bottom sheet's content, so the sheet stays distinct from the
 * dimmed screen behind it in dark mode, where the ground and the scrim are nearly the same.
 * Goes on the sheet's first content element; the sheet's rounded corners clip its ends.
 */
fun Modifier.sheetTopEdge(color: Color): Modifier =
    drawBehind {
        val stroke = Dimens.Hairline.toPx()
        drawLine(color, Offset(0f, stroke / 2), Offset(size.width, stroke / 2), strokeWidth = stroke)
    }

/** The surface of a Ledger dialog: ground, radius 12, hairline edge, no tint or shadow. */
@Composable
fun LedgerDialogSurface(content: @Composable () -> Unit) {
    Surface(
        modifier = Modifier.sizeIn(minWidth = 280.dp, maxWidth = 560.dp),
        shape = LargeShape,
        color = Ledger.colors.ground,
        contentColor = Ledger.colors.ink,
        tonalElevation = 0.dp,
        shadowElevation = 0.dp,
        border = BorderStroke(Dimens.Hairline, Ledger.colors.hairline),
        content = content,
    )
}

/**
 * Material's time picker (clock dial, 24-hour) in a [LedgerAlertDialog]: raised dial, ink
 * selector and selected fields with on-ink figures in Geist Mono, nothing tinted.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LedgerTimePickerDialog(
    initialHour: Int,
    initialMinute: Int,
    onConfirm: (hour: Int, minute: Int) -> Unit,
    onDismiss: () -> Unit,
    title: String = stringResource(R.string.reminders_time),
    is24Hour: Boolean = true,
) {
    val state = rememberTimePickerState(initialHour = initialHour, initialMinute = initialMinute, is24Hour = is24Hour)
    val c = Ledger.colors
    LedgerAlertDialog(
        onDismissRequest = onDismiss,
        title = title,
        dismissButton = { DialogAction(stringResource(R.string.dialog_cancel), onDismiss, tone = DialogActionTone.Dismiss) },
        confirmButton = {
            DialogAction(stringResource(R.string.dialog_ok), {
                onConfirm(state.hour, state.minute)
            })
        },
    ) {
        // The picker's big figures read displayLarge; one step down keeps two digits clear of
        // the selector's edges at larger font sizes.
        MaterialTheme(typography = MaterialTheme.typography.copy(displayLarge = MaterialTheme.typography.displayMedium)) {
            Box(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                TimePicker(
                    state = state,
                    colors =
                        TimePickerDefaults.colors(
                            clockDialColor = c.raised,
                            clockDialSelectedContentColor = c.onInk,
                            clockDialContentColor = c.ink,
                            selectorColor = c.ink,
                            containerColor = c.ground,
                            periodSelectorBorderColor = c.ink,
                            periodSelectorSelectedContainerColor = c.ink,
                            periodSelectorContainerColor = Color.Transparent,
                            periodSelectorSelectedContentColor = c.onInk,
                            periodSelectorContentColor = c.secondary,
                            timeSelectorSelectedContainerColor = c.ink,
                            timeSelectorContainerColor = c.raised,
                            timeSelectorSelectedContentColor = c.onInk,
                            timeSelectorContentColor = c.ink,
                        ),
                )
            }
        }
    }
}

/**
 * Several days picked at once (a reminder's weekdays): one outlined row of segments, radius 10
 * at its ends, a picked day solid ink with on-ink text and a ground-coloured edge between
 * neighbouring picked days. Material's multi-choice segmented row.
 */
@Composable
fun LedgerWeekdayPicker(
    labels: List<String>,
    selected: List<Int>,
    onToggle: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    val ink = Ledger.colors.ink
    MultiChoiceSegmentedButtonRow(modifier = modifier.fillMaxWidth()) {
        labels.forEachIndexed { day, label ->
            val checked = day in selected
            SegmentedButton(
                checked = checked,
                onCheckedChange = { onToggle(day) },
                shape = SegmentedButtonDefaults.itemShape(day, labels.size, baseShape = ControlShape),
                modifier = Modifier.weight(1f).heightIn(min = Dimens.TouchTarget),
                colors =
                    SegmentedButtonDefaults.colors(
                        activeContainerColor = ink,
                        activeContentColor = Ledger.colors.onInk,
                        activeBorderColor = Ledger.colors.ground,
                        inactiveContainerColor = Ledger.colors.ground,
                        inactiveContentColor = ink,
                        inactiveBorderColor = ink,
                    ),
                // Picked days keep a ground-coloured edge, so a run of them reads as separate
                // days rather than one solid bar.
                border = SegmentedButtonDefaults.borderStroke(if (checked) Ledger.colors.ground else ink, Dimens.StrongRule),
                contentPadding = PaddingValues(horizontal = 2.dp),
                icon = {},
            ) {
                Text(
                    label,
                    style = if (checked) Ledger.type.labelStrong else Ledger.type.labelMedium,
                    maxLines = 1,
                )
            }
        }
    }
}

/**
 * A full-screen state (sign in, upload local data, update required): an optional [mark] and
 * [eyebrow] over a 30sp [title] and one or two calm lines of [body], set high on the ground;
 * the [actions] (primary first) sit at the bottom where a thumb reaches them.
 */
@Composable
fun FullScreenState(
    title: String,
    modifier: Modifier = Modifier,
    eyebrow: String? = null,
    body: String? = null,
    mark: (@Composable () -> Unit)? = null,
    extra: (@Composable ColumnScope.() -> Unit)? = null,
    actions: (@Composable ColumnScope.() -> Unit)? = null,
) {
    Column(
        modifier =
            modifier
                .fillMaxWidth()
                .padding(horizontal = Dimens.ScreenPadding)
                .padding(top = 24.dp, bottom = Dimens.ScreenPadding),
    ) {
        Spacer(Modifier.weight(0.6f))
        mark?.let {
            it()
            Spacer(Modifier.height(Dimens.CardGap))
        }
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            eyebrow?.let { Eyebrow(it) }
            Text(title, style = Ledger.type.titleLarge, color = Ledger.colors.ink)
            body?.let { Text(it, style = Ledger.type.body, color = Ledger.colors.secondary) }
        }
        extra?.let {
            Spacer(Modifier.height(Dimens.CardGap))
            Column(verticalArrangement = Arrangement.spacedBy(10.dp), content = it)
        }
        Spacer(Modifier.weight(1f))
        actions?.let {
            Column(
                modifier = Modifier.fillMaxWidth().padding(top = Dimens.CardGap),
                verticalArrangement = Arrangement.spacedBy(10.dp),
                content = it,
            )
        }
    }
}
