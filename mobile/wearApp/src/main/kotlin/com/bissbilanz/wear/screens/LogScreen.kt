package com.bissbilanz.wear.screens

import android.content.Context
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.wear.compose.foundation.lazy.ScalingLazyColumn
import androidx.wear.compose.foundation.lazy.items
import androidx.wear.compose.foundation.lazy.rememberScalingLazyListState
import androidx.wear.compose.material.Icon
import androidx.wear.compose.material.Text
import com.bissbilanz.wear.R
import com.bissbilanz.wear.WearFoodRef
import com.bissbilanz.wear.WearLogRequest
import com.bissbilanz.wear.WearSendResult
import com.bissbilanz.wear.WearState
import com.bissbilanz.wear.WearStateRepository
import com.bissbilanz.wear.defaultMeal
import com.bissbilanz.wear.mealName
import com.bissbilanz.wear.ui.WearEyebrow
import com.bissbilanz.wear.ui.WearLedger
import com.bissbilanz.wear.ui.WearLedgerRow
import com.bissbilanz.wear.ui.WearOutlinedIconButton
import com.bissbilanz.wear.ui.WearPrimaryChip
import com.bissbilanz.wear.ui.WearSecondaryChip
import com.bissbilanz.wear.ui.WearStatusLine
import com.bissbilanz.wear.ui.WearStepper
import com.bissbilanz.wear.ui.WearType
import com.bissbilanz.wear.wearString
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.util.UUID
import kotlin.math.roundToInt

private val DefaultMeals = listOf("Breakfast", "Lunch", "Dinner", "Snacks")

/**
 * Quick-log list: favorites then recents, tapping through to a meal/servings
 * step. The phone performs the actual write, so this only has to describe it.
 */
@Composable
fun LogScreen(
    state: WearState,
    context: Context,
) {
    var selected by remember { mutableStateOf<WearFoodRef?>(null) }
    val scope = rememberCoroutineScope()
    var outcome by remember { mutableStateOf<WearSendResult?>(null) }
    var pending by remember { mutableIntStateOf(0) }
    var sending by remember { mutableStateOf(false) }
    // Counted, not derived: offline a second log leaves both the state and the
    // outcome exactly as they were, and a banner keyed on those alone would go on
    // reading "1 waiting" while two writes sit on the watch.
    var sends by remember { mutableIntStateOf(0) }

    LaunchedEffect(state, outcome, sends) {
        pending = withContext(Dispatchers.IO) { WearStateRepository.pendingCount(context) }
    }

    val chosen = selected
    if (chosen != null) {
        LogDetailScreen(
            food = chosen,
            mealTypes = state.mealTypes,
            sending = sending,
            onCancel = { selected = null },
            onConfirm = { meal, servings ->
                // A send takes up to fifteen seconds. A second tap in that window
                // makes a second entry with its own request id, which nothing
                // downstream can recognise as a duplicate.
                if (!sending) {
                    sending = true
                    scope.launch {
                        try {
                            outcome =
                                WearStateRepository.logFood(
                                    context,
                                    WearLogRequest(
                                        foodId = chosen.id.takeUnless { chosen.isRecipe },
                                        recipeId = chosen.id.takeIf { chosen.isRecipe },
                                        mealType = meal,
                                        servings = servings,
                                        date = LocalDate.now().toString(),
                                        requestId = UUID.randomUUID().toString(),
                                        loggedAt = Instant.now().toString(),
                                    ),
                                )
                        } finally {
                            // The write is durable from the moment it is queued, so
                            // this runs even if the page was swiped away mid-send.
                            sending = false
                            sends += 1
                            selected = null
                        }
                    }
                }
            },
        )
        return
    }

    val listState = rememberScalingLazyListState()
    ScalingLazyColumn(
        state = listState,
        modifier = Modifier.fillMaxSize(),
    ) {
        outcome?.let { result ->
            item { WearStatusLine(outcomeMessage(result), outcomeColor(result)) }
        }

        // The user made these logs; saying nothing about writes still sitting on
        // the watch would leave them believing the phone already has them.
        if (pending > 0) {
            item { WearStatusLine(wearString(R.string.pending_writes, pending)) }
        }

        if (state.favorites.isEmpty() && state.recents.isEmpty()) {
            item {
                Text(
                    wearString(R.string.no_favorites),
                    style = WearType.label,
                    color = WearLedger.secondary,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth().padding(16.dp),
                )
            }
        }

        if (state.favorites.isNotEmpty()) {
            item { WearEyebrow(wearString(R.string.favorites), modifier = Modifier.padding(bottom = 4.dp)) }
            items(state.favorites) { food ->
                FoodRow(food) { selected = food }
            }
        }

        if (state.recents.isNotEmpty()) {
            item { WearEyebrow(wearString(R.string.recents), modifier = Modifier.padding(top = 10.dp, bottom = 4.dp)) }
            items(state.recents) { food ->
                FoodRow(food) { selected = food }
            }
        }
    }
}

/**
 * What actually happened to the write. A queued log is not a logged one, and
 * saying "Logged" for a send that never reached the phone is how a user ends up
 * eating twice against a number that never moved.
 */
@Composable
internal fun outcomeMessage(result: WearSendResult): String =
    when (result) {
        WearSendResult.SENT -> wearString(R.string.logged)
        WearSendResult.QUEUED -> wearString(R.string.queued_for_phone)
        WearSendResult.FAILED -> wearString(R.string.log_failed)
    }

/** Logged reads as done, a failure as an error, a queued write stays neutral. */
internal fun outcomeColor(result: WearSendResult): Color =
    when (result) {
        WearSendResult.SENT -> WearLedger.positive
        WearSendResult.QUEUED -> WearLedger.secondary
        WearSendResult.FAILED -> WearLedger.destructive
    }

/** A food as a ledger row: its name, and the calories of one serving in mono beneath. */
@Composable
private fun FoodRow(
    food: WearFoodRef,
    onClick: () -> Unit,
) {
    WearLedgerRow(
        label = food.name,
        secondaryLabel = wearString(R.string.kcal_value, food.calories.roundToInt()),
        onClick = onClick,
    )
}

@Composable
internal fun LogDetailScreen(
    food: WearFoodRef,
    mealTypes: List<String>,
    sending: Boolean,
    onCancel: () -> Unit,
    onConfirm: (String, Double) -> Unit,
) {
    val meals = mealTypes.ifEmpty { DefaultMeals }
    // Time of day picks the meal, as on the Apple Watch: at lunchtime the log is
    // one tap, and the picker is there for the times it guesses wrong.
    var meal by remember(meals) { mutableStateOf(defaultMeal(meals, LocalTime.now().hour)) }
    var servings by remember { mutableDoubleStateOf(1.0) }
    var pickingMeal by remember { mutableStateOf(false) }

    if (pickingMeal) {
        MealPicker(
            meals = meals,
            selected = meal,
            onPick = {
                meal = it
                pickingMeal = false
            },
        )
        return
    }

    val listState = rememberScalingLazyListState()
    // The crown steps the servings, as on the Apple Watch, so the list leaves it alone.
    ScalingLazyColumn(state = listState, modifier = Modifier.fillMaxSize(), rotaryScrollableBehavior = null) {
        item {
            Text(
                food.name,
                style = WearType.title,
                color = WearLedger.ink,
                textAlign = TextAlign.Center,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.fillMaxWidth().padding(bottom = 4.dp),
            )
        }

        item {
            WearSecondaryChip(
                label = wearString(R.string.meal),
                secondaryLabel = mealName(meal),
                onClick = { pickingMeal = true },
            )
        }

        item { WearEyebrow(wearString(R.string.servings), modifier = Modifier.padding(top = 6.dp)) }

        item {
            WearStepper(
                value = formatServings(servings),
                onDecrement = { servings = stepServings(servings, -1) },
                onIncrement = { servings = stepServings(servings, 1) },
                decrementDescription = wearString(R.string.decrease),
                incrementDescription = wearString(R.string.increase),
                modifier = Modifier.rotaryStepper { steps -> servings = stepServings(servings, steps) },
            )
        }

        item {
            WearPrimaryChip(
                label = wearString(if (sending) R.string.sending else R.string.log),
                onClick = { onConfirm(meal, servings) },
                enabled = !sending,
            )
        }

        item {
            Box(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                WearOutlinedIconButton(R.drawable.ic_wear_close, wearString(R.string.cancel), onCancel)
            }
        }
    }
}

/** Every meal the phone knows about, the current one marked — a list beats cycling a chip. */
@Composable
internal fun MealPicker(
    meals: List<String>,
    selected: String,
    onPick: (String) -> Unit,
) {
    val listState = rememberScalingLazyListState()
    ScalingLazyColumn(state = listState, modifier = Modifier.fillMaxSize()) {
        item { WearEyebrow(wearString(R.string.meal), modifier = Modifier.padding(bottom = 4.dp)) }
        items(meals) { candidate ->
            val current = candidate.equals(selected, ignoreCase = true)
            WearLedgerRow(
                label = mealName(candidate),
                onClick = { onPick(candidate) },
                trailing =
                    if (current) {
                        {
                            Icon(
                                painterResource(R.drawable.ic_wear_check),
                                contentDescription = null,
                                tint = WearLedger.accent,
                                modifier = Modifier.size(20.dp),
                            )
                        }
                    } else {
                        null
                    },
            )
        }
    }
}

/** [value] moved by [steps] half servings, kept within the 0.5–20 the Apple Watch allows. */
internal fun stepServings(
    value: Double,
    steps: Int,
): Double = (value + steps * 0.5).coerceIn(0.5, 20.0)

/** Drops the decimal for whole servings so "1" doesn't read as "1.0" on a small screen. */
internal fun formatServings(value: Double): String =
    if (value == value.roundToInt().toDouble()) {
        value.roundToInt().toString()
    } else {
        value.toString()
    }
