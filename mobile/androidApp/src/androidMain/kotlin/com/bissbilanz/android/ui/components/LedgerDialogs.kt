package com.bissbilanz.android.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredWidth
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.BasicAlertDialog
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerColors
import androidx.compose.material3.DatePickerDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ProvideTextStyle
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TimePicker
import androidx.compose.material3.TimePickerColors
import androidx.compose.material3.TimePickerDefaults
import androidx.compose.material3.TimePickerState
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import kotlinx.datetime.LocalDate
import kotlinx.datetime.TimeZone
import kotlinx.datetime.toLocalDateTime
import kotlin.time.Instant

// Every dialog of the app: the alert dialog, the date and time pickers and the one action
// button they all use. Ground surface, radius 12, a hairline edge so a dialog stays apart
// from the dimmed screen in dark mode, no tint or shadow.

private val DialogShape = RoundedCornerShape(Dimens.LargeRadius)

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
 * The surface of every Ledger dialog: ground, radius 12, hairline edge, no tint or shadow. It
 * follows a back swipe and calls [onBack] when one is released, while [backEnabled]; inside the
 * dialog's window, so this handler goes before the screen's.
 */
@Composable
private fun LedgerDialogSurface(
    onBack: () -> Unit,
    backEnabled: Boolean,
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit,
) {
    val gesture = rememberBackGesture()
    BackGestureHandler(gesture, enabled = backEnabled, onBack = onBack)
    Surface(
        modifier = modifier.backGestureSurface(gesture),
        shape = DialogShape,
        color = Ledger.colors.ground,
        contentColor = Ledger.colors.ink,
        tonalElevation = 0.dp,
        shadowElevation = 0.dp,
        border = BorderStroke(Dimens.Hairline, Ledger.colors.hairline),
        content = content,
    )
}

/** The dialog's actions at the bottom right; they wrap onto a second line rather than squeeze long German labels. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DialogActions(
    dismissButton: (@Composable () -> Unit)?,
    confirmButton: (@Composable () -> Unit)?,
    modifier: Modifier = Modifier,
) {
    FlowRow(
        modifier = modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.End),
        verticalArrangement = Arrangement.Center,
    ) {
        dismissButton?.invoke()
        confirmButton?.invoke()
    }
}

/**
 * Material's alert dialog in the Ledger look: the 22sp [title], the [text] and [body] in 15sp
 * secondary (scrolling when long), [DialogAction]s at the bottom right. The secondary colour
 * goes through the content colour, not the text style, so buttons inside [body] keep theirs.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LedgerAlertDialog(
    onDismissRequest: () -> Unit,
    title: String,
    modifier: Modifier = Modifier,
    text: String? = null,
    properties: DialogProperties = DialogProperties(),
    dismissButton: (@Composable () -> Unit)? = null,
    confirmButton: (@Composable () -> Unit)? = null,
    body: (@Composable ColumnScope.() -> Unit)? = null,
) {
    BasicAlertDialog(onDismissRequest = onDismissRequest, modifier = modifier, properties = properties) {
        LedgerDialogSurface(
            onBack = onDismissRequest,
            backEnabled = properties.dismissOnBackPress,
            modifier = Modifier.sizeIn(minWidth = 280.dp, maxWidth = 560.dp),
        ) {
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
                        CompositionLocalProvider(LocalContentColor provides Ledger.colors.secondary) {
                            ProvideTextStyle(Ledger.type.bodyDense) {
                                text?.let { Text(it) }
                                body?.invoke(this)
                            }
                        }
                    }
                }
                if (dismissButton != null || confirmButton != null) {
                    DialogActions(dismissButton, confirmButton, Modifier.padding(top = 16.dp))
                }
            }
        }
    }
}

/** Date picker colours: ink selection with on-ink figures, an ink ring on today, hairline dividers. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ledgerDatePickerColors(): DatePickerColors {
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

/** Time picker colours: raised dial and time fields, ink hand and selection, on-ink figures on ink. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ledgerTimePickerColors(): TimePickerColors {
    val c = Ledger.colors
    return TimePickerDefaults.colors(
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
    )
}

/**
 * The pickers set their numbers in Material's body and display roles. Inside this they come
 * out in Geist Mono like every other number, and the hour and minute fields one step below
 * the theme's 72sp display figure, so two digits stay clear of the fields' edges.
 */
@Composable
private fun PickerFigures(content: @Composable () -> Unit) {
    val base = MaterialTheme.typography
    MaterialTheme(
        colorScheme = MaterialTheme.colorScheme,
        shapes = MaterialTheme.shapes,
        typography =
            base.copy(
                bodyLarge = Ledger.type.body.copy(fontFamily = Ledger.type.rowValue.fontFamily),
                displayLarge = base.displayMedium,
            ),
        content = content,
    )
}

/** Material's clock time picker in the Ledger look, for a dialog that holds more than the time. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LedgerTimePicker(
    state: TimePickerState,
    modifier: Modifier = Modifier,
) {
    PickerFigures { TimePicker(state = state, modifier = modifier, colors = ledgerTimePickerColors()) }
}

/**
 * A time picked in a [LedgerAlertDialog]: the [LedgerTimePicker] under an optional [title],
 * Cancel and OK. [onConfirm] gets hour and minute, then the dialog asks to be dismissed.
 * [is24Hour] null follows the device setting.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LedgerTimePickerDialog(
    initialHour: Int,
    initialMinute: Int,
    onDismiss: () -> Unit,
    onConfirm: (hour: Int, minute: Int) -> Unit,
    title: String = stringResource(R.string.entry_edit_time_label),
    is24Hour: Boolean? = null,
) {
    val state =
        if (is24Hour != null) {
            rememberTimePickerState(initialHour = initialHour, initialMinute = initialMinute, is24Hour = is24Hour)
        } else {
            rememberTimePickerState(initialHour = initialHour, initialMinute = initialMinute)
        }
    LedgerAlertDialog(
        onDismissRequest = onDismiss,
        title = title,
        dismissButton = { DialogAction(stringResource(R.string.dialog_cancel), onDismiss, tone = DialogActionTone.Dismiss) },
        confirmButton = {
            DialogAction(stringResource(R.string.dialog_ok), {
                onConfirm(state.hour, state.minute)
                onDismiss()
            })
        },
    ) {
        Box(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { LedgerTimePicker(state) }
    }
}

/**
 * Material's date picker in a Ledger dialog, working in [LocalDate]s: [onConfirm] gets the
 * picked day (when one is picked), then the dialog asks to be dismissed. Built on the same
 * surface as [LedgerAlertDialog], at the width Material's date picker dialog has.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LedgerDatePickerDialog(
    initialDate: LocalDate?,
    onDismiss: () -> Unit,
    onConfirm: (LocalDate) -> Unit,
    yearRange: IntRange = DatePickerDefaults.YearRange,
    selectableDates: SelectableDates = DatePickerDefaults.AllDates,
) {
    val state =
        rememberDatePickerState(
            initialSelectedDateMillis = initialDate?.let { it.toEpochDays().toLong() * 86_400_000L },
            yearRange = yearRange,
            selectableDates = selectableDates,
        )
    val colors = ledgerDatePickerColors()
    BasicAlertDialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        LedgerDialogSurface(
            onBack = onDismiss,
            backEnabled = true,
            modifier = Modifier.requiredWidth(360.dp).heightIn(max = 568.dp),
        ) {
            Column(verticalArrangement = Arrangement.SpaceBetween) {
                Box(modifier = Modifier.weight(1f, fill = false)) {
                    PickerFigures { DatePicker(state = state, colors = colors) }
                }
                DialogActions(
                    dismissButton = {
                        DialogAction(stringResource(R.string.dialog_cancel), onDismiss, tone = DialogActionTone.Dismiss)
                    },
                    confirmButton = {
                        DialogAction(stringResource(R.string.dialog_ok), {
                            state.selectedDateMillis?.let { millis ->
                                onConfirm(Instant.fromEpochMilliseconds(millis).toLocalDateTime(TimeZone.UTC).date)
                            }
                            onDismiss()
                        })
                    },
                    modifier = Modifier.padding(start = 12.dp, end = 12.dp, bottom = 12.dp),
                )
            }
        }
    }
}
