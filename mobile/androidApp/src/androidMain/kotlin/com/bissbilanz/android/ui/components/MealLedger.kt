package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.formatIsoTime
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.api.generated.model.PlannedMeal
import com.bissbilanz.model.Entry
import com.bissbilanz.util.formatAsInt
import com.bissbilanz.util.resolvedCalories
import com.bissbilanz.util.resolvedName
import kotlinx.datetime.TimeZone

/**
 * One meal of a day as a ledger: the meal name and its kcal total over a rule (with an
 * accent "+" that logs to this meal), then one 40dp row per entry with its servings suffix
 * ("1.2×"), the time it was eaten and its calories. A meal with nothing logged is just its header.
 * Planned meals not eaten yet follow the entries in grey.
 */
@Composable
fun MealLedger(
    mealType: String,
    entries: List<Entry>,
    onEntryClick: (Entry) -> Unit,
    onAddClick: () -> Unit,
    modifier: Modifier = Modifier,
    planned: List<PlannedMeal> = emptyList(),
    onPlannedClick: (PlannedMeal) -> Unit = {},
    onPlannedLog: (PlannedMeal) -> Unit = {},
) {
    val name = mealTypeDisplayName(mealType)
    Column(modifier = modifier.fillMaxWidth()) {
        val total = entries.sumOf { it.resolvedCalories() }
        val add: @Composable () -> Unit = {
            PlannedStatus(planned)
            SectionIconAction(
                Icons.Default.Add,
                stringResource(R.string.dashboard_add_to_meal, name),
                onAddClick,
                tint = Ledger.colors.accent,
            )
        }
        if (entries.isEmpty()) {
            SectionHeader(title = name) { add() }
        } else {
            SectionHeader(title = name, value = total.formatAsInt()) { add() }
        }
        entries.forEachIndexed { index, entry ->
            // Keyed so a delete or an insert moves each row's remembered state with
            // it instead of leaving it behind in a slot the next entry now occupies.
            key(entry.id) {
                EntryRow(
                    entry = entry,
                    suffix = entry.servings.takeIf { it != 1.0 }?.let { "${formatServings(it)}×" },
                    onClick = { onEntryClick(entry) },
                    divider = index != entries.lastIndex || planned.isNotEmpty(),
                )
            }
        }
        planned.forEachIndexed { index, meal ->
            key(meal.id) {
                PlannedRow(meal, { onPlannedClick(meal) }, { onPlannedLog(meal) }, divider = index != planned.lastIndex)
            }
        }
    }
}

@Composable
fun EntryRow(
    entry: Entry,
    suffix: String?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    divider: Boolean = true,
) {
    val timeZone = TimeZone.currentSystemDefault()
    val time = remember(entry.eatenAt, entry.createdAt, entry.date, timeZone) { entry.eatenTime(timeZone) }
    val timeDescription = time?.let { stringResource(R.string.entry_eaten_at, it) }
    val style = Ledger.type.rowValue
    val timeWidth = rememberTextWidth(TIME_SAMPLE, style)
    val caloriesWidth = rememberTextWidth(CALORIES_SAMPLE, style)
    LedgerRow(
        label = entry.resolvedName(),
        suffix = suffix,
        onClick = onClick,
        divider = divider,
        modifier = modifier,
        trailing = {
            Box(modifier = Modifier.widthIn(min = timeWidth)) {
                if (time != null && timeDescription != null) {
                    Text(
                        time,
                        style = style,
                        color = Ledger.colors.secondary,
                        maxLines = 1,
                        modifier = Modifier.semantics { contentDescription = timeDescription },
                    )
                }
            }
            Text(
                entry.resolvedCalories().formatAsInt(),
                style = style,
                color = Ledger.colors.secondary,
                maxLines = 1,
                textAlign = TextAlign.End,
                modifier = Modifier.widthIn(min = caloriesWidth),
            )
        },
    )
}

internal fun Entry.eatenTime(timeZone: TimeZone = TimeZone.currentSystemDefault()): String? =
    (eatenAt ?: createdAt)?.let { formatIsoTime(it, timeZone, onDay = date) }

@Composable
private fun rememberTextWidth(
    sample: String,
    style: TextStyle,
): Dp {
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    return remember(sample, style, density) {
        with(density) {
            measurer
                .measure(sample, style)
                .size.width
                .toDp()
        }
    }
}

private const val TIME_SAMPLE = "00:00"
private const val CALORIES_SAMPLE = "00000"

/** Servings as a short number ("1.5", "0.25"), in the UI locale. */
private fun formatServings(servings: Double): String = formatLocalizedNumber(servings, 2)
