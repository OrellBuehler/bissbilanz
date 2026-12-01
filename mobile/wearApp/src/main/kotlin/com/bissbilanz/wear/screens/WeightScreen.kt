package com.bissbilanz.wear.screens

import android.content.Context
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.rememberScalingLazyListState
import androidx.wear.compose.material.Text
import com.bissbilanz.wear.R
import com.bissbilanz.wear.WearSendResult
import com.bissbilanz.wear.WearState
import com.bissbilanz.wear.WearStateRepository
import com.bissbilanz.wear.WearWeightLogRequest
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
import kotlin.math.abs
import kotlin.math.roundToInt

/** Latest weight as the page's figure, a 7-day delta, and a stepper to log today's. */
@Composable
fun WeightScreen(
    state: WearState,
    context: Context,
) {
    val scope = rememberCoroutineScope()
    var outcome by remember { mutableStateOf<WearSendResult?>(null) }
    var sending by remember { mutableStateOf(false) }
    // Seeded from the last known weight so a log is usually two taps away.
    var draft by remember(state.weight?.latestKg) { mutableDoubleStateOf(state.weight?.latestKg ?: 70.0) }

    val listState = rememberScalingLazyListState()
    // The crown steps the weight, as on the Apple Watch, so the list leaves it alone.
    ScalingLazyColumn(state = listState, modifier = Modifier.fillMaxSize(), rotaryScrollableBehavior = null) {
        item { WearEyebrow(wearString(R.string.tab_weight)) }

        item {
            val latest = state.weight?.latestKg
            Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
                if (latest == null) {
                    Text(wearString(R.string.no_weight), style = WearType.label, color = WearLedger.secondary, textAlign = TextAlign.Center)
                } else {
                    Row {
                        Text(formatKg(latest), style = WearType.figure, color = WearLedger.ink, modifier = Modifier.alignByBaseline())
                        Spacer(Modifier.width(4.dp))
                        Text(
                            wearString(R.string.unit_kg),
                            style = WearType.unit,
                            color = WearLedger.secondary,
                            modifier = Modifier.alignByBaseline(),
                        )
                    }
                }
                state.weight?.delta7dKg?.let { delta ->
                    Text(wearString(R.string.delta_7d, formatDelta(delta)), style = WearType.meta, color = WearLedger.secondary)
                }
            }
        }

        item {
            WearStepper(
                value = formatKg(draft),
                onDecrement = { draft = stepWeight(draft, -1) },
                onIncrement = { draft = stepWeight(draft, 1) },
                decrementDescription = wearString(R.string.decrease),
                incrementDescription = wearString(R.string.increase),
                modifier = Modifier.padding(top = 4.dp).rotaryStepper { steps -> draft = stepWeight(draft, steps) },
            )
        }

        item {
            WearPrimaryChip(
                label = wearString(if (sending) R.string.sending else R.string.log_weight),
                onClick = {
                    // Held for the whole send: a second tap makes a second entry
                    // under its own request id, which nothing can deduplicate.
                    if (!sending) {
                        sending = true
                        scope.launch {
                            try {
                                outcome =
                                    WearStateRepository.logWeight(
                                        context,
                                        WearWeightLogRequest(
                                            weightKg = (draft * 10).roundToInt() / 10.0,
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
            )
        }

        outcome?.let { result ->
            item { WearStatusLine(outcomeMessage(result), outcomeColor(result)) }
        }
    }
}

/** [value] moved by [steps] tenths of a kilo, snapped to a tenth so repeated steps don't drift. */
internal fun stepWeight(
    value: Double,
    steps: Int,
): Double = ((value * 10).roundToInt() + steps).coerceIn(200, 4000) / 10.0

internal fun formatKg(value: Double): String {
    val rounded = (value * 10).roundToInt() / 10.0
    return rounded.toString()
}

/** Always signed, so a gain and a loss are distinguishable at a glance. */
internal fun formatDelta(value: Double): String {
    val rounded = (abs(value) * 10).roundToInt() / 10.0
    return if (value < 0) "−$rounded" else "+$rounded"
}
