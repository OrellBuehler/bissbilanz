package com.bissbilanz.android.ui.components

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.UnfoldMore
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.util.ratingOrNull
import kotlin.math.roundToInt

// The ledger lines beyond LedgerRow: a line that opens a picker or a menu, a line with a
// second line under its label, and the two-line picker row of foods and recipes.

/** How wide a row's right-aligned value may grow before it wraps, so the label keeps room. */
private val RowValueMaxWidth = 180.dp

/** Label and optional 13sp supporting line on the left of a row. */
@Composable
private fun RowLabel(
    label: String,
    supportingText: String?,
    enabled: Boolean,
    modifier: Modifier = Modifier,
) {
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(label, style = Ledger.type.bodyDense, color = if (enabled) Ledger.colors.ink else Ledger.colors.tertiary)
        supportingText?.let { Text(it, style = Ledger.type.label, color = Ledger.colors.secondary) }
    }
}

/**
 * A tappable ledger line that opens a picker or a menu: label left (with an optional
 * [supportingText] under it), the current [value] right in the secondary colour — mono for
 * dates, times and amounts ([valueMono]), Geist for words — an optional [icon] after it as the
 * cue that the line opens something (or a [trailing] control instead), a hairline below. At
 * least 48dp high.
 */
@Composable
fun PickerRow(
    label: String,
    value: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    supportingText: String? = null,
    enabled: Boolean = true,
    valueMono: Boolean = true,
    icon: ImageVector? = null,
    role: Role = Role.Button,
    divider: Boolean = true,
    trailing: (@Composable RowScope.() -> Unit)? = null,
) {
    Column(modifier = modifier.fillMaxWidth()) {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = Dimens.FieldHeight)
                    .clickable(enabled = enabled, role = role, onClick = onClick)
                    .padding(vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            RowLabel(label, supportingText, enabled, Modifier.weight(1f))
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    value,
                    style = if (valueMono) Ledger.type.rowValueLarge else Ledger.type.bodyDense,
                    color = if (enabled) Ledger.colors.secondary else Ledger.colors.tertiary,
                    textAlign = TextAlign.End,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.widthIn(max = RowValueMaxWidth),
                )
                icon?.let { Icon(it, contentDescription = null, tint = Ledger.colors.tertiary, modifier = Modifier.size(16.dp)) }
                trailing?.invoke(this)
            }
        }
        if (divider) HairlineRule()
    }
}

/**
 * One choice out of a few as a ledger line: a [PickerRow] showing the chosen option with the
 * menu mark, opening a [LedgerDropdownMenu] of the [options] under its right edge. A menu
 * rather than segments, so translated labels never wrap. [selected] marks the current option
 * (by label when it is null); [enabledOf] greys out options that cannot be picked now.
 */
@Composable
fun <T> ChoiceRow(
    label: String,
    selectedLabel: String,
    options: List<Pair<String, T>>,
    onSelect: (T) -> Unit,
    modifier: Modifier = Modifier,
    selected: T? = null,
    supportingText: String? = null,
    enabled: Boolean = true,
    enabledOf: (T) -> Boolean = { true },
    valueMono: Boolean = false,
    divider: Boolean = true,
) {
    var expanded by remember { mutableStateOf(false) }
    Box(modifier = modifier.fillMaxWidth()) {
        PickerRow(
            label = label,
            value = selectedLabel,
            onClick = { expanded = true },
            supportingText = supportingText,
            enabled = enabled,
            valueMono = valueMono,
            icon = Icons.Default.UnfoldMore,
            role = Role.DropdownList,
            divider = divider,
        )
        Box(modifier = Modifier.align(Alignment.BottomEnd)) {
            LedgerDropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
                options.forEach { (optionLabel, value) ->
                    val isSelected = if (selected != null) value == selected else optionLabel == selectedLabel
                    DropdownMenuItem(
                        text = {
                            Text(
                                optionLabel,
                                style =
                                    (if (valueMono) Ledger.type.rowValueLarge else Ledger.type.bodyDense).let {
                                        if (isSelected) it.copy(fontWeight = FontWeight.SemiBold) else it
                                    },
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                        },
                        enabled = enabledOf(value),
                        trailingIcon =
                            if (isSelected) {
                                { Icon(Icons.Default.Check, contentDescription = null, modifier = Modifier.size(18.dp)) }
                            } else {
                                null
                            },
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
}

/**
 * A ledger line with a second line under the label: [title] (with an optional 13sp
 * [titleSuffix]) over a 13sp secondary [subtitle], a mono [value] right, optional [leading]
 * and [trailing] slots, a hairline below. Entries of the weight, sleep and fasting logs,
 * supplements, reminders and suggestions.
 */
@Composable
fun LedgerDetailRow(
    title: String,
    modifier: Modifier = Modifier,
    titleSuffix: String? = null,
    subtitle: String? = null,
    value: String? = null,
    onClick: (() -> Unit)? = null,
    onClickLabel: String? = null,
    titleStyle: TextStyle = Ledger.type.bodyDense,
    titleColor: Color = Ledger.colors.ink,
    valueStyle: TextStyle = Ledger.type.rowValueLarge,
    valueColor: Color = Ledger.colors.ink,
    subtitleMaxLines: Int = 2,
    divider: Boolean = true,
    leading: (@Composable RowScope.() -> Unit)? = null,
    trailing: (@Composable RowScope.() -> Unit)? = null,
) {
    Column(modifier = modifier.fillMaxWidth()) {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 52.dp)
                    .then(if (onClick != null) Modifier.clickable(onClickLabel = onClickLabel, onClick = onClick) else Modifier)
                    .padding(vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            leading?.invoke(this)
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    withSuffix(title, titleSuffix),
                    style = titleStyle,
                    color = titleColor,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                if (!subtitle.isNullOrBlank()) {
                    Text(
                        subtitle,
                        style = Ledger.type.label,
                        color = Ledger.colors.secondary,
                        maxLines = subtitleMaxLines,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            if (value != null) {
                Text(value, style = valueStyle, color = valueColor, maxLines = 1)
            }
            trailing?.invoke(this)
        }
        if (divider) HairlineRule()
    }
}

@Composable
private fun withSuffix(
    title: String,
    suffix: String?,
): AnnotatedString {
    val secondary = Ledger.colors.secondary
    val size = Ledger.type.label.fontSize
    return buildAnnotatedString {
        append(title)
        if (!suffix.isNullOrEmpty()) {
            append(" ")
            withStyle(SpanStyle(fontSize = size, color = secondary)) { append(suffix) }
        }
    }
}

/** "P 34 · C 0 · F 2" with the localised macro letters. */
@Composable
fun macroLine(
    protein: Double,
    carbs: Double,
    fat: Double,
): String {
    val p = stringResource(R.string.macro_chip_protein)
    val c = stringResource(R.string.macro_chip_carbs)
    val f = stringResource(R.string.macro_chip_fat)
    return "$p ${protein.roundToInt()} · $c ${carbs.roundToInt()} · $f ${fat.roundToInt()}"
}

/**
 * The 60dp two-line picker row of every list of foods and recipes (Log food, Foods,
 * Favorites, Recipes, pickers): [name] over a meta line — the [brand] in Geist, then the mono
 * [meta] (usually [macroLine]) — the mono [calories] on the right and, with [onAdd], the accent
 * "+" that logs one serving. [rating] marks the user's stars beside the name and [note] takes the
 * place of the meta line (the Rated list). [onLongClick] opens a row's menu; [trailing] replaces
 * the "+" (a decorative mark, a chevron).
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun LedgerPickRow(
    name: String,
    meta: String?,
    calories: String?,
    onClick: (() -> Unit)?,
    modifier: Modifier = Modifier,
    brand: String? = null,
    onClickLabel: String? = null,
    onLongClick: (() -> Unit)? = null,
    onLongClickLabel: String? = null,
    onAdd: (() -> Unit)? = null,
    addDescription: String? = null,
    enabled: Boolean = true,
    nameBadge: (@Composable () -> Unit)? = null,
    rating: Int? = null,
    note: String? = null,
    trailing: (@Composable RowScope.() -> Unit)? = null,
) {
    val brandFamily = Ledger.type.caption.fontFamily
    Column(modifier = modifier) {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = Dimens.PickerRowHeight)
                    .then(
                        if (onClick != null || onLongClick != null) {
                            Modifier.combinedClickable(
                                enabled = enabled,
                                onClickLabel = onClickLabel,
                                onLongClickLabel = onLongClickLabel,
                                onLongClick = onLongClick,
                                onClick = onClick ?: {},
                            )
                        } else {
                            Modifier
                        },
                    ),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Column(modifier = Modifier.weight(1f).padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        name,
                        style = Ledger.type.body,
                        color = if (enabled) Ledger.colors.ink else Ledger.colors.tertiary,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false),
                    )
                    nameBadge?.invoke()
                    ratingOrNull(rating)?.let { RatingMark(it) }
                }
                val brandText = brand?.takeIf { it.isNotBlank() }
                if (!note.isNullOrBlank()) {
                    Text(
                        stringResource(R.string.rating_note_quote, note.trim()),
                        style = Ledger.type.caption,
                        color = Ledger.colors.secondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                } else if (!meta.isNullOrEmpty() || brandText != null) {
                    // A brand is a name, set in Geist; the figures after it in mono.
                    Text(
                        buildAnnotatedString {
                            if (brandText != null) {
                                withStyle(SpanStyle(fontFamily = brandFamily)) { append(brandText) }
                                if (!meta.isNullOrEmpty()) append(" · ")
                            }
                            if (!meta.isNullOrEmpty()) append(meta)
                        },
                        style = Ledger.type.meta,
                        color = Ledger.colors.secondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            if (calories != null) {
                Text(calories, style = Ledger.type.rowValueLarge, color = Ledger.colors.ink, maxLines = 1)
            }
            if (trailing != null) {
                trailing()
            } else if (onAdd != null) {
                IconButton(onClick = onAdd, enabled = enabled, modifier = Modifier.size(Dimens.TouchTarget)) {
                    Icon(
                        Icons.Default.Add,
                        contentDescription = addDescription,
                        tint = if (enabled) Ledger.colors.accent else Ledger.colors.tertiary,
                        modifier = Modifier.size(22.dp),
                    )
                }
            }
        }
        HairlineRule()
    }
}

/** The accent "+" of a [LedgerPickRow] whose whole row is the add action, drawn without a button of its own. */
@Composable
fun PickRowAddMark() {
    Box(modifier = Modifier.size(Dimens.TouchTarget), contentAlignment = Alignment.Center) {
        Icon(Icons.Default.Add, contentDescription = null, tint = Ledger.colors.accent, modifier = Modifier.size(22.dp))
    }
}
