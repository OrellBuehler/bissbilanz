package com.bissbilanz.wear.screens

import android.content.Context
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.wear.compose.foundation.hierarchicalFocusGroup
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.rememberScalingLazyListState
import androidx.wear.compose.material.Text
import com.bissbilanz.wear.R
import com.bissbilanz.wear.WearSendResult
import com.bissbilanz.wear.WearSleepLogRequest
import com.bissbilanz.wear.WearState
import com.bissbilanz.wear.WearStateRepository
import com.bissbilanz.wear.ui.WearEyebrow
import com.bissbilanz.wear.ui.WearLedger
import com.bissbilanz.wear.ui.WearPrimaryChip
import com.bissbilanz.wear.ui.WearStatusLine
import com.bissbilanz.wear.ui.WearStepper
import com.bissbilanz.wear.ui.WearType
import com.bissbilanz.wear.wearString
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.util.UUID
import kotlin.math.roundToInt

/** Last night at a glance, plus a coarse hours/quality logger. */
@Composable
fun SleepScreen(
    state: WearState,
    context: Context,
) {
    val scope = rememberCoroutineScope()
    var outcome by remember { mutableStateOf<WearSendResult?>(null) }
    var sending by remember { mutableStateOf(false) }
    var hours by remember { mutableDoubleStateOf(8.0) }
    var quality by remember { mutableIntStateOf(7) }
    // Which value the crown steps; tapping the other one moves it there, the
    // way the Apple Watch's sleep logger moves Digital Crown focus.
    var crownField by remember { mutableStateOf(SleepField.HOURS) }

    val listState = rememberScalingLazyListState()
    // The crown steps a value, as on the Apple Watch, so the list leaves it alone.
    ScalingLazyColumn(state = listState, modifier = Modifier.fillMaxSize(), rotaryScrollableBehavior = null) {
        item { WearEyebrow(wearString(R.string.tab_sleep)) }

        item {
            val sleep = state.sleep
            Text(
                if (sleep == null) {
                    wearString(R.string.no_sleep)
                } else {
                    wearString(
                        R.string.sleep_summary,
                        formatHours(sleep.durationMinutes / 60.0),
                        sleep.quality.roundToInt().toString(),
                    )
                },
                style = WearType.body,
                color = if (sleep == null) WearLedger.secondary else WearLedger.ink,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth(),
            )
        }

        item { WearEyebrow(wearString(R.string.hours), modifier = Modifier.padding(top = 6.dp)) }

        item {
            SleepStepper(
                value = "${formatHours(hours)}h",
                crownActive = crownField == SleepField.HOURS,
                onSelect = { crownField = SleepField.HOURS },
                onStep = { steps -> hours = stepHours(hours, steps) },
            )
        }

        item { WearEyebrow(wearString(R.string.quality), modifier = Modifier.padding(top = 6.dp)) }

        item {
            SleepStepper(
                value = "$quality/10",
                crownActive = crownField == SleepField.QUALITY,
                onSelect = { crownField = SleepField.QUALITY },
                onStep = { steps -> quality = (quality + steps).coerceIn(1, 10) },
            )
        }

        item {
            WearPrimaryChip(
                label = wearString(if (sending) R.string.sending else R.string.log_sleep),
                onClick = {
                    // Held for the whole send: a second tap makes a second entry
                    // under its own request id, which nothing can deduplicate.
                    if (!sending) {
                        sending = true
                        scope.launch {
                            try {
                                outcome =
                                    WearStateRepository.logSleep(
                                        context,
                                        WearSleepLogRequest(
                                            durationMinutes = (hours * 60).roundToInt(),
                                            quality = quality.toDouble(),
                                            date = LocalDate.now().toString(),
                                            requestId = UUID.randomUUID().toString(),
                                        ),
                                    )
                            } finally {
                                sending = false
                            }
                        }
                    }
                },
                enabled = !sending,
                modifier = Modifier.padding(top = 4.dp),
            )
        }

        outcome?.let { result ->
            item { WearStatusLine(outcomeMessage(result), outcomeColor(result)) }
        }
    }
}

private enum class SleepField { HOURS, QUALITY }

/**
 * The Ledger stepper whose value the crown also steps while [crownActive], its outline ink
 * then. Only the active row's focus group is live, so the crown drives exactly one value;
 * tapping the other value, or its minus or plus, moves the crown there.
 */
@Composable
private fun SleepStepper(
    value: String,
    crownActive: Boolean,
    onSelect: () -> Unit,
    onStep: (Int) -> Unit,
) {
    WearStepper(
        value = value,
        onDecrement = {
            onSelect()
            onStep(-1)
        },
        onIncrement = {
            onSelect()
            onStep(1)
        },
        decrementDescription = wearString(R.string.decrease),
        incrementDescription = wearString(R.string.increase),
        active = crownActive,
        onValueClick = onSelect,
        modifier =
            Modifier
                .hierarchicalFocusGroup(active = crownActive)
                .rotaryStepper(onStep),
    )
}

/** [value] moved by [steps] half hours, kept within 0.5–24 h (the server caps a night at 1440 minutes). */
internal fun stepHours(
    value: Double,
    steps: Int,
): Double = (value + steps * 0.5).coerceIn(0.5, 24.0)

internal fun formatHours(value: Double): String {
    val rounded = (value * 10).roundToInt() / 10.0
    return if (rounded == rounded.roundToInt().toDouble()) rounded.roundToInt().toString() else rounded.toString()
}
