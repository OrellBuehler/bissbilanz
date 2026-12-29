package com.bissbilanz.android.ui.components.training

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.FormNote
import com.bissbilanz.android.ui.components.HeaderIconAction
import com.bissbilanz.android.ui.components.LedgerBottomSheet
import com.bissbilanz.android.ui.components.LedgerDatePickerDialog
import com.bissbilanz.android.ui.components.LedgerSheetContent
import com.bissbilanz.android.ui.components.LedgerTextArea
import com.bissbilanz.android.ui.components.LedgerTextField
import com.bissbilanz.android.ui.components.LedgerTimePickerDialog
import com.bissbilanz.android.ui.components.PickerRow
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.util.dayLabel
import com.bissbilanz.api.generated.model.TrainingSession
import com.bissbilanz.training.TrainingCatalog
import com.bissbilanz.training.isoInstant
import com.bissbilanz.training.pastWorkout
import com.bissbilanz.training.suggestedEnd
import com.bissbilanz.training.withResults
import kotlinx.datetime.DateTimeUnit
import kotlinx.datetime.LocalDate
import kotlinx.datetime.LocalTime
import kotlinx.datetime.TimeZone
import kotlinx.datetime.atTime
import kotlinx.datetime.plus
import kotlinx.datetime.toInstant
import kotlinx.datetime.toLocalDateTime
import kotlin.time.Clock
import kotlin.time.Duration.Companion.hours
import kotlin.time.Instant

private const val MAX_NAME = 100
private const val MAX_NOTES = 4000

/** An end before the start is on the next day; longer than this it is taken for a slip. */
private val LONGEST = 12.hours

/** What a workout entered afterwards starts with: the hour until now. */
private val USUAL = 1.hours
private const val DAY_SECONDS = 24 * 60 * 60

/** The times of a workout: untouched ones keep their seconds. Null when the end cannot be right. */
internal fun workoutTimes(
    session: TrainingSession,
    date: String,
    start: String,
    end: String,
    zone: TimeZone = TimeZone.currentSystemDefault(),
): Pair<String, String>? {
    val oldEnd = session.endedAt ?: session.suggestedEnd()
    val sameStart = date == session.date && start == localTimeOf(session.startedAt).clock()
    if (sameStart && end == localTimeOf(oldEnd).clock()) return session.startedAt to oldEnd
    val day = LocalDate.parse(date)
    val startTime = LocalTime.parse(start)
    val endTime = LocalTime.parse(end)
    val startedAt = if (sameStart) Instant.parse(session.startedAt) else day.atTime(startTime).toInstant(zone)
    val endDay = if (endTime < startTime) day.plus(1, DateTimeUnit.DAY) else day
    val endedAt = maxOf(startedAt, endDay.atTime(endTime).toInstant(zone))
    if (endedAt - startedAt > LONGEST) return null
    return isoInstant(startedAt.toEpochMilliseconds()) to isoInstant(endedAt.toEpochMilliseconds())
}

/** The end that keeps the length of the workout when its start moves. */
internal fun movedEnd(
    start: String,
    end: String,
    newStart: String,
): String {
    val length = LocalTime.parse(end).toSecondOfDay() - LocalTime.parse(start).toSecondOfDay()
    return LocalTime.fromSecondOfDay((LocalTime.parse(newStart).toSecondOfDay() + length).mod(DAY_SECONDS)).clock()
}

private fun workoutUntil(now: Instant): TrainingSession {
    val start = now - USUAL
    return pastWorkout(
        date = start.toLocalDateTime(TimeZone.currentSystemDefault()).date.toString(),
        startedAt = isoInstant(start.toEpochMilliseconds()),
        endedAt = isoInstant(now.toEpochMilliseconds()),
        bodyWeightKg = null,
    )
}

/**
 * Name, day, times and notes of a workout of the past, and the way to delete it. Without
 * [session] a new one is entered, which gets its exercises on its own screen afterwards.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WorkoutDetailsSheet(
    session: TrainingSession?,
    catalog: TrainingCatalog,
    onSave: (TrainingSession) -> Unit,
    onDelete: (() -> Unit)?,
    onDismiss: () -> Unit,
) {
    val openedAt = rememberSaveable { Clock.System.now().toEpochMilliseconds() }
    val workout = session ?: remember { workoutUntil(Instant.fromEpochMilliseconds(openedAt)) }
    var name by rememberSaveable { mutableStateOf(workout.doc.name.orEmpty()) }
    var notes by rememberSaveable { mutableStateOf(workout.doc.notes.orEmpty()) }
    var day by rememberSaveable { mutableStateOf(workout.date) }
    var start by rememberSaveable { mutableStateOf(localTimeOf(workout.startedAt).clock()) }
    var end by rememberSaveable { mutableStateOf(localTimeOf(workout.endedAt ?: workout.suggestedEnd()).clock()) }
    var pickingDay by remember { mutableStateOf(false) }
    var picking by remember { mutableStateOf<TimeField?>(null) }
    var deleting by remember { mutableStateOf(false) }
    val times = workoutTimes(workout, day, start, end)

    LedgerBottomSheet(onDismissRequest = onDismiss) {
        LedgerSheetContent(
            title = stringResource(if (session == null) R.string.training_enter_past else R.string.training_edit),
            onClose = onDismiss,
            actions = {
                if (onDelete != null) {
                    HeaderIconAction(Icons.Outlined.Delete, stringResource(R.string.training_delete), { deleting = true })
                }
            },
            bottomBar = {
                PrimaryButton(
                    stringResource(if (session == null) R.string.training_continue else R.string.training_save),
                    {
                        times?.let { (startedAt, endedAt) ->
                            onSave(
                                workout
                                    .copy(
                                        date = day,
                                        startedAt = startedAt,
                                        endedAt = endedAt,
                                        doc =
                                            workout.doc.copy(
                                                rev = workout.doc.rev + 1,
                                                name = name.trim().ifEmpty { null },
                                                notes = notes.trim().ifEmpty { null },
                                            ),
                                    ).withResults(catalog),
                            )
                        }
                    },
                    Modifier.weight(1f),
                    enabled = times != null,
                    large = true,
                )
            },
        ) {
            LedgerTextField(
                value = name,
                onValueChange = { name = it.take(MAX_NAME) },
                label = stringResource(R.string.training_name),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                modifier = Modifier.fillMaxWidth(),
            )
            Spacer(Modifier.height(8.dp))
            PickerRow(
                label = stringResource(R.string.training_date),
                value = dayLabel(LocalDate.parse(day)),
                onClick = { pickingDay = true },
            )
            PickerRow(label = stringResource(R.string.training_start_time), value = start, onClick = { picking = TimeField.START })
            PickerRow(label = stringResource(R.string.training_end_time), value = end, onClick = { picking = TimeField.END })
            if (times == null) {
                FormNote(stringResource(R.string.training_invalid_range), Modifier.padding(top = 8.dp), isError = true)
            }
            Spacer(Modifier.height(Dimens.CardGap))
            LedgerTextArea(
                value = notes,
                onValueChange = { notes = it.take(MAX_NOTES) },
                label = stringResource(R.string.training_notes),
                minLines = 2,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }

    if (pickingDay) {
        LedgerDatePickerDialog(
            initialDate = LocalDate.parse(day),
            onDismiss = { pickingDay = false },
            onConfirm = {
                pickingDay = false
                day = it.toString()
            },
        )
    }
    picking?.let { field ->
        val shown = LocalTime.parse(if (field == TimeField.START) start else end)
        LedgerTimePickerDialog(
            initialHour = shown.hour,
            initialMinute = shown.minute,
            onDismiss = { picking = null },
            onConfirm = { hour, minute ->
                picking = null
                val clock = LocalTime(hour, minute).clock()
                if (field == TimeField.END) {
                    end = clock
                } else {
                    if (session == null && times != null) end = movedEnd(start, end, clock)
                    start = clock
                }
            },
            title = stringResource(if (field == TimeField.START) R.string.training_start_time else R.string.training_end_time),
        )
    }
    if (deleting && onDelete != null) DeleteWorkoutDialog(onDelete = onDelete, onDismiss = { deleting = false })
}

private enum class TimeField { START, END }
