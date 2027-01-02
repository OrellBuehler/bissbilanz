package com.bissbilanz.android.ui.components.training

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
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
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.ExpandedBlock
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.LedgerBar
import com.bissbilanz.android.ui.components.LedgerDetailRow
import com.bissbilanz.android.ui.components.NumberFieldRow
import com.bissbilanz.android.ui.components.SegmentedRange
import com.bissbilanz.android.ui.components.TertiaryButton
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.api.generated.model.TrainingSet
import com.bissbilanz.training.EFFORT_CHOICES
import com.bissbilanz.training.EffortScale
import com.bissbilanz.training.ItemMode
import com.bissbilanz.training.SetField
import com.bissbilanz.training.SetKind
import com.bissbilanz.training.SetStatus
import com.bissbilanz.training.effortLabel
import com.bissbilanz.util.toLocalizedDoubleOrNull
import kotlin.math.floor
import kotlin.math.roundToInt

private val StepButtonSize = 52.dp
private const val MAX_DECIMALS = 2

/** More than any set, hold or run has; the server refuses a workout with much larger numbers. */
private const val LARGEST_NUMBER = 2000.0
internal const val LONGEST_KM = 1000.0

private fun parseNumber(text: String): Double? = text.replace('−', '-').toLocalizedDoubleOrNull()?.takeIf { it.isFinite() }

/** What a number field reports while it is typed: null when it was emptied, nothing while no workout can have it. */
internal fun reportTyped(
    text: String,
    signed: Boolean,
    largest: Double = LARGEST_NUMBER,
    onValue: (Double?) -> Unit,
) {
    if (text.isBlank()) return onValue(null)
    val smallest = if (signed) -largest / 2 else 0.0
    parseNumber(text)?.takeIf { it in smallest..largest }?.let(onValue)
}

/** One figure of a set: minus, the number set large (tap to type), plus. */
@Composable
fun ValueStepper(
    label: String,
    value: Double?,
    step: Double,
    onStep: (Double) -> Unit,
    onType: (Double?) -> Unit,
    modifier: Modifier = Modifier,
    unit: String? = null,
    hint: String? = null,
    signed: Boolean = false,
    isError: Boolean = false,
    focusRequester: FocusRequester = remember { FocusRequester() },
) {
    val focusManager = LocalFocusManager.current
    val shown = value?.let { formatLocalizedNumber(it, MAX_DECIMALS) }.orEmpty()
    var typed by remember { mutableStateOf(TextFieldValue()) }
    var focused by remember { mutableStateOf(false) }
    LaunchedEffect(focused) {
        if (!focused) return@LaunchedEffect
        // One frame later than the tap, which would put the cursor over the selection.
        withFrameNanos { }
        typed = typed.copy(selection = TextRange(0, typed.text.length))
    }

    fun stepBy(delta: Double) {
        focusManager.clearFocus()
        onStep(delta)
    }

    Column(modifier = modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(top = 12.dp, bottom = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(
                label,
                style = Ledger.type.label,
                color = Ledger.colors.secondary,
                modifier = Modifier.weight(1f).clearAndSetSemantics { },
            )
            hint?.let { Text(it, style = Ledger.type.label, color = if (isError) Ledger.colors.destructive else Ledger.colors.secondary) }
        }
        Row(
            modifier = Modifier.fillMaxWidth().padding(bottom = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            StepButton(Icons.Default.Remove, "$label −", signed || (value != null && value > 0)) { stepBy(-step) }
            Row(modifier = Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally)) {
                BasicTextField(
                    value = if (focused) typed else TextFieldValue(shown),
                    onValueChange = {
                        val changed = it.text != typed.text
                        typed = it
                        if (changed) reportTyped(it.text, signed, onValue = onType)
                    },
                    textStyle = Ledger.type.figure.copy(color = Ledger.colors.ink, textAlign = TextAlign.Center),
                    singleLine = true,
                    cursorBrush = SolidColor(Ledger.colors.ink),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal, imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = { focusManager.clearFocus() }),
                    decorationBox = { field ->
                        Box(contentAlignment = Alignment.Center) {
                            if (shown.isEmpty() && !focused) {
                                Text(
                                    "–",
                                    style = Ledger.type.figure,
                                    color = if (isError) Ledger.colors.destructive else Ledger.colors.tertiary,
                                )
                            }
                            field()
                        }
                    },
                    modifier =
                        Modifier
                            .width(IntrinsicSize.Min)
                            .widthIn(min = 72.dp)
                            .alignByBaseline()
                            .focusRequester(focusRequester)
                            .onFocusChanged {
                                if (it.isFocused && !focused) typed = TextFieldValue(shown)
                                focused = it.isFocused
                            }.semantics { contentDescription = listOfNotNull(label, unit).joinToString(", ") },
                )
                unit?.let {
                    Text(it, style = Ledger.type.label, color = Ledger.colors.secondary, modifier = Modifier.alignByBaseline())
                }
            }
            StepButton(Icons.Default.Add, "$label +", true) { stepBy(step) }
        }
        HairlineRule()
    }
}

@Composable
private fun StepButton(
    icon: ImageVector,
    description: String,
    enabled: Boolean,
    onClick: () -> Unit,
) {
    val shape = RoundedCornerShape(Dimens.LargeRadius)
    Box(
        modifier =
            Modifier
                .size(StepButtonSize)
                .clip(shape)
                .border(Dimens.StrongRule, if (enabled) Ledger.colors.ink else Ledger.colors.hairline, shape)
                .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
                .semantics { contentDescription = description },
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            icon,
            contentDescription = null,
            tint = if (enabled) Ledger.colors.ink else Ledger.colors.tertiary,
            modifier = Modifier.size(24.dp),
        )
    }
}

/** One thin tick per set: done ink, the current one accent, open hairline. */
@Composable
fun SetTicks(
    sets: List<TrainingSet>,
    currentId: String?,
    modifier: Modifier = Modifier,
) {
    Row(modifier = modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        sets.forEach { set ->
            val color =
                when {
                    set.status == SetStatus.DONE -> Ledger.colors.ink
                    set.id == currentId -> Ledger.colors.accent
                    else -> Ledger.colors.hairline
                }
            Spacer(
                Modifier
                    .then(if (set.kind == SetKind.WARMUP) Modifier.width(24.dp) else Modifier.weight(1f))
                    .height(4.dp)
                    .background(color, RoundedCornerShape(Dimens.BarRadius)),
            )
        }
    }
}

/** "How many more reps were possible?" as six segments; a second tap takes the answer back. */
@Composable
fun EffortPicker(
    value: Double?,
    scale: EffortScale,
    onPick: (Double?) -> Unit,
    modifier: Modifier = Modifier,
    context: String? = null,
) {
    val question =
        stringResource(if (scale == EffortScale.RPE) R.string.training_rpe_question else R.string.training_reps_left_question)
    val picked = value?.let { EFFORT_CHOICES.indexOf(floor(it)) } ?: -1
    val fiveOrMore = stringResource(R.string.training_reps_left_five)
    Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Column {
            context?.let { Text(it, style = Ledger.type.label, color = Ledger.colors.ink) }
            Text(question, style = Ledger.type.label, color = Ledger.colors.secondary)
        }
        SegmentedRange(
            options =
                EFFORT_CHOICES.mapIndexed { index, choice ->
                    effortLabel(if (index == picked && value != null) value else choice, scale)
                },
            selectedIndex = picked,
            onSelect = { onPick(if (it == picked) null else EFFORT_CHOICES[it]) },
            segmentWidth = null,
            descriptions =
                EFFORT_CHOICES.map { choice ->
                    val label = if (scale == EffortScale.LEFT && choice == EFFORT_CHOICES.last()) fiveOrMore else effortLabel(choice, scale)
                    "$question $label"
                },
            modifier = Modifier.fillMaxWidth().height(Dimens.TouchTarget),
        )
    }
}

/** The running rest over the main button: a bar that empties, the time left, less, more, skip. */
@Composable
fun RestStrip(
    secondsLeft: Int,
    progress: Float,
    onExtend: (Int) -> Unit,
    onSkip: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        LedgerBar(progress = progress, color = Ledger.colors.ink)
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(stringResource(R.string.training_rest), style = Ledger.type.label, color = Ledger.colors.secondary)
            Text(
                clockText(secondsLeft),
                style = Ledger.type.value,
                color = Ledger.colors.ink,
                modifier = Modifier.padding(start = 8.dp).weight(1f),
            )
            RestAction("−15 s", stringResource(R.string.training_rest_less)) { onExtend(-15) }
            RestAction("+30 s", stringResource(R.string.training_rest_more)) { onExtend(30) }
            TextAction(stringResource(R.string.training_skip_rest), onSkip)
        }
    }
}

@Composable
private fun RestAction(
    text: String,
    description: String,
    onClick: () -> Unit,
) {
    Box(
        modifier =
            Modifier
                .heightIn(min = Dimens.TouchTarget)
                .widthIn(min = 52.dp)
                .clip(RoundedCornerShape(Dimens.ControlRadius))
                .clickable(role = Role.Button, onClick = onClick)
                .padding(horizontal = 6.dp)
                .clearAndSetSemantics { contentDescription = description },
        contentAlignment = Alignment.Center,
    ) {
        Text(text, style = Ledger.type.rowValueLarge, color = Ledger.colors.ink, maxLines = 1)
    }
}

@Composable
private fun TextAction(
    text: String,
    onClick: () -> Unit,
) {
    Box(
        modifier =
            Modifier
                .heightIn(min = Dimens.TouchTarget)
                .widthIn(max = 104.dp)
                .clip(RoundedCornerShape(Dimens.ControlRadius))
                .clickable(role = Role.Button, onClick = onClick)
                .padding(start = 8.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(text, style = Ledger.type.labelMedium, color = Ledger.colors.ink, maxLines = 2, textAlign = TextAlign.End)
    }
}

/**
 * One set as a ledger line; [open] unfolds its values, how hard it was and its [actions]
 * (skip, remove, not done) in the raised block.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SetRow(
    set: TrainingSet,
    label: String,
    mode: String,
    perSide: Boolean,
    extraWeight: Boolean,
    scale: EffortScale,
    open: Boolean,
    onToggle: (() -> Unit)?,
    onEdit: (SetField, Double?) -> Unit,
    onEffort: (Double?) -> Unit,
    modifier: Modifier = Modifier,
    current: Boolean = false,
    actions: @Composable () -> Unit,
) {
    val actual = set.actual
    val status =
        stringResource(
            when (set.status) {
                SetStatus.DONE -> R.string.training_status_done
                SetStatus.SKIPPED -> R.string.training_status_skipped
                else -> R.string.training_status_open
            },
        )
    Column(modifier = modifier.fillMaxWidth()) {
        LedgerDetailRow(
            title = label,
            subtitle = set.effort?.let { effortText(it, scale) },
            value =
                when {
                    set.status == SetStatus.SKIPPED -> status
                    actual != null && (actual.reps != null || actual.seconds != null) -> setText(mode, actual, extraWeight)
                    else -> "–"
                },
            valueColor = if (set.status == SetStatus.DONE) Ledger.colors.ink else Ledger.colors.secondary,
            titleStyle = if (current) Ledger.type.bodyDense.copy(fontWeight = FontWeight.SemiBold) else Ledger.type.bodyDense,
            onClick = onToggle,
            divider = !open,
            modifier = Modifier.semantics { stateDescription = status },
        )
        if (open) {
            ExpandedBlock(modifier = Modifier.padding(bottom = 8.dp)) {
                Column { SetFields(set, mode, perSide, extraWeight, onEdit) }
                if (mode == ItemMode.REPS && set.kind == SetKind.WORK && set.status == SetStatus.DONE) {
                    EffortPicker(value = set.effort, scale = scale, onPick = onEffort)
                }
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    actions()
                    TertiaryButton(stringResource(R.string.action_close), { onToggle?.invoke() }, color = Ledger.colors.secondary)
                }
            }
        }
    }
}

@Composable
private fun SetFields(
    set: TrainingSet,
    mode: String,
    perSide: Boolean,
    extraWeight: Boolean,
    onEdit: (SetField, Double?) -> Unit,
) {
    val actual = set.actual
    val seconds = stringResource(R.string.training_seconds_unit)

    fun whole(
        field: SetField,
        value: Double?,
        factor: Int = 1,
    ) {
        if (value != null) onEdit(field, (value * factor).roundToInt().toDouble())
    }
    if (mode != ItemMode.CARDIO) {
        NumberRow(
            label = stringResource(if (extraWeight) R.string.training_extra_weight else R.string.training_weight),
            value = actual?.kg,
            onValue = { onEdit(SetField.KG, it) },
            suffix = "kg",
            description = if (extraWeight) stringResource(R.string.training_extra_weight_hint) else null,
            signed = extraWeight,
        )
    }
    when (mode) {
        ItemMode.REPS ->
            NumberRow(
                label = stringResource(if (perSide) R.string.training_reps_per_side else R.string.training_reps_label),
                value = actual?.reps?.toDouble(),
                onValue = { whole(SetField.REPS, it) },
                divider = false,
            )
        ItemMode.SECONDS -> {
            val bothSides = perSide && set.status == SetStatus.DONE
            NumberRow(
                label = stringResource(if (perSide) R.string.training_left else R.string.training_time),
                value = actual?.seconds?.toDouble(),
                onValue = { whole(SetField.SECONDS, it) },
                suffix = seconds,
                divider = bothSides,
            )
            if (bothSides) {
                NumberRow(
                    label = stringResource(R.string.training_right),
                    value = actual?.secondsRight?.toDouble(),
                    onValue = { whole(SetField.SECONDS_RIGHT, it) },
                    suffix = seconds,
                    divider = false,
                )
            }
        }
        else -> {
            NumberRow(
                label = stringResource(R.string.training_time),
                value = actual?.seconds?.let { (it / 6.0).roundToInt() / 10.0 },
                onValue = { whole(SetField.SECONDS, it, 60) },
                suffix = stringResource(R.string.training_minutes_unit),
            )
            NumberRow(
                label = stringResource(R.string.training_distance),
                value = actual?.meters?.let { it / 1000 },
                onValue = { km -> onEdit(SetField.METERS, km?.let { (it * 1000).roundToInt().toDouble() }) },
                suffix = "km",
                largest = LONGEST_KM,
                divider = false,
            )
        }
    }
}

/** A [NumberFieldRow] on a stored number: it keeps what is typed while it has the focus and shows the value again after. */
@Composable
fun NumberRow(
    label: String,
    value: Double?,
    onValue: (Double?) -> Unit,
    modifier: Modifier = Modifier,
    suffix: String? = null,
    description: String? = null,
    note: String? = null,
    placeholder: String? = null,
    signed: Boolean = false,
    largest: Double = LARGEST_NUMBER,
    isError: Boolean = false,
    divider: Boolean = true,
) {
    var typed by remember { mutableStateOf<String?>(null) }
    val currentOnValue by rememberUpdatedState(onValue)
    NumberFieldRow(
        label = label,
        value = typed ?: value?.let { formatLocalizedNumber(it, MAX_DECIMALS) }.orEmpty(),
        onValueChange = {
            typed = it
            reportTyped(it, signed, largest, currentOnValue)
        },
        suffix = suffix,
        placeholder = placeholder,
        description = description,
        note = note,
        isError = isError,
        divider = divider,
        fieldModifier = Modifier.onFocusChanged { if (!it.isFocused) typed = null },
        modifier = modifier,
    )
}
