package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.formatIsoDate
import com.bissbilanz.util.ScheduleFrequency
import com.bissbilanz.util.ScheduleRule
import com.bissbilanz.util.SupplementScheduleDraft

/** Keeps the schedule fields of the supplement sheet across a rotation or a process death. */
internal val SupplementScheduleDraftSaver =
    listSaver<SupplementScheduleDraft, Any>(
        save = {
            listOf(it.today, it.frequency.name, it.interval, it.weekdays.toList(), it.monthDays.toList(), it.startDay)
        },
        restore = { saved ->
            SupplementScheduleDraft(
                today = saved[0] as String,
                frequency = ScheduleFrequency.valueOf(saved[1] as String),
                interval = saved[2] as Int,
                weekdays = (saved[3] as List<*>).map { it as Int }.toSet(),
                monthDays = (saved[4] as List<*>).map { it as Int }.toSet(),
                startDay = saved[5] as String,
            )
        },
    )

private val FREQUENCIES = listOf(ScheduleFrequency.DAILY, ScheduleFrequency.WEEKLY, ScheduleFrequency.MONTHLY)

/** The weekday numbers of the server (Sunday 0) in the order the picker shows them: Monday first. */
private val WEEK_ORDER = listOf(1, 2, 3, 4, 5, 6, 0)

private const val DAYS_PER_ROW = 7
private const val LAST_NUMBERED_DAY = 31

/**
 * How often a supplement is due: Repeats is Days, Weeks or Months; Every counts them, Weeks
 * picks weekdays (Monday first), Months picks days of the month (and "Last day"), and an
 * interval above one counts from a Starting day. A last line says what the schedule reads as
 * and when it is next due. Daily and every other day stay two taps.
 */
@Composable
fun SupplementScheduleFields(
    draft: SupplementScheduleDraft,
    onChange: (SupplementScheduleDraft) -> Unit,
) {
    var pickingStart by remember { mutableStateOf(false) }

    Text(stringResource(R.string.supplement_schedule_repeats), style = Ledger.type.bodyDense, color = Ledger.colors.ink)
    Spacer(Modifier.height(8.dp))
    SegmentedRange(
        options =
            FREQUENCIES.map {
                when (it) {
                    ScheduleFrequency.DAILY -> stringResource(R.string.supplement_schedule_frequency_daily)
                    ScheduleFrequency.WEEKLY -> stringResource(R.string.supplement_schedule_frequency_weekly)
                    ScheduleFrequency.MONTHLY -> stringResource(R.string.supplement_schedule_frequency_monthly)
                }
            },
        selectedIndex = FREQUENCIES.indexOf(draft.frequency),
        onSelect = { onChange(draft.withFrequency(FREQUENCIES[it])) },
        modifier = Modifier.fillMaxWidth(),
        segmentWidth = null,
        numeric = false,
    )
    Spacer(Modifier.height(12.dp))
    HairlineRule()

    IntervalRow(draft, onChange)

    when (draft.frequency) {
        ScheduleFrequency.DAILY -> Unit
        ScheduleFrequency.WEEKLY -> WeekdayRows(draft, onChange)
        ScheduleFrequency.MONTHLY -> MonthDayRows(draft, onChange)
    }

    if (draft.needsStartDate) {
        PickerRow(
            label = stringResource(R.string.supplement_schedule_starting),
            value = formatIsoDate(draft.startDay),
            onClick = { pickingStart = true },
            supportingText = stringResource(R.string.supplement_schedule_start_hint),
        )
    }

    draft.rule?.let { rule ->
        Spacer(Modifier.height(10.dp))
        val next = draft.nextDueDay
        val today = ScheduleRule.parseDay(draft.today)
        val summary =
            if (next == null || today == null) {
                stringResource(R.string.supplement_schedule_no_next)
            } else {
                stringResource(R.string.supplement_schedule_next, scheduleDayText(next, today))
            }
        FormNote("${scheduleRuleLabel(rule)} · $summary")
    }

    if (pickingStart) {
        LedgerDatePickerDialog(
            initialDate = ScheduleRule.parseDay(draft.startDay),
            onDismiss = { pickingStart = false },
            onConfirm = {
                pickingStart = false
                onChange(draft.withStartDay(it.toString()))
            },
        )
    }
}

/** "Every [− 3 days +]": how many days, weeks or months make one cycle, typed or stepped. */
@Composable
private fun IntervalRow(
    draft: SupplementScheduleDraft,
    onChange: (SupplementScheduleDraft) -> Unit,
) {
    // What is typed while it is not a number yet (the field emptied to type a new one).
    var typed by remember(draft.frequency) { mutableStateOf<String?>(null) }
    val one = draft.interval == 1
    val unit =
        when (draft.frequency) {
            ScheduleFrequency.DAILY ->
                stringResource(if (one) R.string.supplement_schedule_unit_day else R.string.supplement_schedule_unit_days)

            ScheduleFrequency.WEEKLY ->
                stringResource(if (one) R.string.supplement_schedule_unit_week else R.string.supplement_schedule_unit_weeks)

            ScheduleFrequency.MONTHLY ->
                stringResource(if (one) R.string.supplement_schedule_unit_month else R.string.supplement_schedule_unit_months)
        }
    LedgerRow(
        label = stringResource(R.string.supplement_schedule_every),
        minHeight = Dimens.FieldHeight,
        trailing = {
            Stepper(
                value = typed ?: draft.interval.toString(),
                onValueChange = { text ->
                    val digits = text.filter { it in '0'..'9' }.take(3)
                    val amount = digits.toIntOrNull()
                    if (amount == null) {
                        typed = digits
                    } else {
                        typed = null
                        onChange(draft.withInterval(amount))
                    }
                },
                suffix = " $unit",
                onDecrement = {
                    typed = null
                    onChange(draft.withInterval(draft.interval - 1))
                },
                onIncrement = {
                    typed = null
                    onChange(draft.withInterval(draft.interval + 1))
                },
                decrementEnabled = draft.interval > 1,
                incrementEnabled = draft.interval < draft.frequency.maxInterval,
                decrementDescription = stringResource(R.string.log_food_less),
                incrementDescription = stringResource(R.string.log_food_more),
                valueMinWidth = 116.dp,
            )
        },
    )
}

/** Seven weekday segments, Monday first; the draft keeps the server's Sunday 0 to Saturday 6. */
@Composable
private fun WeekdayRows(
    draft: SupplementScheduleDraft,
    onChange: (SupplementScheduleDraft) -> Unit,
) {
    SettingSubheader(stringResource(R.string.supplement_edit_days))
    val names = weekdayLabels()
    LedgerWeekdayPicker(
        labels = WEEK_ORDER.map { names[it] },
        selected = draft.weekdays.map { ScheduleRule.mondayIndex(it) },
        onToggle = { onChange(draft.toggleWeekday(WEEK_ORDER[it])) },
        modifier = Modifier.padding(top = 4.dp, bottom = 12.dp),
    )
    if (draft.isMissingDays) {
        FormNote(stringResource(R.string.supplement_edit_days_required), isError = true, modifier = Modifier.padding(bottom = 12.dp))
    }
    HairlineRule()
}

/** 1 to 31 in rows of seven, "Last day" as a switch under them, and a note about short months. */
@Composable
private fun MonthDayRows(
    draft: SupplementScheduleDraft,
    onChange: (SupplementScheduleDraft) -> Unit,
) {
    SettingSubheader(stringResource(R.string.supplement_schedule_month_days))
    Column(
        modifier = Modifier.fillMaxWidth().padding(top = 4.dp, bottom = 8.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        for (first in 1..LAST_NUMBERED_DAY step DAYS_PER_ROW) {
            val last = minOf(first + DAYS_PER_ROW - 1, LAST_NUMBERED_DAY)
            val days = (first..last).toList()
            LedgerWeekdayPicker(
                labels = days.map { it.toString() },
                selected = draft.monthDays.filter { it in days }.map { it - first },
                onToggle = { onChange(draft.toggleMonthDay(days[it])) },
                modifier = Modifier.fillMaxWidth(days.size.toFloat() / DAYS_PER_ROW),
                numeric = true,
            )
        }
    }
    ToggleRow(
        label = stringResource(R.string.supplement_schedule_last_day),
        checked = ScheduleRule.LAST_DAY in draft.monthDays,
        onCheckedChange = { onChange(draft.toggleMonthDay(ScheduleRule.LAST_DAY)) },
    )
    if (draft.isMissingDays) {
        FormNote(stringResource(R.string.supplement_edit_days_required), isError = true, modifier = Modifier.padding(bottom = 12.dp))
    } else if (draft.hasShortMonthDay) {
        FormNote(stringResource(R.string.supplement_schedule_short_months), modifier = Modifier.padding(bottom = 12.dp))
    }
    HairlineRule()
}
