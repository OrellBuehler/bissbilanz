package com.bissbilanz.android.ui.components

import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerColors
import androidx.compose.material3.DatePickerDefaults
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.MultiChoiceSegmentedButtonRowScope
import androidx.compose.material3.ProvideTextStyle
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SheetState
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderColors
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.SliderState
import androidx.compose.material3.Text
import androidx.compose.material3.TimePicker
import androidx.compose.material3.TimePickerColors
import androidx.compose.material3.TimePickerDefaults
import androidx.compose.material3.TimePickerState
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.GeistMono
import com.bissbilanz.android.ui.theme.Ledger
import kotlinx.datetime.LocalDate
import kotlinx.datetime.TimeZone
import kotlinx.datetime.toLocalDateTime
import kotlin.time.Instant

// The form vocabulary of the diary and body tracking screens (day log, weight, sleep,
// fasting, supplements): sheets with a Ledger header and a bottom action bar, picker and
// number rows that read like ledger lines, and the Ledger look for the date and time
// pickers, sliders, multi-select segments and progress bars that Material draws.

private val ControlShape = RoundedCornerShape(Dimens.ControlRadius)
private val LargeShape = RoundedCornerShape(Dimens.LargeRadius)

/**
 * A form in a bottom sheet: ground colour, no drag handle, a [ScreenHeader] ([eyebrow] over
 * [title], [actions] and a secondary "Close"), the scrolling [content] on the screen padding,
 * and an optional [footer] in a [BottomActionBar] that stays put while the form scrolls
 * (typically a [Stepper] and a large [PrimaryButton]).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LedgerFormSheet(
    onDismiss: () -> Unit,
    title: String,
    modifier: Modifier = Modifier,
    eyebrow: String? = null,
    sheetState: SheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    titleMaxLines: Int = 1,
    actions: @Composable RowScope.() -> Unit = {},
    footer: (@Composable RowScope.() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        modifier = modifier,
        dragHandle = null,
        containerColor = Ledger.colors.ground,
        contentColor = Ledger.colors.ink,
        tonalElevation = 0.dp,
    ) {
        Column(modifier = Modifier.fillMaxWidth().imePadding()) {
            ScreenHeader(
                title = title,
                eyebrow = eyebrow,
                titleContent =
                    if (titleMaxLines > 1) {
                        {
                            Text(
                                title,
                                style = Ledger.type.title,
                                color = Ledger.colors.ink,
                                maxLines = titleMaxLines,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    } else {
                        null
                    },
                modifier = Modifier.padding(start = Dimens.ScreenPadding, end = Dimens.ScreenPadding - 12.dp, top = 20.dp),
            ) {
                actions()
                HeaderTextAction(stringResource(R.string.action_close), onDismiss, dismiss = true)
            }
            Column(
                modifier =
                    Modifier
                        .weight(1f, fill = false)
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = Dimens.ScreenPadding)
                        .padding(top = Dimens.HeaderGap, bottom = Dimens.ScreenPadding),
                content = content,
            )
            if (footer != null) BottomActionBar(content = footer)
        }
    }
}

/**
 * A tappable ledger line that opens a picker: label left, the current [value] right in ink
 * (mono by default: dates, times, amounts), an optional [icon] after it as the cue that the
 * line opens something.
 */
@Composable
fun PickerRow(
    label: String,
    value: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
    valueStyle: TextStyle = Ledger.type.rowValueLarge,
    valueColor: Color = Ledger.colors.ink,
    divider: Boolean = true,
) {
    LedgerRow(
        label = label,
        value = value,
        onClick = onClick,
        modifier = modifier,
        minHeight = Dimens.FieldHeight,
        valueStyle = valueStyle,
        valueColor = valueColor,
        divider = divider,
        trailing =
            icon?.let {
                {
                    Icon(it, contentDescription = null, tint = Ledger.colors.secondary, modifier = Modifier.size(18.dp))
                }
            },
    )
}

/**
 * One choice out of a few, as a ledger line: label left, the chosen option right with a
 * chevron, and a [LedgerDropdownMenu] of the [options] that opens under its right edge. A
 * dropdown rather than segments, so translated labels never wrap.
 */
@Composable
fun <T> ChoiceRow(
    label: String,
    selectedLabel: String,
    options: List<Pair<String, T>>,
    onSelect: (T) -> Unit,
    modifier: Modifier = Modifier,
    selected: T? = null,
    valueStyle: TextStyle = Ledger.type.bodyDense,
    enabledOf: (T) -> Boolean = { true },
    divider: Boolean = true,
) {
    var expanded by remember { mutableStateOf(false) }
    Box(modifier = modifier.fillMaxWidth()) {
        PickerRow(
            label = label,
            value = selectedLabel,
            onClick = { expanded = true },
            icon = Icons.Default.ExpandMore,
            valueStyle = valueStyle,
            divider = divider,
        )
        Box(modifier = Modifier.align(Alignment.BottomEnd)) {
            LedgerDropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
                options.forEach { (optionLabel, value) ->
                    DropdownMenuItem(
                        text = { Text(optionLabel, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                        enabled = enabledOf(value),
                        trailingIcon =
                            if (selected != null && value == selected) {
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
 * The compact numeric input of a ledger line: 44dp, 1.5dp ink outline (destructive when
 * [isError]), radius 10, the number in mono right-aligned and an optional unit [suffix] in
 * the secondary colour.
 */
@Composable
fun LedgerNumberInput(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    suffix: String? = null,
    placeholder: String? = null,
    isError: Boolean = false,
    enabled: Boolean = true,
    keyboardType: KeyboardType = KeyboardType.Decimal,
    imeAction: ImeAction = ImeAction.Next,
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
        modifier = modifier,
        enabled = enabled,
        singleLine = true,
        textStyle = style,
        cursorBrush = SolidColor(ink),
        keyboardOptions = KeyboardOptions(keyboardType = keyboardType, imeAction = imeAction),
        decorationBox = { innerTextField ->
            Row(
                modifier =
                    Modifier
                        .heightIn(min = Dimens.ButtonHeight)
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
                    Spacer(Modifier.width(6.dp))
                    Text(suffix, style = Ledger.type.label, color = Ledger.colors.secondary, maxLines = 1)
                }
            }
        },
    )
}

/**
 * A number typed into a ledger line: [label] left (two lines at most, so German fits),
 * a [LedgerNumberInput] right, [supportingText] under it (destructive when [isError]) and a
 * hairline below. Label and field read as one control to TalkBack.
 */
@Composable
fun NumberFieldRow(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    suffix: String? = null,
    placeholder: String? = null,
    isError: Boolean = false,
    supportingText: String? = null,
    keyboardType: KeyboardType = KeyboardType.Decimal,
    inputWidth: Dp = 112.dp,
    divider: Boolean = true,
) {
    Column(modifier = modifier.fillMaxWidth()) {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 56.dp)
                    .padding(vertical = 6.dp)
                    .semantics(mergeDescendants = true) {},
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(
                label,
                style = Ledger.type.bodyDense,
                color = Ledger.colors.ink,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            LedgerNumberInput(
                value = value,
                onValueChange = onValueChange,
                suffix = suffix,
                placeholder = placeholder,
                isError = isError,
                keyboardType = keyboardType,
                modifier = Modifier.width(inputWidth),
            )
        }
        if (supportingText != null) {
            Text(
                supportingText,
                style = Ledger.type.label,
                color = if (isError) Ledger.colors.destructive else Ledger.colors.secondary,
                modifier = Modifier.padding(bottom = 8.dp),
            )
        }
        if (divider) HairlineRule()
    }
}

/**
 * A ledger line with a second line under the label: [title] (with an optional 13sp
 * [titleSuffix]) over a 13sp secondary [subtitle], a mono [value] right, optional [leading]
 * and [trailing] slots, a hairline below. Entries of the weight, sleep and fasting logs,
 * supplements and suggestions.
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
                    .then(
                        if (onClick != null) {
                            Modifier.clickableRow(onClick, onClickLabel)
                        } else {
                            Modifier
                        },
                    ).padding(vertical = 8.dp),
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

/**
 * One option of a multi-select segmented row (weekdays): the [LedgerSegmentedButton] look —
 * 1.5dp ink outline, radius 10 at the row's ends, solid ink when checked — without a check
 * mark. Labels are text, so they are set in Geist rather than the mono of a range.
 */
@Composable
fun MultiChoiceSegmentedButtonRowScope.LedgerToggleSegment(
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    index: Int,
    count: Int,
    modifier: Modifier = Modifier,
    label: @Composable () -> Unit,
) {
    val ink = Ledger.colors.ink
    SegmentedButton(
        checked = checked,
        onCheckedChange = onCheckedChange,
        shape = SegmentedButtonDefaults.itemShape(index, count, baseShape = ControlShape),
        modifier = modifier.heightIn(min = Dimens.SegmentHeight),
        colors =
            SegmentedButtonDefaults.colors(
                activeContainerColor = ink,
                activeContentColor = Ledger.colors.onInk,
                activeBorderColor = ink,
                inactiveContainerColor = Ledger.colors.ground,
                inactiveContentColor = ink,
                inactiveBorderColor = ink,
            ),
        border = SegmentedButtonDefaults.borderStroke(ink, Dimens.StrongRule),
        contentPadding = PaddingValues(horizontal = 2.dp),
        icon = {},
    ) {
        ProvideTextStyle(if (checked) Ledger.type.labelStrong else Ledger.type.labelMedium) { label() }
    }
}

/** Slider colours: ink thumb and active track on a hairline track, no tick dots. */
@Composable
fun ledgerSliderColors(): SliderColors =
    SliderDefaults.colors(
        thumbColor = Ledger.colors.ink,
        activeTrackColor = Ledger.colors.ink,
        activeTickColor = Color.Transparent,
        inactiveTrackColor = Ledger.colors.hairline,
        inactiveTickColor = Color.Transparent,
        disabledThumbColor = Ledger.colors.tertiary,
        disabledActiveTrackColor = Ledger.colors.tertiary,
        disabledInactiveTrackColor = Ledger.colors.hairline,
    )

/**
 * Material's slider with a Ledger track: a 6dp hairline track with an ink fill under the ink
 * handle, like the bars elsewhere, without the stop dot and tick marks.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LedgerSlider(
    value: Float,
    onValueChange: (Float) -> Unit,
    valueRange: ClosedFloatingPointRange<Float>,
    steps: Int,
    modifier: Modifier = Modifier,
) {
    val colors = ledgerSliderColors()
    val state = remember(steps, valueRange) { SliderState(value, steps, valueRange) }
    LaunchedEffect(value) { if (state.value != value) state.value = value }
    Slider(
        state = state,
        onValueChange = { picked ->
            state.value = picked
            onValueChange(state.value)
        },
        modifier = modifier,
        colors = colors,
        track = { sliderState ->
            SliderDefaults.Track(
                sliderState = sliderState,
                modifier = Modifier.height(Dimens.HeroBarHeight),
                colors = colors,
                drawStopIndicator = null,
                thumbTrackGapSize = 4.dp,
                trackInsideCornerSize = Dimens.BarRadius,
            )
        },
    )
}

/** An indeterminate 2dp ink line on a hairline track, for "saving" and "loading" states. */
@Composable
fun LedgerLinearProgress(modifier: Modifier = Modifier) {
    LinearProgressIndicator(
        modifier = modifier.fillMaxWidth().heightIn(max = 2.dp),
        color = Ledger.colors.ink,
        trackColor = Ledger.colors.hairline,
        strokeCap = StrokeCap.Butt,
        gapSize = 0.dp,
    )
}

/** A dialog's text action: ink to confirm, secondary to dismiss, destructive for a delete. */
@Composable
fun DialogAction(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    dismiss: Boolean = false,
    destructive: Boolean = false,
) {
    TertiaryButton(
        text = text,
        onClick = onClick,
        modifier = modifier,
        enabled = enabled,
        color =
            when {
                destructive -> Ledger.colors.destructive
                dismiss -> Ledger.colors.secondary
                else -> Ledger.colors.ink
            },
    )
}

/**
 * Material's alert dialog in the Ledger look: ground surface with radius 12 and no tonal
 * tint, a 22sp title, the [text] in the secondary colour and [DialogAction] buttons.
 */
@Composable
fun LedgerAlertDialog(
    onDismissRequest: () -> Unit,
    title: String,
    confirmButton: @Composable () -> Unit,
    modifier: Modifier = Modifier,
    dismissButton: (@Composable () -> Unit)? = null,
    text: (@Composable () -> Unit)? = null,
) {
    AlertDialog(
        onDismissRequest = onDismissRequest,
        confirmButton = confirmButton,
        modifier = modifier,
        dismissButton = dismissButton,
        title = { Text(title, style = Ledger.type.title) },
        text = text?.let { content -> { ProvideTextStyle(Ledger.type.bodyDense) { content() } } },
        shape = LargeShape,
        containerColor = Ledger.colors.ground,
        titleContentColor = Ledger.colors.ink,
        textContentColor = Ledger.colors.secondary,
        tonalElevation = 0.dp,
    )
}

/** Date picker colours: ink selection and today ring, mono day grid via [LedgerPickerTypography]. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ledgerDatePickerColors(): DatePickerColors {
    val c = Ledger.colors
    return DatePickerDefaults.colors(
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
}

/** Time picker colours: raised dial and selectors, ink hand and selection. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ledgerTimePickerColors(): TimePickerColors {
    val c = Ledger.colors
    return TimePickerDefaults.colors(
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
    )
}

/**
 * The date and time pickers set their numbers in Material's body and display roles; inside
 * this they come out in Geist Mono like every other number, the time selector at the 56sp
 * display size Material designed it for.
 */
@Composable
fun LedgerPickerTypography(content: @Composable () -> Unit) {
    val base = MaterialTheme.typography
    val mono = Ledger.type.body.copy(fontFamily = GeistMono)
    MaterialTheme(
        colorScheme = MaterialTheme.colorScheme,
        shapes = MaterialTheme.shapes,
        typography =
            base.copy(
                bodyLarge = mono,
                displayLarge = base.displayMedium,
            ),
        content = content,
    )
}

/** A [TimePicker] in the Ledger look. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LedgerTimePicker(
    state: TimePickerState,
    modifier: Modifier = Modifier,
) {
    LedgerPickerTypography { TimePicker(state = state, modifier = modifier, colors = ledgerTimePickerColors()) }
}

/**
 * Material's date picker dialog in the Ledger look, working in [LocalDate]s: [onConfirm] gets
 * the picked day (when one is picked), then the dialog asks to be dismissed.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LedgerDatePickerDialog(
    initialDate: LocalDate?,
    onDismiss: () -> Unit,
    onConfirm: (LocalDate) -> Unit,
    yearRange: IntRange = DatePickerDefaults.YearRange,
) {
    val state =
        rememberDatePickerState(
            initialSelectedDateMillis = initialDate?.let { it.toEpochDays().toLong() * 86_400_000L },
            yearRange = yearRange,
        )
    val colors = ledgerDatePickerColors()
    DatePickerDialog(
        onDismissRequest = onDismiss,
        confirmButton = {
            DialogAction(stringResource(R.string.dialog_ok), onClick = {
                state.selectedDateMillis?.let { millis ->
                    onConfirm(Instant.fromEpochMilliseconds(millis).toLocalDateTime(TimeZone.UTC).date)
                }
                onDismiss()
            })
        },
        dismissButton = { DialogAction(stringResource(R.string.dialog_cancel), onDismiss, dismiss = true) },
        shape = LargeShape,
        tonalElevation = 0.dp,
        colors = colors,
    ) {
        LedgerPickerTypography { DatePicker(state = state, colors = colors) }
    }
}

/**
 * A time picked in a dialog: the Ledger [TimePicker] with an optional [title], OK and Cancel.
 * [is24Hour] null follows the device setting.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LedgerTimePickerDialog(
    initialHour: Int,
    initialMinute: Int,
    onDismiss: () -> Unit,
    onConfirm: (hour: Int, minute: Int) -> Unit,
    title: String? = null,
    is24Hour: Boolean? = null,
) {
    val state =
        if (is24Hour != null) {
            rememberTimePickerState(initialHour = initialHour, initialMinute = initialMinute, is24Hour = is24Hour)
        } else {
            rememberTimePickerState(initialHour = initialHour, initialMinute = initialMinute)
        }
    AlertDialog(
        onDismissRequest = onDismiss,
        confirmButton = {
            DialogAction(stringResource(R.string.dialog_ok), onClick = { onConfirm(state.hour, state.minute) })
        },
        dismissButton = { DialogAction(stringResource(R.string.dialog_cancel), onDismiss, dismiss = true) },
        title = title?.let { { Text(it, style = Ledger.type.title) } },
        text = {
            Box(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { LedgerTimePicker(state) }
        },
        shape = LargeShape,
        containerColor = Ledger.colors.ground,
        titleContentColor = Ledger.colors.ink,
        tonalElevation = 0.dp,
    )
}

private fun Modifier.clickableRow(
    onClick: () -> Unit,
    onClickLabel: String?,
): Modifier = clickable(onClickLabel = onClickLabel, onClick = onClick)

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
