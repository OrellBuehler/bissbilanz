package com.bissbilanz.android.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.UnfoldMore
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenu
import androidx.compose.material3.ExposedDropdownMenuAnchorType
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.ProvideTextStyle
import androidx.compose.material3.Text
import androidx.compose.material3.TextFieldColors
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger

// Every text input of the app: the labelled outlined field, the multi-line text area, the
// compact mono number field and the "label left, number right" row it sits in, plus the
// field-shaped menus. One outline (1.5dp ink, destructive on error, hairline when disabled),
// one radius (10), one height (48 for fields, 44 for the compact field inside a row).

private val ControlShape = RoundedCornerShape(Dimens.ControlRadius)

/** The vertical padding that makes a single 16sp line exactly [Dimens.FieldHeight] tall. */
private val FieldVerticalPadding = 13.dp

@Composable
private fun ledgerFieldColors(): TextFieldColors {
    val c = Ledger.colors
    return OutlinedTextFieldDefaults.colors(
        focusedTextColor = c.ink,
        unfocusedTextColor = c.ink,
        disabledTextColor = c.tertiary,
        errorTextColor = c.ink,
        focusedContainerColor = c.ground,
        unfocusedContainerColor = c.ground,
        disabledContainerColor = c.ground,
        errorContainerColor = c.ground,
        cursorColor = c.ink,
        errorCursorColor = c.destructive,
        focusedBorderColor = c.ink,
        unfocusedBorderColor = c.ink,
        disabledBorderColor = c.hairline,
        errorBorderColor = c.destructive,
        focusedLeadingIconColor = c.ink,
        unfocusedLeadingIconColor = c.ink,
        disabledLeadingIconColor = c.tertiary,
        errorLeadingIconColor = c.ink,
        focusedTrailingIconColor = c.ink,
        unfocusedTrailingIconColor = c.ink,
        disabledTrailingIconColor = c.tertiary,
        errorTrailingIconColor = c.destructive,
        focusedLabelColor = c.ink,
        unfocusedLabelColor = c.secondary,
        disabledLabelColor = c.tertiary,
        errorLabelColor = c.destructive,
        focusedPlaceholderColor = c.secondary,
        unfocusedPlaceholderColor = c.secondary,
        disabledPlaceholderColor = c.tertiary,
        errorPlaceholderColor = c.secondary,
        focusedSupportingTextColor = c.secondary,
        unfocusedSupportingTextColor = c.secondary,
        disabledSupportingTextColor = c.tertiary,
        errorSupportingTextColor = c.destructive,
        focusedSuffixColor = c.secondary,
        unfocusedSuffixColor = c.secondary,
        disabledSuffixColor = c.tertiary,
        errorSuffixColor = c.secondary,
    )
}

/** The decoration every Ledger field shares: Material's outlined container at 1.5dp both focused and not. */
@Composable
private fun LedgerFieldDecoration(
    value: String,
    innerTextField: @Composable () -> Unit,
    enabled: Boolean,
    isError: Boolean,
    singleLine: Boolean,
    interactionSource: MutableInteractionSource,
    label: String?,
    placeholder: (@Composable () -> Unit)?,
    leadingIcon: ImageVector? = null,
    trailingIcon: (@Composable () -> Unit)? = null,
    suffix: String? = null,
) {
    val colors = ledgerFieldColors()
    OutlinedTextFieldDefaults.DecorationBox(
        value = value,
        innerTextField = innerTextField,
        enabled = enabled,
        singleLine = singleLine,
        visualTransformation = VisualTransformation.None,
        interactionSource = interactionSource,
        isError = isError,
        label = label?.let { { Text(it, maxLines = 1, overflow = TextOverflow.Ellipsis) } },
        placeholder = placeholder,
        leadingIcon = leadingIcon?.let { { Icon(it, contentDescription = null, modifier = Modifier.size(18.dp)) } },
        trailingIcon = trailingIcon,
        suffix = suffix?.let { { Text(it, style = Ledger.type.rowValue) } },
        colors = colors,
        contentPadding =
            OutlinedTextFieldDefaults.contentPadding(
                start = 14.dp,
                end = 14.dp,
                top = FieldVerticalPadding,
                bottom = FieldVerticalPadding,
            ),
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

/**
 * The Ledger outlined field: 48dp, 1.5dp ink outline (destructive when [isError]), radius 10,
 * 16sp Geist text or mono figures when [numeric], an optional floating [label], a [placeholder]
 * while empty, an optional [leadingIcon], [trailingIcon] and fixed [suffix] ("g", "kcal"), and
 * a [supportingText] line flush under it. [contentDescription] names a field without a label.
 */
@Composable
fun LedgerTextField(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    label: String? = null,
    placeholder: String? = null,
    enabled: Boolean = true,
    readOnly: Boolean = false,
    numeric: Boolean = false,
    isError: Boolean = false,
    leadingIcon: ImageVector? = null,
    trailingIcon: (@Composable () -> Unit)? = null,
    suffix: String? = null,
    supportingText: String? = null,
    textAlign: TextAlign = TextAlign.Start,
    contentDescription: String? = null,
    keyboardOptions: KeyboardOptions =
        if (numeric) KeyboardOptions(keyboardType = KeyboardType.Decimal) else KeyboardOptions.Default,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
    interactionSource: MutableInteractionSource? = null,
) {
    if (supportingText != null) {
        Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
            LedgerTextField(
                value = value,
                onValueChange = onValueChange,
                modifier = Modifier.fillMaxWidth(),
                label = label,
                placeholder = placeholder,
                enabled = enabled,
                readOnly = readOnly,
                numeric = numeric,
                isError = isError,
                leadingIcon = leadingIcon,
                trailingIcon = trailingIcon,
                suffix = suffix,
                textAlign = textAlign,
                contentDescription = contentDescription,
                keyboardOptions = keyboardOptions,
                keyboardActions = keyboardActions,
                interactionSource = interactionSource,
            )
            FormNote(supportingText, isError = isError)
        }
        return
    }
    val source = interactionSource ?: remember { MutableInteractionSource() }
    val textStyle = if (numeric) Ledger.type.rowValueLarge.copy(fontSize = Ledger.type.body.fontSize) else Ledger.type.body
    BasicTextField(
        value = value,
        onValueChange = onValueChange,
        modifier =
            modifier
                .heightIn(min = Dimens.FieldHeight)
                .then(if (contentDescription != null) Modifier.semantics { this.contentDescription = contentDescription } else Modifier),
        enabled = enabled,
        readOnly = readOnly,
        singleLine = true,
        textStyle = textStyle.copy(color = if (enabled) Ledger.colors.ink else Ledger.colors.tertiary, textAlign = textAlign),
        cursorBrush = SolidColor(if (isError) Ledger.colors.destructive else Ledger.colors.ink),
        keyboardOptions = keyboardOptions,
        keyboardActions = keyboardActions,
        interactionSource = source,
    ) { innerTextField ->
        LedgerFieldDecoration(
            value = value,
            innerTextField = innerTextField,
            enabled = enabled,
            isError = isError,
            singleLine = true,
            interactionSource = source,
            label = label,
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
            leadingIcon = leadingIcon,
            trailingIcon = trailingIcon,
            suffix = suffix,
        )
    }
}

/**
 * The Ledger field for free text over several lines (a note, a recipe step, a message to the
 * assistant): [LedgerTextField]'s outline and type, growing from [minLines] to [maxLines], with
 * an optional floating [label] and a [supportingText] line flush under it (destructive with
 * [isError]).
 */
@Composable
fun LedgerTextArea(
    value: TextFieldValue,
    onValueChange: (TextFieldValue) -> Unit,
    modifier: Modifier = Modifier,
    placeholder: String? = null,
    label: String? = null,
    enabled: Boolean = true,
    readOnly: Boolean = false,
    isError: Boolean = false,
    minLines: Int = 1,
    maxLines: Int = 6,
    supportingText: (@Composable () -> Unit)? = null,
    keyboardOptions: KeyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
) {
    val interactionSource = remember { MutableInteractionSource() }
    TextAreaFrame(modifier, isError, supportingText) { fieldModifier ->
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            modifier = fieldModifier,
            enabled = enabled,
            readOnly = readOnly,
            textStyle = Ledger.type.body.copy(color = if (enabled) Ledger.colors.ink else Ledger.colors.tertiary),
            cursorBrush = SolidColor(Ledger.colors.ink),
            keyboardOptions = keyboardOptions,
            singleLine = maxLines == 1,
            minLines = minLines,
            maxLines = maxLines,
            interactionSource = interactionSource,
        ) { innerTextField ->
            TextAreaDecoration(value.text, innerTextField, enabled, isError, maxLines == 1, interactionSource, label, placeholder, minLines)
        }
    }
}

/** [LedgerTextArea] for a plain string. */
@Composable
fun LedgerTextArea(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    placeholder: String? = null,
    label: String? = null,
    enabled: Boolean = true,
    readOnly: Boolean = false,
    isError: Boolean = false,
    minLines: Int = 1,
    maxLines: Int = 6,
    supportingText: (@Composable () -> Unit)? = null,
    keyboardOptions: KeyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
) {
    val interactionSource = remember { MutableInteractionSource() }
    TextAreaFrame(modifier, isError, supportingText) { fieldModifier ->
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            modifier = fieldModifier,
            enabled = enabled,
            readOnly = readOnly,
            textStyle = Ledger.type.body.copy(color = if (enabled) Ledger.colors.ink else Ledger.colors.tertiary),
            cursorBrush = SolidColor(Ledger.colors.ink),
            keyboardOptions = keyboardOptions,
            singleLine = maxLines == 1,
            minLines = minLines,
            maxLines = maxLines,
            interactionSource = interactionSource,
        ) { innerTextField ->
            TextAreaDecoration(value, innerTextField, enabled, isError, maxLines == 1, interactionSource, label, placeholder, minLines)
        }
    }
}

@Composable
private fun TextAreaFrame(
    modifier: Modifier,
    isError: Boolean,
    supportingText: (@Composable () -> Unit)?,
    field: @Composable (Modifier) -> Unit,
) {
    if (supportingText == null) {
        field(modifier.heightIn(min = Dimens.FieldHeight))
        return
    }
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        field(Modifier.fillMaxWidth().heightIn(min = Dimens.FieldHeight))
        CompositionLocalProvider(
            LocalContentColor provides if (isError) Ledger.colors.destructive else Ledger.colors.secondary,
        ) {
            ProvideTextStyle(Ledger.type.label) { supportingText() }
        }
    }
}

@Composable
private fun TextAreaDecoration(
    text: String,
    innerTextField: @Composable () -> Unit,
    enabled: Boolean,
    isError: Boolean,
    singleLine: Boolean,
    interactionSource: MutableInteractionSource,
    label: String?,
    placeholder: String?,
    placeholderLines: Int,
) {
    LedgerFieldDecoration(
        value = text,
        innerTextField = innerTextField,
        enabled = enabled,
        isError = isError,
        singleLine = singleLine,
        interactionSource = interactionSource,
        label = label,
        placeholder =
            placeholder?.let {
                { Text(it, style = Ledger.type.body, maxLines = placeholderLines, overflow = TextOverflow.Ellipsis) }
            },
    )
}

/**
 * A read-only [LedgerTextField] with a floating [label] that opens a menu of [options]: a
 * choice inside a form of outlined fields (a serving unit next to the serving size). Rows of a
 * ledger use [ChoiceRow] instead.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun <T> LedgerSelectField(
    label: String,
    selectedLabel: String,
    options: List<Pair<String, T>>,
    onSelect: (T) -> Unit,
    modifier: Modifier = Modifier,
    numeric: Boolean = false,
    enabled: Boolean = true,
) {
    var expanded by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(
        expanded = expanded,
        onExpandedChange = { if (enabled) expanded = it },
        modifier = modifier,
    ) {
        LedgerTextField(
            value = selectedLabel,
            onValueChange = {},
            label = label,
            readOnly = true,
            enabled = enabled,
            numeric = numeric,
            trailingIcon = {
                Icon(Icons.Default.UnfoldMore, contentDescription = null, tint = Ledger.colors.tertiary, modifier = Modifier.size(16.dp))
            },
            modifier = Modifier.menuAnchor(ExposedDropdownMenuAnchorType.PrimaryNotEditable).fillMaxWidth(),
        )
        ExposedDropdownMenu(
            expanded = expanded,
            onDismissRequest = { expanded = false },
            shape = ControlShape,
            containerColor = Ledger.colors.ground,
            tonalElevation = 0.dp,
            shadowElevation = 0.dp,
            border = BorderStroke(Dimens.StrongRule, Ledger.colors.ink),
        ) {
            options.forEach { (optionLabel, value) ->
                DropdownMenuItem(
                    text = { Text(optionLabel, style = if (numeric) Ledger.type.rowValueLarge else Ledger.type.bodyDense) },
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

/**
 * The compact numeric input of a ledger line: 44dp, 1.5dp ink outline (destructive when
 * [isError], hairline when disabled), radius 10, the number in mono right-aligned and an
 * optional unit [suffix] in the secondary colour. Without a label of its own, so
 * [contentDescription] names it for TalkBack (a [NumberFieldRow] merges it with its label).
 */
@Composable
fun LedgerNumberField(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    contentDescription: String? = null,
    suffix: String? = null,
    placeholder: String? = null,
    isError: Boolean = false,
    enabled: Boolean = true,
    keyboardOptions: KeyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal, imeAction = ImeAction.Next),
    keyboardActions: KeyboardActions = KeyboardActions.Default,
    textAlign: TextAlign = TextAlign.End,
) {
    val ink = Ledger.colors.ink
    val border =
        when {
            isError -> Ledger.colors.destructive
            !enabled -> Ledger.colors.hairline
            else -> ink
        }
    val style = Ledger.type.rowValueLarge.copy(color = if (enabled) ink else Ledger.colors.tertiary, textAlign = textAlign)
    BasicTextField(
        value = value,
        onValueChange = onValueChange,
        modifier =
            modifier.then(
                if (contentDescription != null) Modifier.semantics { this.contentDescription = contentDescription } else Modifier,
            ),
        enabled = enabled,
        singleLine = true,
        textStyle = style,
        cursorBrush = SolidColor(if (isError) Ledger.colors.destructive else ink),
        keyboardOptions = keyboardOptions,
        keyboardActions = keyboardActions,
        decorationBox = { innerTextField ->
            Row(
                modifier =
                    Modifier
                        .height(Dimens.ButtonHeight)
                        .border(Dimens.StrongRule, border, ControlShape)
                        .padding(horizontal = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(modifier = Modifier.weight(1f), contentAlignment = Alignment.CenterEnd) {
                    if (value.isEmpty() && placeholder != null) {
                        Text(
                            placeholder,
                            style = style.copy(color = Ledger.colors.tertiary),
                            maxLines = 1,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                    innerTextField()
                }
                if (!suffix.isNullOrEmpty()) {
                    Text(
                        suffix,
                        style = Ledger.type.label,
                        color = Ledger.colors.secondary,
                        maxLines = 1,
                        modifier = Modifier.padding(start = 6.dp),
                    )
                }
            }
        },
    )
}

/**
 * A number typed into a ledger line: [label] left (two lines at most, so German fits) with an
 * optional [description] under it, a [LedgerNumberField] right (and [trailing], such as a unit
 * menu), a [note] under the row (destructive with [isError]) and a hairline below. Label and
 * field read as one control to TalkBack.
 */
@Composable
fun NumberFieldRow(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    suffix: String? = null,
    placeholder: String? = null,
    description: String? = null,
    note: String? = null,
    isError: Boolean = false,
    enabled: Boolean = true,
    fieldWidth: Dp = 112.dp,
    fieldModifier: Modifier = Modifier,
    keyboardOptions: KeyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal, imeAction = ImeAction.Next),
    keyboardActions: KeyboardActions = KeyboardActions.Default,
    divider: Boolean = true,
    trailing: (@Composable RowScope.() -> Unit)? = null,
) {
    Column(modifier = modifier.fillMaxWidth()) {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = NumberRowMinHeight)
                    .padding(vertical = 6.dp)
                    .semantics(mergeDescendants = true) {},
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    label,
                    style = Ledger.type.bodyDense,
                    color = if (enabled) Ledger.colors.ink else Ledger.colors.tertiary,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                description?.let { Text(it, style = Ledger.type.label, color = Ledger.colors.secondary) }
            }
            LedgerNumberField(
                value = value,
                onValueChange = onValueChange,
                suffix = suffix,
                placeholder = placeholder,
                isError = isError,
                enabled = enabled,
                keyboardOptions = keyboardOptions,
                keyboardActions = keyboardActions,
                modifier = fieldModifier.width(fieldWidth),
            )
            trailing?.invoke(this)
        }
        note?.let { FormNote(it, isError = isError, modifier = Modifier.padding(bottom = 8.dp)) }
        if (divider) HairlineRule()
    }
}

/** A [NumberFieldRow] is the 44dp field and 6dp above and below: 56dp. */
private val NumberRowMinHeight = 56.dp

/**
 * A small outlined menu button for a ledger row (a unit beside an amount): [LedgerNumberField]'s
 * 44dp outline with the [selectedLabel] (a unit is a word, so Geist) and the menu mark, opening
 * a [LedgerDropdownMenu] of [options].
 */
@Composable
fun <T> LedgerCompactSelect(
    selectedLabel: String,
    options: List<Pair<String, T>>,
    onSelect: (T) -> Unit,
    contentDescription: String,
    modifier: Modifier = Modifier,
) {
    var expanded by remember { mutableStateOf(false) }
    Box(modifier = modifier) {
        Row(
            modifier =
                Modifier
                    .height(Dimens.ButtonHeight)
                    .widthIn(min = 64.dp)
                    .clip(ControlShape)
                    .border(Dimens.StrongRule, Ledger.colors.ink, ControlShape)
                    .clickable(role = Role.DropdownList, onClickLabel = contentDescription) { expanded = true }
                    .semantics { this.contentDescription = "$contentDescription, $selectedLabel" }
                    .padding(start = 12.dp, end = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text(selectedLabel, style = Ledger.type.bodyDense, color = Ledger.colors.ink, maxLines = 1)
            Icon(Icons.Default.UnfoldMore, contentDescription = null, tint = Ledger.colors.tertiary, modifier = Modifier.size(16.dp))
        }
        LedgerDropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            options.forEach { (optionLabel, value) ->
                DropdownMenuItem(
                    text = { Text(optionLabel, style = Ledger.type.bodyDense) },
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

/** A caption under a field or block: 13sp in the secondary colour (or destructive for an error). */
@Composable
fun FormNote(
    text: String,
    modifier: Modifier = Modifier,
    isError: Boolean = false,
    textAlign: TextAlign? = null,
) {
    Text(
        text,
        modifier = modifier,
        style = Ledger.type.label,
        color = if (isError) Ledger.colors.destructive else Ledger.colors.secondary,
        textAlign = textAlign,
    )
}
