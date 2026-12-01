package com.bissbilanz.android.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material3.BasicAlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDefaults
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenu
import androidx.compose.material3.ExposedDropdownMenuAnchorType
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.InputChip
import androidx.compose.material3.InputChipDefaults
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.ModalBottomSheetProperties
import androidx.compose.material3.OutlinedIconButton
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.ProvideTextStyle
import androidx.compose.material3.SheetState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TimePicker
import androidx.compose.material3.TimePickerDefaults
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.KeyboardType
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
import com.bissbilanz.android.util.formatLocalizedNumber
import kotlinx.datetime.LocalDate
import kotlinx.datetime.TimeZone
import kotlinx.datetime.toLocalDateTime
import kotlin.math.roundToInt
import kotlin.time.Instant

// The Ledger pieces the foods and recipes screens are built from: the sheet frame, form
// fields, the 60dp picker row, chips, dialogs and pickers. Everything reads Ledger.colors
// and Ledger.type, so light and dark follow the tokens.

private val ControlShape = RoundedCornerShape(Dimens.ControlRadius)
private val LargeShape = RoundedCornerShape(Dimens.LargeRadius)

/**
 * Material's modal bottom sheet in the Ledger look: ground colour, no drag handle, no tonal
 * tint. Every sheet starts with a [ScreenHeader] whose Close action dismisses it.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LedgerBottomSheet(
    onDismissRequest: () -> Unit,
    modifier: Modifier = Modifier,
    sheetState: SheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    properties: ModalBottomSheetProperties = ModalBottomSheetProperties(),
    content: @Composable ColumnScope.() -> Unit,
) {
    ModalBottomSheet(
        onDismissRequest = onDismissRequest,
        modifier = modifier,
        sheetState = sheetState,
        dragHandle = null,
        containerColor = Ledger.colors.ground,
        contentColor = Ledger.colors.ink,
        tonalElevation = 0.dp,
        properties = properties,
        content = content,
    )
}

/**
 * The inside of a form sheet: [header] on the screen padding line, the scrolling [content]
 * column, and an optional [bottomBar] ([BottomActionBar]) that stays put under it. The
 * content only takes the height it needs, so a short sheet stays short.
 */
@Composable
fun LedgerSheetLayout(
    header: @Composable () -> Unit,
    modifier: Modifier = Modifier,
    scrollState: ScrollState = rememberScrollState(),
    contentSpacing: Dp = 12.dp,
    bottomBar: (@Composable () -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(modifier = modifier.fillMaxWidth().imePadding()) {
        Box(modifier = Modifier.padding(horizontal = Dimens.ScreenPadding).padding(top = 20.dp)) { header() }
        Spacer(Modifier.height(Dimens.HeaderGap))
        Column(
            modifier =
                Modifier
                    .weight(1f, fill = false)
                    .verticalScroll(scrollState)
                    .padding(horizontal = Dimens.ScreenPadding)
                    .padding(bottom = if (bottomBar == null) Dimens.ScreenPadding else 20.dp),
            verticalArrangement = Arrangement.spacedBy(contentSpacing),
            content = content,
        )
        bottomBar?.invoke()
    }
}

/** The 1.5dp ink outline every Ledger field draws, destructive when [isError]. */
@Composable
private fun ledgerFieldColors() =
    OutlinedTextFieldDefaults.colors(
        focusedTextColor = Ledger.colors.ink,
        unfocusedTextColor = Ledger.colors.ink,
        disabledTextColor = Ledger.colors.tertiary,
        errorTextColor = Ledger.colors.ink,
        focusedContainerColor = Ledger.colors.ground,
        unfocusedContainerColor = Ledger.colors.ground,
        disabledContainerColor = Ledger.colors.ground,
        errorContainerColor = Ledger.colors.ground,
        cursorColor = Ledger.colors.ink,
        errorCursorColor = Ledger.colors.destructive,
        focusedBorderColor = Ledger.colors.ink,
        unfocusedBorderColor = Ledger.colors.ink,
        disabledBorderColor = Ledger.colors.hairline,
        errorBorderColor = Ledger.colors.destructive,
        focusedLeadingIconColor = Ledger.colors.ink,
        unfocusedLeadingIconColor = Ledger.colors.ink,
        disabledLeadingIconColor = Ledger.colors.tertiary,
        focusedTrailingIconColor = Ledger.colors.ink,
        unfocusedTrailingIconColor = Ledger.colors.ink,
        disabledTrailingIconColor = Ledger.colors.tertiary,
        errorTrailingIconColor = Ledger.colors.destructive,
        focusedLabelColor = Ledger.colors.ink,
        unfocusedLabelColor = Ledger.colors.secondary,
        disabledLabelColor = Ledger.colors.tertiary,
        errorLabelColor = Ledger.colors.destructive,
        focusedPlaceholderColor = Ledger.colors.secondary,
        unfocusedPlaceholderColor = Ledger.colors.secondary,
        focusedSupportingTextColor = Ledger.colors.secondary,
        unfocusedSupportingTextColor = Ledger.colors.secondary,
        disabledSupportingTextColor = Ledger.colors.tertiary,
        errorSupportingTextColor = Ledger.colors.destructive,
        focusedSuffixColor = Ledger.colors.secondary,
        unfocusedSuffixColor = Ledger.colors.secondary,
        disabledSuffixColor = Ledger.colors.tertiary,
        errorSuffixColor = Ledger.colors.secondary,
    )

/**
 * The form field of the foods and recipes screens: Material's outlined text field with its
 * floating [label], drawn with the Ledger outline (1.5dp ink, radius 10, 48dp high) and 16sp
 * Geist text, or mono figures when [numeric]. [suffix] stays outside the edited value
 * ("g", "kcal"); [supportingText] is the 13sp line under the field, destructive with
 * [isError].
 */
@Composable
fun LedgerLabeledField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    readOnly: Boolean = false,
    numeric: Boolean = false,
    placeholder: String? = null,
    leadingIcon: ImageVector? = null,
    trailingIcon: (@Composable () -> Unit)? = null,
    suffix: String? = null,
    supportingText: String? = null,
    isError: Boolean = false,
    singleLine: Boolean = true,
    minLines: Int = 1,
    maxLines: Int = if (singleLine) 1 else Int.MAX_VALUE,
    keyboardOptions: KeyboardOptions =
        if (numeric) KeyboardOptions(keyboardType = KeyboardType.Decimal) else KeyboardOptions.Default,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
    interactionSource: MutableInteractionSource? = null,
) {
    val source = interactionSource ?: remember { MutableInteractionSource() }
    // The supporting line sits flush with the field's edge, like every other note in a form,
    // rather than indented the way Material draws it.
    if (supportingText != null) {
        Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
            LedgerLabeledField(
                value = value,
                onValueChange = onValueChange,
                label = label,
                modifier = Modifier.fillMaxWidth(),
                enabled = enabled,
                readOnly = readOnly,
                numeric = numeric,
                placeholder = placeholder,
                leadingIcon = leadingIcon,
                trailingIcon = trailingIcon,
                suffix = suffix,
                isError = isError,
                singleLine = singleLine,
                minLines = minLines,
                maxLines = maxLines,
                keyboardOptions = keyboardOptions,
                keyboardActions = keyboardActions,
                interactionSource = source,
            )
            FormNote(supportingText, isError = isError)
        }
        return
    }
    val colors = ledgerFieldColors()
    val textStyle = (if (numeric) Ledger.type.rowValueLarge else Ledger.type.body)
    val textColor = if (enabled) Ledger.colors.ink else Ledger.colors.tertiary
    BasicTextField(
        value = value,
        onValueChange = onValueChange,
        modifier = modifier.heightIn(min = Dimens.FieldHeight),
        enabled = enabled,
        readOnly = readOnly,
        textStyle = textStyle.copy(color = textColor),
        cursorBrush = SolidColor(if (isError) Ledger.colors.destructive else Ledger.colors.ink),
        keyboardOptions = keyboardOptions,
        keyboardActions = keyboardActions,
        singleLine = singleLine,
        minLines = minLines,
        maxLines = maxLines,
        interactionSource = source,
    ) { innerTextField ->
        OutlinedTextFieldDefaults.DecorationBox(
            value = value,
            innerTextField = innerTextField,
            enabled = enabled,
            singleLine = singleLine,
            visualTransformation = VisualTransformation.None,
            interactionSource = source,
            isError = isError,
            label = { Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis) },
            placeholder = placeholder?.let { { Text(it, style = textStyle, maxLines = 1, overflow = TextOverflow.Ellipsis) } },
            leadingIcon = leadingIcon?.let { { Icon(it, contentDescription = null, modifier = Modifier.size(18.dp)) } },
            trailingIcon = trailingIcon,
            suffix = suffix?.let { { Text(it, style = Ledger.type.rowValue) } },
            colors = colors,
            contentPadding = OutlinedTextFieldDefaults.contentPadding(start = 14.dp, end = 14.dp, top = 13.dp, bottom = 13.dp),
            container = {
                OutlinedTextFieldDefaults.Container(
                    enabled = enabled,
                    isError = isError,
                    interactionSource = source,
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
 * A read-only [LedgerLabeledField] that opens a menu of [options]: the Ledger dropdown for a
 * choice with translatable labels (units, meals, sort orders). Same height and outline as
 * the text fields beside it.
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
        LedgerLabeledField(
            value = selectedLabel,
            onValueChange = {},
            label = label,
            readOnly = true,
            enabled = enabled,
            numeric = numeric,
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) },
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
 * A small outlined number field for a ledger row (an ingredient's amount): 44dp high, mono,
 * right-aligned, an optional unit [suffix] in the secondary colour, no floating label, so
 * [contentDescription] names it for TalkBack.
 */
@Composable
fun LedgerCompactField(
    value: String,
    onValueChange: (String) -> Unit,
    contentDescription: String,
    modifier: Modifier = Modifier,
    isError: Boolean = false,
    width: Dp = 76.dp,
    suffix: String? = null,
) {
    val border = if (isError) Ledger.colors.destructive else Ledger.colors.ink
    BasicTextField(
        value = value,
        onValueChange = onValueChange,
        singleLine = true,
        textStyle = Ledger.type.rowValueLarge.copy(color = Ledger.colors.ink, textAlign = TextAlign.End),
        cursorBrush = SolidColor(border),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
        modifier =
            modifier
                .width(width)
                .height(Dimens.ButtonHeight)
                .semantics { this.contentDescription = contentDescription },
        decorationBox = { inner ->
            Row(
                modifier =
                    Modifier
                        .border(Dimens.StrongRule, border, ControlShape)
                        .padding(horizontal = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(modifier = Modifier.weight(1f), contentAlignment = Alignment.CenterEnd) { inner() }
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
 * A number typed into a ledger line: [label] left (two lines at most, so German fits), a
 * [LedgerCompactField] right (and [trailing], a unit menu), a [note] under it (destructive
 * with [isError]) and a hairline below. The same pattern as the nutrient rows.
 */
@Composable
fun LedgerAmountRow(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    suffix: String? = null,
    isError: Boolean = false,
    note: String? = null,
    fieldWidth: Dp = 112.dp,
    trailing: (@Composable RowScope.() -> Unit)? = null,
) {
    Column(modifier = modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(
                label,
                style = Ledger.type.bodyDense,
                color = Ledger.colors.ink,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).padding(end = 4.dp),
            )
            LedgerCompactField(
                value = value,
                onValueChange = onValueChange,
                contentDescription = label,
                isError = isError,
                width = fieldWidth,
                suffix = suffix,
            )
            trailing?.invoke(this)
        }
        if (note != null) FormNote(note, isError = isError, modifier = Modifier.padding(bottom = 8.dp))
        HairlineRule()
    }
}

/**
 * A small outlined menu button for a ledger row (an ingredient's unit): 44dp high, the
 * [selectedLabel] in mono and a chevron, opening a [LedgerDropdownMenu] of [options].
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
                    .padding(start = 12.dp, end = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Text(selectedLabel, style = Ledger.type.rowValueLarge, color = Ledger.colors.ink, maxLines = 1)
            Icon(Icons.Default.KeyboardArrowDown, contentDescription = null, tint = Ledger.colors.ink, modifier = Modifier.size(18.dp))
        }
        LedgerDropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            options.forEach { (optionLabel, value) ->
                DropdownMenuItem(
                    text = { Text(optionLabel, style = Ledger.type.rowValueLarge) },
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
 * The 60dp two-line picker row of Log food, for lists of foods and recipes: [name] over a
 * mono [meta] line (after an optional [metaPrefix] such as the brand, in Geist), the mono [calories] on the right and, with [onAdd], the accent "+" that
 * logs one serving. [onLongClick] opens a row's menu; [trailing] replaces the "+" (a
 * decorative mark, a chevron).
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun LedgerPickRow(
    name: String,
    meta: String?,
    calories: String?,
    onClick: (() -> Unit)?,
    modifier: Modifier = Modifier,
    onClickLabel: String? = null,
    onLongClick: (() -> Unit)? = null,
    onLongClickLabel: String? = null,
    onAdd: (() -> Unit)? = null,
    addDescription: String? = null,
    enabled: Boolean = true,
    nameBadge: (@Composable () -> Unit)? = null,
    metaPrefix: String? = null,
    trailing: (@Composable RowScope.() -> Unit)? = null,
) {
    val prefixFamily = Ledger.type.caption.fontFamily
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
                }
                val prefix = metaPrefix?.takeIf { it.isNotBlank() }
                if (!meta.isNullOrEmpty() || prefix != null) {
                    // A brand is a name, set in Geist; the figures after it in mono.
                    Text(
                        buildAnnotatedString {
                            if (prefix != null) {
                                withStyle(SpanStyle(fontFamily = prefixFamily)) { append(prefix) }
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

/** A quiet spinner for a list that is still loading. */
@Composable
fun LedgerLoadingRow(modifier: Modifier = Modifier) {
    Box(modifier = modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
        CircularProgressIndicator(modifier = Modifier.size(22.dp), color = Ledger.colors.ink, strokeWidth = 2.dp)
    }
}

/** A thin ink progress line on a hairline track; indeterminate without [progress]. */
@Composable
fun LedgerProgressLine(
    modifier: Modifier = Modifier,
    progress: (() -> Float)? = null,
    height: Dp = 2.dp,
) {
    val lineModifier = modifier.fillMaxWidth().height(height).clip(RoundedCornerShape(Dimens.BarRadius))
    if (progress != null) {
        LinearProgressIndicator(
            progress = progress,
            modifier = lineModifier,
            color = Ledger.colors.ink,
            trackColor = Ledger.colors.hairline,
            strokeCap = StrokeCap.Round,
            gapSize = 0.dp,
            drawStopIndicator = {},
        )
    } else {
        LinearProgressIndicator(
            modifier = lineModifier,
            color = Ledger.colors.ink,
            trackColor = Ledger.colors.hairline,
            strokeCap = StrokeCap.Round,
            gapSize = 0.dp,
        )
    }
}

/** A 44dp square icon button in the Ledger outline (1.5dp ink, radius 10): camera, library. */
@Composable
fun LedgerOutlinedIconButton(
    icon: ImageVector,
    contentDescription: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    OutlinedIconButton(
        onClick = onClick,
        modifier = modifier.size(Dimens.TouchTarget),
        enabled = enabled,
        shape = ControlShape,
        colors =
            IconButtonDefaults.outlinedIconButtonColors(
                contentColor = Ledger.colors.ink,
                disabledContentColor = Ledger.colors.tertiary,
            ),
        border = BorderStroke(Dimens.StrongRule, if (enabled) Ledger.colors.ink else Ledger.colors.hairline),
    ) {
        Icon(icon, contentDescription = contentDescription, modifier = Modifier.size(20.dp))
    }
}

/**
 * Material's filter chip as a Ledger toggle: 36dp, radius 10, 1.5dp ink outline, solid ink
 * when [selected]; an optional mono [count] after the label.
 */
@Composable
fun LedgerFilterChip(
    selected: Boolean,
    onClick: () -> Unit,
    label: String,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    count: String? = null,
    leadingIcon: (@Composable () -> Unit)? = null,
) {
    val secondaryOnInk = Ledger.colors.onInk.copy(alpha = 0.72f)
    val countColor = if (selected) secondaryOnInk else Ledger.colors.secondary
    val mono = Ledger.type.meta
    FilterChip(
        selected = selected,
        onClick = onClick,
        label = {
            Text(
                buildAnnotatedString {
                    append(label)
                    if (count != null) {
                        append("  ")
                        withStyle(SpanStyle(fontFamily = mono.fontFamily, color = countColor)) { append(count) }
                    }
                },
                style = Ledger.type.labelMedium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        },
        modifier = modifier.heightIn(min = Dimens.SegmentHeight),
        enabled = enabled,
        leadingIcon = leadingIcon,
        shape = ControlShape,
        colors =
            FilterChipDefaults.filterChipColors(
                containerColor = Ledger.colors.ground,
                labelColor = Ledger.colors.ink,
                iconColor = Ledger.colors.ink,
                disabledContainerColor = Ledger.colors.ground,
                disabledLabelColor = Ledger.colors.tertiary,
                disabledLeadingIconColor = Ledger.colors.tertiary,
                selectedContainerColor = Ledger.colors.ink,
                disabledSelectedContainerColor = Ledger.colors.hairline,
                selectedLabelColor = Ledger.colors.onInk,
                selectedLeadingIconColor = Ledger.colors.onInk,
            ),
        elevation = FilterChipDefaults.filterChipElevation(0.dp, 0.dp, 0.dp, 0.dp, 0.dp, 0.dp),
        border = BorderStroke(Dimens.StrongRule, if (enabled) Ledger.colors.ink else Ledger.colors.hairline),
    )
}

/** Material's input chip as a removable Ledger tag: outlined, radius 10, a close mark that removes it. */
@Composable
fun LedgerRemovableChip(
    label: String,
    removeDescription: String,
    onRemove: () -> Unit,
    modifier: Modifier = Modifier,
) {
    InputChip(
        selected = false,
        onClick = onRemove,
        label = { Text(label, style = Ledger.type.labelMedium, maxLines = 1) },
        modifier = modifier.heightIn(min = 32.dp),
        trailingIcon = {
            Icon(Icons.Default.Close, contentDescription = removeDescription, modifier = Modifier.size(16.dp))
        },
        shape = ControlShape,
        colors =
            InputChipDefaults.inputChipColors(
                containerColor = Ledger.colors.ground,
                labelColor = Ledger.colors.ink,
                trailingIconColor = Ledger.colors.secondary,
            ),
        elevation = InputChipDefaults.inputChipElevation(0.dp, 0.dp, 0.dp, 0.dp, 0.dp, 0.dp),
        border = BorderStroke(Dimens.StrongRule, Ledger.colors.ink),
    )
}

/**
 * Material's basic alert dialog in the Ledger look: ground, radius 12, a hairline edge (so it
 * stays apart from a dark screen behind the scrim), a 22sp title, 15sp body and text buttons
 * aligned to the end that wrap rather than squeeze when German labels run long.
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun FoodsLedgerDialog(
    onDismissRequest: () -> Unit,
    title: String,
    confirmButton: @Composable () -> Unit,
    modifier: Modifier = Modifier,
    dismissButton: (@Composable () -> Unit)? = null,
    properties: DialogProperties = DialogProperties(),
    text: (@Composable ColumnScope.() -> Unit)? = null,
) {
    BasicAlertDialog(onDismissRequest = onDismissRequest, modifier = modifier, properties = properties) {
        Surface(
            shape = LargeShape,
            color = Ledger.colors.ground,
            contentColor = Ledger.colors.ink,
            border = BorderStroke(Dimens.Hairline, Ledger.colors.hairline),
        ) {
            Column(modifier = Modifier.padding(start = 24.dp, end = 16.dp, top = 24.dp, bottom = 12.dp)) {
                Text(title, style = Ledger.type.title, color = Ledger.colors.ink, modifier = Modifier.padding(end = 8.dp))
                if (text != null) {
                    Spacer(Modifier.height(12.dp))
                    ProvideTextStyle(Ledger.type.bodyDense.copy(color = Ledger.colors.ink)) {
                        Column(modifier = Modifier.padding(end = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp), content = text)
                    }
                }
                Spacer(Modifier.height(16.dp))
                FlowRow(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.End),
                    verticalArrangement = Arrangement.Center,
                ) {
                    dismissButton?.invoke()
                    confirmButton()
                }
            }
        }
    }
}

/** A dialog's dismiss action ("Cancel"): a text button in the secondary colour. */
@Composable
fun DialogDismissButton(
    text: String,
    onClick: () -> Unit,
    enabled: Boolean = true,
) {
    TertiaryButton(text = text, onClick = onClick, enabled = enabled, color = Ledger.colors.secondary)
}

/**
 * Material's date picker dialog with Ledger colours: ground, ink selection with on-ink
 * figures, an ink ring on today, mono day numbers. [initialDate] and the picked day are ISO
 * dates.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FoodsDatePickerDialog(
    initialDate: String,
    onPicked: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    val initialMillis =
        runCatching { LocalDate.parse(initialDate).toEpochDays().toLong() * 86_400_000L }.getOrDefault(0L)
    val state = rememberDatePickerState(initialSelectedDateMillis = initialMillis)
    val c = Ledger.colors
    val colors =
        DatePickerDefaults.colors(
            containerColor = c.ground,
            titleContentColor = c.secondary,
            headlineContentColor = c.ink,
            weekdayContentColor = c.secondary,
            subheadContentColor = c.secondary,
            navigationContentColor = c.ink,
            yearContentColor = c.ink,
            disabledYearContentColor = c.tertiary,
            currentYearContentColor = c.ink,
            selectedYearContentColor = c.onInk,
            disabledSelectedYearContentColor = c.tertiary,
            selectedYearContainerColor = c.ink,
            disabledSelectedYearContainerColor = c.hairline,
            dayContentColor = c.ink,
            disabledDayContentColor = c.tertiary,
            selectedDayContentColor = c.onInk,
            disabledSelectedDayContentColor = c.tertiary,
            selectedDayContainerColor = c.ink,
            disabledSelectedDayContainerColor = c.hairline,
            todayContentColor = c.ink,
            todayDateBorderColor = c.ink,
            dayInSelectionRangeContentColor = c.ink,
            dayInSelectionRangeContainerColor = c.raised,
            dividerColor = c.hairline,
        )
    DatePickerDialog(
        onDismissRequest = onDismiss,
        confirmButton = {
            TertiaryButton(
                text = stringResource(R.string.dialog_ok),
                onClick = {
                    state.selectedDateMillis?.let { millis ->
                        onPicked(
                            Instant
                                .fromEpochMilliseconds(millis)
                                .toLocalDateTime(TimeZone.UTC)
                                .date
                                .toString(),
                        )
                    }
                    onDismiss()
                },
            )
        },
        dismissButton = { DialogDismissButton(stringResource(R.string.dialog_cancel), onDismiss) },
        shape = LargeShape,
        tonalElevation = 0.dp,
        colors = colors,
    ) {
        WithMonoFigures { DatePicker(state = state, colors = colors) }
    }
}

/**
 * Material's time picker in a [FoodsLedgerDialog]: ink selector and period toggle, a raised
 * dial, mono figures. [onPicked] gets hour and minute.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FoodsTimePickerDialog(
    hour: Int,
    minute: Int,
    onPicked: (Int, Int) -> Unit,
    onDismiss: () -> Unit,
    title: String = stringResource(R.string.entry_edit_time_label),
) {
    val state = rememberTimePickerState(initialHour = hour, initialMinute = minute)
    val c = Ledger.colors
    FoodsLedgerDialog(
        onDismissRequest = onDismiss,
        title = title,
        confirmButton = {
            TertiaryButton(
                text = stringResource(R.string.dialog_ok),
                onClick = {
                    onPicked(state.hour, state.minute)
                    onDismiss()
                },
            )
        },
        dismissButton = { DialogDismissButton(stringResource(R.string.dialog_cancel), onDismiss) },
    ) {
        Box(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
            WithMonoFigures {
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
                            periodSelectorContainerColor = c.ground,
                            periodSelectorSelectedContentColor = c.onInk,
                            periodSelectorContentColor = c.ink,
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
 * Sets the Material roles a picker draws its figures with (day numbers, dial labels, the
 * big hour and minute) in Geist Mono, sized for the picker rather than the 72sp display
 * figure the theme maps them to.
 */
@Composable
private fun WithMonoFigures(content: @Composable () -> Unit) {
    val base = MaterialTheme.typography
    MaterialTheme(
        colorScheme = MaterialTheme.colorScheme,
        shapes = MaterialTheme.shapes,
        typography =
            base.copy(
                bodyLarge = Ledger.type.rowValueLarge,
                displayLarge = Ledger.type.figure,
            ),
        content = content,
    )
}

/** Chips laid out in rows that wrap, 8dp apart. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun LedgerChipFlow(
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit,
) {
    FlowRow(
        modifier = modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) { content() }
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

/** A form section's header: [SectionHeader] plus the gap before its first field. */
@Composable
fun FormSection(
    title: String,
    modifier: Modifier = Modifier,
    trailing: (@Composable RowScope.() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    Column(modifier = modifier.fillMaxWidth().padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        SectionHeader(title = title, trailing = trailing)
        content()
    }
}

/**
 * The top of a detail screen, as on Food detail: an [eyebrow] ("per serving"), the 30sp
 * [title] and, when there is one, the photo beside them.
 */
@Composable
fun DetailHeading(
    eyebrow: String,
    title: String,
    imageUrl: String?,
    modifier: Modifier = Modifier,
) {
    Row(modifier = modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Eyebrow(eyebrow, maxLines = 2)
            Text(title, style = Ledger.type.titleLarge, color = Ledger.colors.ink)
        }
        imageUrl?.let { url ->
            FoodImage(
                imageUrl = url,
                contentDescription = title,
                modifier = Modifier.size(64.dp).clip(ControlShape),
            )
        }
    }
}

/** Calories by macro (protein and carbs at 4 kcal/g, fat at 9) as a [MacroSplitBar]. */
@Composable
fun CalorieSplitBar(
    protein: Double,
    carbs: Double,
    fat: Double,
    modifier: Modifier = Modifier,
) {
    val p = protein * 4
    val c = carbs * 4
    val f = fat * 9
    val total = (p + c + f).takeIf { it > 0 } ?: 1.0

    fun pct(v: Double) = (v / total * 100).roundToInt()
    MacroSplitBar(
        segments =
            listOf(
                SplitSegment((p / total).toFloat(), Ledger.colors.protein),
                SplitSegment((c / total).toFloat(), Ledger.colors.carbs),
                SplitSegment((f / total).toFloat(), Ledger.colors.fat),
            ),
        contentDescription = stringResource(R.string.food_detail_split_description, pct(p), pct(c), pct(f)),
        modifier = modifier,
    )
}

/** Protein, carbs, fat and fiber in grams as [MacroColumns], without bars (a detail screen's split). */
@Composable
fun GramsMacroColumns(
    protein: Double,
    carbs: Double,
    fat: Double,
    fiber: Double,
    modifier: Modifier = Modifier,
) {
    @Composable
    fun column(
        label: Int,
        grams: Double,
        color: Color,
    ) = MacroColumn(
        label = stringResource(label),
        value = formatLocalizedNumber(grams, 1),
        suffix = " g",
        color = color,
    )
    MacroColumns(
        columns =
            listOf(
                column(R.string.macro_protein, protein, Ledger.colors.protein),
                column(R.string.macro_carbs, carbs, Ledger.colors.carbs),
                column(R.string.macro_fat, fat, Ledger.colors.fat),
                column(R.string.macro_fiber, fiber, Ledger.colors.fiber),
            ),
        modifier = modifier,
    )
}

/**
 * The add action of a [SectionHeader] ("+ Add" for ingredients, steps): accent icon and
 * 13sp label, drawn small so the header keeps its height, like [SectionIconAction].
 */
@Composable
fun SectionAddAction(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val color = if (enabled) Ledger.colors.accent else Ledger.colors.tertiary
    Row(
        modifier =
            modifier
                .heightIn(min = 24.dp)
                .clip(ControlShape)
                .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
                .padding(start = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Icon(Icons.Default.Add, contentDescription = null, tint = color, modifier = Modifier.size(18.dp))
        Text(text, style = Ledger.type.labelMedium, color = color, maxLines = 1)
    }
}

/** A text button with a leading icon for actions inside a section ("Add nutrient"), in the accent colour. */
@Composable
fun SectionLinkButton(
    text: String,
    icon: ImageVector?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    Row(
        modifier =
            modifier
                .heightIn(min = Dimens.TouchTarget)
                .clip(ControlShape)
                .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
                .padding(end = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        val color = if (enabled) Ledger.colors.accent else Ledger.colors.tertiary
        if (icon != null) Icon(icon, contentDescription = null, tint = color, modifier = Modifier.size(18.dp))
        Text(text, style = Ledger.type.labelMedium, color = color, maxLines = 1)
    }
}
