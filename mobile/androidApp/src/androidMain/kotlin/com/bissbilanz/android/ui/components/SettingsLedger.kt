package com.bissbilanz.android.ui.components

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger

// Ledger blocks for settings-style screens: a section of rows, one hairline row per setting
// with its current value on the right, and the Ledger look for the controls those rows hold
// (switches come from ToggleRow, menus from LedgerDropdownMenu, sliders, fields, dialogs and
// the time picker from here).

/** A tappable settings row is as tall as a picker row. */
private val SettingRowMinHeight = Dimens.FieldHeight

/**
 * A group of settings: the eyebrow [title] on the rule (with an optional [trailing] action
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
    busy: Boolean = false,
    divider: Boolean = true,
) {
    Column(modifier = modifier.fillMaxWidth()) {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = SettingRowMinHeight)
                    .clickable(enabled = !busy, role = Role.Button, onClick = onClick)
                    .padding(vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            SettingLabel(label, supportingText, Modifier.weight(1f))
            value?.let { Text(it, style = Ledger.type.rowValueLarge, color = Ledger.colors.secondary, maxLines = 1) }
            if (busy) {
                InlineSpinner(color = Ledger.colors.secondary)
            } else {
                Icon(trailingIcon, contentDescription = null, tint = Ledger.colors.tertiary, modifier = Modifier.size(18.dp))
            }
        }
        if (divider) HairlineRule()
    }
}

/** A row that only shows a value (no action): label left, a mono [value] right that wraps instead of squeezing the label. */
@Composable
fun SettingValueRow(
    label: String,
    value: String,
    modifier: Modifier = Modifier,
    supportingText: String? = null,
    divider: Boolean = true,
) {
    Column(modifier = modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier.fillMaxWidth().heightIn(min = SettingRowMinHeight).padding(vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            SettingLabel(label, supportingText)
            Text(
                value,
                style = Ledger.type.rowValueLarge,
                color = Ledger.colors.secondary,
                textAlign = TextAlign.End,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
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
