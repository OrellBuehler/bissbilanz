package com.bissbilanz.android.ui.components

import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextFieldColors
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger

/**
 * The Ledger outlined field for free text that can run over several lines: the assistant's
 * composer, a reply to Claude, a meal description. 1.5dp ink outline (destructive when
 * [isError], hairline when disabled), radius 10, 16sp text, at least 48dp high, an optional
 * floating [label] and a [supportingText] line under it.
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
    val ink = Ledger.colors.ink
    BasicTextField(
        value = value,
        onValueChange = onValueChange,
        modifier = modifier.heightIn(min = Dimens.FieldHeight),
        enabled = enabled,
        readOnly = readOnly,
        textStyle = Ledger.type.body.copy(color = if (enabled) ink else Ledger.colors.tertiary),
        cursorBrush = SolidColor(ink),
        keyboardOptions = keyboardOptions,
        singleLine = maxLines == 1,
        minLines = minLines,
        maxLines = maxLines,
        interactionSource = interactionSource,
    ) { innerTextField ->
        LedgerFieldDecoration(
            text = value.text,
            innerTextField = innerTextField,
            enabled = enabled,
            isError = isError,
            singleLine = maxLines == 1,
            placeholder = placeholder,
            placeholderLines = minLines,
            label = label,
            supportingText = supportingText,
            interactionSource = interactionSource,
        )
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
    val ink = Ledger.colors.ink
    BasicTextField(
        value = value,
        onValueChange = onValueChange,
        modifier = modifier.heightIn(min = Dimens.FieldHeight),
        enabled = enabled,
        readOnly = readOnly,
        textStyle = Ledger.type.body.copy(color = if (enabled) ink else Ledger.colors.tertiary),
        cursorBrush = SolidColor(ink),
        keyboardOptions = keyboardOptions,
        singleLine = maxLines == 1,
        minLines = minLines,
        maxLines = maxLines,
        interactionSource = interactionSource,
    ) { innerTextField ->
        LedgerFieldDecoration(
            text = value,
            innerTextField = innerTextField,
            enabled = enabled,
            isError = isError,
            singleLine = maxLines == 1,
            placeholder = placeholder,
            placeholderLines = minLines,
            label = label,
            supportingText = supportingText,
            interactionSource = interactionSource,
        )
    }
}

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
    )
}

@Composable
private fun LedgerFieldDecoration(
    text: String,
    innerTextField: @Composable () -> Unit,
    enabled: Boolean,
    isError: Boolean,
    singleLine: Boolean,
    placeholder: String?,
    placeholderLines: Int,
    label: String?,
    supportingText: (@Composable () -> Unit)?,
    interactionSource: MutableInteractionSource,
) {
    val colors = ledgerFieldColors()
    OutlinedTextFieldDefaults.DecorationBox(
        value = text,
        innerTextField = innerTextField,
        enabled = enabled,
        singleLine = singleLine,
        visualTransformation = VisualTransformation.None,
        interactionSource = interactionSource,
        isError = isError,
        label = label?.let { { Text(it, maxLines = 1) } },
        placeholder =
            placeholder?.let {
                {
                    Text(
                        it,
                        style = Ledger.type.body,
                        maxLines = placeholderLines,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            },
        supportingText = supportingText,
        colors = colors,
        contentPadding =
            if (label != null) {
                PaddingValues(horizontal = 14.dp, vertical = 14.dp)
            } else {
                PaddingValues(horizontal = 14.dp, vertical = 12.dp)
            },
        container = {
            OutlinedTextFieldDefaults.Container(
                enabled = enabled,
                isError = isError,
                interactionSource = interactionSource,
                colors = colors,
                shape = RoundedCornerShape(Dimens.ControlRadius),
                focusedBorderThickness = Dimens.StrongRule,
                unfocusedBorderThickness = Dimens.StrongRule,
            )
        },
    )
}
