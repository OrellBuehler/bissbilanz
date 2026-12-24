package com.bissbilanz.android.ui.components.training

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.ChoiceRow
import com.bissbilanz.android.ui.components.DialogAction
import com.bissbilanz.android.ui.components.DialogActionTone
import com.bissbilanz.android.ui.components.FormNote
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.HeaderIconAction
import com.bissbilanz.android.ui.components.LedgerAlertDialog
import com.bissbilanz.android.ui.components.LedgerBottomSheet
import com.bissbilanz.android.ui.components.LedgerDatePickerDialog
import com.bissbilanz.android.ui.components.LedgerSheetContent
import com.bissbilanz.android.ui.components.LedgerTimePickerDialog
import com.bissbilanz.android.ui.components.PickerRow
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.SegmentedRange
import com.bissbilanz.android.ui.components.SettingNavRow
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.dayLabel
import com.bissbilanz.api.generated.model.TrainingSession
import com.bissbilanz.training.CardioEntry
import com.bissbilanz.training.Intensity
import com.bissbilanz.training.TrainingLibrary
import com.bissbilanz.training.durationMinutes
import com.bissbilanz.training.intensityOfRating
import com.bissbilanz.training.isoInstant
import com.bissbilanz.training.toSession
import kotlinx.datetime.LocalDate
import kotlinx.datetime.LocalTime
import kotlinx.datetime.TimeZone
import kotlinx.datetime.atTime
import kotlinx.datetime.toInstant
import kotlinx.datetime.toLocalDateTime
import kotlinx.datetime.todayIn
import java.util.UUID
import kotlin.math.roundToInt
import kotlin.time.Clock
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Instant

private const val OTHER_ACTIVITY = "other"
private const val DEFAULT_ACTIVITY = "running"

internal fun LocalTime.clock(): String = "${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}"

internal fun localTimeOf(iso: String): LocalTime = Instant.parse(iso).toLocalDateTime(TimeZone.currentSystemDefault()).time

/**
 * A run or a ride logged by hand, or [session] changed. A new one starts with the activity and
 * the minutes of [last] and ended just now, so the usual run needs one more tap.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CardioSheet(
    library: TrainingLibrary,
    session: TrainingSession?,
    last: TrainingSession?,
    bodyWeightOn: suspend (String) -> Double?,
    onSave: (TrainingSession) -> Unit,
    onDelete: (() -> Unit)?,
    onLogWeight: () -> Unit,
    onDismiss: () -> Unit,
) {
    val catalog = library.catalog
    val zone = TimeZone.currentSystemDefault()
    val today = Clock.System.todayIn(zone)
    val from = session ?: last
    var activity by rememberSaveable { mutableStateOf(from?.doc?.activity ?: DEFAULT_ACTIVITY) }
    var minutes by rememberSaveable { mutableStateOf(from?.durationMinutes) }
    var km by rememberSaveable { mutableStateOf(session?.doc?.distanceM?.let { it / 1000 }) }
    var effort by rememberSaveable { mutableStateOf(session?.doc?.workoutEffort?.let { intensityOfRating(it, catalog.rules) }) }
    var day by rememberSaveable { mutableStateOf(session?.date ?: today.toString()) }

    // Empty until chosen: the workout then ended just now, or was at noon of another day.
    var time by rememberSaveable { mutableStateOf(session?.let { localTimeOf(it.startedAt).clock() }) }
    var minutesMissing by rememberSaveable { mutableStateOf(false) }
    var pickingDay by remember { mutableStateOf(false) }
    var pickingTime by remember { mutableStateOf(false) }
    var deleting by remember { mutableStateOf(false) }

    val date = LocalDate.parse(day)
    val weight by produceState<Double?>(null, day) {
        value = session?.takeIf { it.date == day }?.doc?.bodyWeightKg ?: bodyWeightOn(day)
    }
    val duration = minutes?.takeIf { it > 0 }
    val chosenTime = time
    val startedAt =
        when {
            // Untouched, it keeps its seconds.
            session != null && day == session.date && chosenTime == localTimeOf(session.startedAt).clock() ->
                Instant.parse(session.startedAt)
            chosenTime != null -> date.atTime(LocalTime.parse(chosenTime)).toInstant(zone)
            date == today -> Clock.System.now() - (duration ?: 0).minutes
            else -> date.atTime(12, 0).toInstant(zone)
        }
    val hasDistance = catalog.activityById[activity]?.distance ?: false

    fun entry(duration: Int): TrainingSession {
        val picked = effort
        val stored = session?.doc?.workoutEffort
        val rating =
            when {
                picked == null -> null
                // The exact rating stays while the same button is chosen.
                stored != null && intensityOfRating(stored, catalog.rules) == picked -> stored
                else -> catalog.rules.cardio.ratings[picked]
            }
        return CardioEntry(
            id = session?.id ?: UUID.randomUUID().toString(),
            activity = activity,
            // Ended just now, it may have started before midnight.
            date = if (chosenTime == null && date == today) startedAt.toLocalDateTime(zone).date.toString() else day,
            startedAt = isoInstant(startedAt.toEpochMilliseconds()),
            minutes = duration,
            distanceM = km?.takeIf { hasDistance && it > 0 }?.let { (it * 1000).roundToInt().toDouble() },
            workoutEffort = rating,
            bodyWeightKg = weight,
            notes = session?.doc?.notes,
        ).toSession(catalog, session)
    }
    val kcal =
        remember(activity, duration, km, effort, day, weight, library) {
            duration?.let { entry(it).netKcal }
        }

    LedgerBottomSheet(onDismissRequest = onDismiss) {
        LedgerSheetContent(
            title = stringResource(if (session == null) R.string.training_log_cardio else R.string.training_cardio_edit),
            onClose = onDismiss,
            actions = {
                if (onDelete != null) {
                    HeaderIconAction(Icons.Outlined.Delete, stringResource(R.string.training_delete), { deleting = true })
                }
            },
            bottomBar = {
                PrimaryButton(
                    stringResource(if (session == null) R.string.training_log else R.string.training_save),
                    {
                        minutesMissing = duration == null
                        duration?.let { onSave(entry(it)) }
                    },
                    Modifier.weight(1f),
                    large = true,
                )
            },
        ) {
            val activities =
                remember(library) {
                    library.activities
                        .map { it.info.name to it.info.id }
                        .sortedWith(compareBy<Pair<String, String>> { it.second == OTHER_ACTIVITY }.thenBy { it.first.lowercase() })
                }
            ChoiceRow(
                label = stringResource(R.string.training_activity),
                selectedLabel = library.nameOf(activity, activity),
                options = activities,
                onSelect = { activity = it },
                selected = activity,
            )
            NumberRow(
                label = stringResource(R.string.training_time),
                value = minutes?.toDouble(),
                onValue = {
                    minutes = it?.roundToInt()
                    minutesMissing = false
                },
                suffix = stringResource(R.string.training_minutes_unit),
                note = if (minutesMissing) stringResource(R.string.training_minutes_missing) else null,
                isError = minutesMissing,
            )
            if (hasDistance) {
                NumberRow(
                    label = stringResource(R.string.training_distance),
                    value = km,
                    onValue = { km = it },
                    suffix = "km",
                    largest = LONGEST_KM,
                )
            }
            EffortButtons(effort) { effort = it }
            PickerRow(label = stringResource(R.string.training_date), value = dayLabel(date), onClick = { pickingDay = true })
            PickerRow(
                label = stringResource(R.string.training_started_at),
                value = startedAt.toLocalDateTime(zone).time.clock(),
                onClick = { pickingTime = true },
            )
            if (kcal != null) {
                FormNote(stringResource(R.string.training_about_kcal, kcal.toString()), Modifier.padding(top = 12.dp))
            } else if (duration != null && weight == null) {
                SettingNavRow(stringResource(R.string.training_no_body_weight), onLogWeight, divider = false)
            }
        }
    }

    if (pickingDay) {
        LedgerDatePickerDialog(
            initialDate = date,
            onDismiss = { pickingDay = false },
            onConfirm = {
                pickingDay = false
                day = it.toString()
            },
        )
    }
    if (pickingTime) {
        val shown = startedAt.toLocalDateTime(zone).time
        LedgerTimePickerDialog(
            initialHour = shown.hour,
            initialMinute = shown.minute,
            onDismiss = { pickingTime = false },
            onConfirm = { hour, minute ->
                pickingTime = false
                time = LocalTime(hour, minute).clock()
            },
            title = stringResource(R.string.training_started_at),
        )
    }
    if (deleting && onDelete != null) DeleteWorkoutDialog(onDelete = onDelete, onDismiss = { deleting = false })
}

/** Easy, moderate or hard, each with the talk test that tells them apart; a second tap clears it. */
@Composable
private fun EffortButtons(
    effort: String?,
    onChange: (String?) -> Unit,
) {
    val labels =
        listOf(
            stringResource(R.string.training_easy) to stringResource(R.string.training_easy_hint),
            stringResource(R.string.training_moderate) to stringResource(R.string.training_moderate_hint),
            stringResource(R.string.training_hard) to stringResource(R.string.training_hard_hint),
        )
    val picked = Intensity.ALL.indexOf(effort)
    Column {
        Column(modifier = Modifier.padding(vertical = 14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(stringResource(R.string.training_effort), style = Ledger.type.bodyDense, color = Ledger.colors.ink)
            SegmentedRange(
                options = labels.map { it.first },
                selectedIndex = picked,
                onSelect = { onChange(if (it == picked) null else Intensity.ALL[it]) },
                segmentWidth = null,
                descriptions = labels.map { (label, hint) -> "$label: $hint" },
                numeric = false,
                modifier = Modifier.fillMaxWidth().height(Dimens.TouchTarget),
            )
            FormNote(labels.getOrNull(picked)?.second ?: stringResource(R.string.training_effort_hint))
        }
        HairlineRule()
    }
}

@Composable
internal fun DeleteWorkoutDialog(
    onDelete: () -> Unit,
    onDismiss: () -> Unit,
) {
    LedgerAlertDialog(
        onDismissRequest = onDismiss,
        title = stringResource(R.string.training_delete),
        text = stringResource(R.string.training_delete_description),
        dismissButton = { DialogAction(stringResource(R.string.dialog_cancel), onDismiss, tone = DialogActionTone.Dismiss) },
        confirmButton = { DialogAction(stringResource(R.string.action_delete), onDelete, tone = DialogActionTone.Destructive) },
    )
}
