package com.bissbilanz.training

import com.bissbilanz.analytics.jsRound
import com.bissbilanz.api.generated.model.TrainingItem
import com.bissbilanz.api.generated.model.TrainingSessionDoc
import com.bissbilanz.api.generated.model.TrainingSet
import com.bissbilanz.api.generated.model.TrainingSetActual
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.round

/**
 * The running workout as a pure function: [applyEvent]. Every tap goes through it on every
 * platform and is pinned by `tests/fixtures/shared/workout-session.json` (web
 * `$lib/training/workout-session.ts`, Swift `Shared/WorkoutSession.swift`). Times are
 * instants, never counters, so a killed app loses nothing. While a set is open, `actual`
 * holds the values shown for it; finishing drops the ones never done.
 */
@Serializable
data class WorkoutState(
    val id: String,
    /** The local day the workout started on. */
    val date: String,
    val startedAt: String,
    val endedAt: String? = null,
    val doc: TrainingSessionDoc,
    /** Chosen to come next; forgotten once one of its sets is closed. */
    val pickedItemId: String? = null,
    /** Where the last set was closed. */
    val lastItemId: String? = null,
    val rest: WorkoutRest? = null,
    val hold: WorkoutHold? = null,
    /** The left side of a one-sided hold that waits for its right side. */
    val leftDone: LeftDone? = null,
    /** The set whose "reps left" question is open. */
    val effortAskedFor: String? = null,
    /** Sets whose weight the user chose, which a change further up leaves alone. */
    val touchedSetIds: List<String> = emptyList(),
)

@Serializable
data class WorkoutRest(
    val setId: String,
    val startedAt: String,
    val endsAt: String,
)

@Serializable
data class WorkoutHold(
    val setId: String,
    val side: HoldSide? = null,
    val startedAt: String,
    /** null counts up. */
    val endsAt: String? = null,
)

@Serializable
enum class HoldSide {
    @SerialName("left")
    LEFT,

    @SerialName("right")
    RIGHT,
}

@Serializable
data class LeftDone(
    val setId: String,
    val seconds: Int,
)

enum class WorkoutPhase { HOLDING, RESTING, READY, COMPLETE, ENDED }

enum class SetField { KG, REPS, SECONDS, SECONDS_RIGHT, METERS }

sealed interface WorkoutEvent {
    data class Done(
        val setId: String,
        /** The exercise needs a weight, so a set without one is refused. */
        val needsWeight: Boolean = false,
        val effortPrompt: EffortPrompt = EffortPrompt.LAST,
        /** From a button outside the app, guarded against double taps. */
        val remote: Boolean = false,
    ) : WorkoutEvent

    data class Adjust(
        val setId: String,
        val field: SetField,
        val delta: Double,
        val signed: Boolean = false,
    ) : WorkoutEvent

    data class Edit(
        val setId: String,
        val values: Map<SetField, Double?>,
    ) : WorkoutEvent

    data class SkipSet(
        val setId: String,
    ) : WorkoutEvent

    data class SkipItem(
        val itemId: String,
    ) : WorkoutEvent

    data class Undo(
        val setId: String,
    ) : WorkoutEvent

    data class AddSet(
        val itemId: String,
        val setId: String,
        val kind: String? = null,
    ) : WorkoutEvent

    data class RemoveSet(
        val setId: String,
    ) : WorkoutEvent

    data class AddItem(
        val item: TrainingItem,
    ) : WorkoutEvent

    data class RemoveItem(
        val itemId: String,
    ) : WorkoutEvent

    data class MoveItem(
        val itemId: String,
        val toIndex: Int,
    ) : WorkoutEvent

    data class SwapItem(
        val itemId: String,
        val item: TrainingItem,
    ) : WorkoutEvent

    data class SetGroup(
        val itemId: String,
        val group: String?,
    ) : WorkoutEvent

    data class SetRest(
        val itemId: String,
        val restSec: Int,
    ) : WorkoutEvent

    data class SetNote(
        val itemId: String,
        val note: String?,
    ) : WorkoutEvent

    data class SetWeightStep(
        val itemId: String,
        val weightStepKg: Double?,
    ) : WorkoutEvent

    data class Pick(
        val itemId: String,
    ) : WorkoutEvent

    data class ExtendRest(
        val seconds: Int,
    ) : WorkoutEvent

    data object SkipRest : WorkoutEvent

    data class StartHold(
        val setId: String,
    ) : WorkoutEvent

    data object StopHold : WorkoutEvent

    data class Effort(
        val setId: String,
        val value: Double?,
    ) : WorkoutEvent

    data class Finish(
        val at: String? = null,
    ) : WorkoutEvent
}

const val WARMUP_REST_MAX_SEC = 60
private const val REMOTE_GUARD_MS = 2000L
private const val SECOND_MS = 1000L
private const val MAX_EFFORT = 5.0

private val TrainingSet.isOpen get() = status == SetStatus.OPEN
private val TrainingItem.hasOpen get() = sets.any { it.isOpen }
private val TrainingItem.closedWorkSets get() = sets.count { it.kind == SetKind.WORK && !it.isOpen }

fun WorkoutState.findSet(setId: String): Pair<TrainingItem, TrainingSet>? =
    doc.items.firstNotNullOfOrNull { item -> item.sets.firstOrNull { it.id == setId }?.let { item to it } }

private fun WorkoutState.findItem(itemId: String?) = doc.items.firstOrNull { it.id == itemId }

private fun WorkoutState.groupOf(item: TrainingItem) = if (item.group == null) listOf(item) else doc.items.filter { it.group == item.group }

/** Warm-ups first, then the exercise with the fewest closed work sets, first in order. */
private fun openSetIn(items: List<TrainingItem>): String? {
    items.forEach { item -> item.sets.firstOrNull { it.isOpen && it.kind == SetKind.WARMUP }?.let { return it.id } }
    return items
        .filter { it.hasOpen }
        .minByOrNull { it.closedWorkSets }
        ?.sets
        ?.first { it.isOpen }
        ?.id
}

fun WorkoutState.nextSetId(): String? {
    val items = doc.items
    findItem(pickedItemId)?.takeIf { it.hasOpen }?.let { return openSetIn(listOf(it)) }
    val lastIndex = items.indexOfFirst { it.id == lastItemId }
    if (lastIndex >= 0) openSetIn(groupOf(items[lastIndex]))?.let { return it }
    val following = items.drop(lastIndex + 1).firstOrNull { it.hasOpen } ?: items.firstOrNull { it.hasOpen }
    return following?.let { openSetIn(groupOf(it)) }
}

fun WorkoutState.phaseAt(now: Long): WorkoutPhase {
    if (endedAt != null) return WorkoutPhase.ENDED
    if (hold != null && (hold.endsAt == null || instantMillis(hold.endsAt) > now)) return WorkoutPhase.HOLDING
    val open = doc.items.any { it.hasOpen }
    if (open && rest != null && instantMillis(rest.endsAt) > now) return WorkoutPhase.RESTING
    return if (open) WorkoutPhase.READY else WorkoutPhase.COMPLETE
}

/** Rest after [set] of [item] was closed, 0 for none. */
private fun WorkoutState.restAfter(
    item: TrainingItem,
    set: TrainingSet,
): Int {
    if (doc.items.none { it.hasOpen }) return 0
    if (set.kind == SetKind.WARMUP) return min(WARMUP_REST_MAX_SEC, item.restSec)
    val group = groupOf(item)
    val closed = item.closedWorkSets
    val roundIsOpen =
        group.any { other -> other.closedWorkSets < closed && other.sets.any { it.isOpen && it.kind == SetKind.WORK } }
    return if (roundIsOpen) 0 else group.maxOf { it.restSec }
}

private fun WorkoutState.withItems(items: List<TrainingItem>) = copy(doc = doc.copy(items = items, rev = doc.rev + 1))

private fun WorkoutState.bump() = withItems(doc.items)

private fun WorkoutState.mapSet(
    setId: String,
    change: (TrainingSet) -> TrainingSet,
) = withItems(
    doc.items.map { item ->
        if (item.sets.none { it.id == setId }) item else item.copy(sets = item.sets.map { if (it.id == setId) change(it) else it })
    },
)

private fun WorkoutState.mapItem(
    itemId: String,
    change: (TrainingItem) -> TrainingItem,
) = withItems(doc.items.map { if (it.id == itemId) change(it) else it })

private fun asksEffort(
    item: TrainingItem,
    set: TrainingSet,
    prompt: EffortPrompt,
): Boolean {
    if (set.kind != SetKind.WORK || item.mode != ItemMode.REPS || prompt == EffortPrompt.NEVER) return false
    return prompt == EffortPrompt.EVERY || item.sets.none { it.isOpen && it.kind == SetKind.WORK }
}

private fun WorkoutState.closeSet(
    setId: String,
    actual: TrainingSetActual,
    at: Long,
    prompt: EffortPrompt,
): WorkoutState {
    val closed = mapSet(setId) { it.copy(actual = actual, status = SetStatus.DONE, doneAt = isoInstant(at)) }
    val (item, set) = closed.findSet(setId) ?: return this
    val rest = closed.restAfter(item, set)
    return closed.copy(
        hold = null,
        leftDone = null,
        lastItemId = item.id,
        pickedItemId = closed.pickedItemId.takeIf { it != item.id },
        rest = if (rest > 0) WorkoutRest(setId, isoInstant(at), isoInstant(at + rest * SECOND_MS)) else null,
        effortAskedFor = setId.takeIf { asksEffort(item, set, prompt) },
    )
}

/** A side or a whole set of a timed exercise ends after [seconds]. */
private fun WorkoutState.endHold(
    hold: WorkoutHold,
    seconds: Int,
    at: Long,
): WorkoutState {
    val (_, set) = findSet(hold.setId) ?: return copy(hold = null).bump()
    if (hold.side == HoldSide.LEFT) return copy(hold = null, leftDone = LeftDone(hold.setId, seconds)).bump()
    val before = set.actual ?: TrainingSetActual()
    val actual =
        if (hold.side == HoldSide.RIGHT) {
            before.copy(seconds = leftDone?.seconds ?: seconds, secondsRight = seconds)
        } else {
            before.copy(seconds = seconds)
        }
    return closeSet(hold.setId, actual, at, EffortPrompt.NEVER)
}

/**
 * Brings the state up to [now]: a hold past its end closes its set at that instant, a rest
 * past its end is over. A clock set back restarts the running count, so neither lasts
 * longer than it should.
 */
fun WorkoutState.settle(now: Long): WorkoutState {
    if (endedAt != null) return this
    var next = this
    next.hold?.let { hold ->
        val startedAt = instantMillis(hold.startedAt)
        if (startedAt > now) {
            next =
                next.copy(
                    hold =
                        hold.copy(
                            startedAt = isoInstant(now),
                            endsAt = hold.endsAt?.let { isoInstant(now + instantMillis(it) - startedAt) },
                        ),
                )
        }
    }
    next.hold?.let { hold ->
        val end = hold.endsAt?.let(::instantMillis)
        if (end != null && end <= now) {
            val seconds = round((end - instantMillis(hold.startedAt)) / SECOND_MS.toDouble()).toInt()
            next = next.endHold(hold, seconds, end)
        }
    }
    next.rest?.let { rest ->
        val startedAt = instantMillis(rest.startedAt)
        val endsAt = instantMillis(rest.endsAt)
        if (endsAt <= now) {
            next = next.copy(rest = null)
        } else if (startedAt > now) {
            next = next.copy(rest = rest.copy(startedAt = isoInstant(now), endsAt = isoInstant(now + endsAt - startedAt)))
        }
    }
    return next
}

private fun WorkoutState.changeWeight(
    setId: String,
    kg: Double?,
): WorkoutState {
    val (item, set) = findSet(setId) ?: return this
    val before = set.actual?.kg
    val position = item.sets.indexOf(set)

    fun follows(
        other: TrainingSet,
        index: Int,
    ) = index > position && other.isOpen && other.kind == set.kind && other.actual?.kg == before && other.id !in touchedSetIds

    return mapItem(item.id) { it.copy(sets = it.sets.mapIndexed { i, s -> if (s.id == setId || follows(s, i)) s.withKg(kg) else s }) }
        .copy(touchedSetIds = if (setId in touchedSetIds) touchedSetIds else touchedSetIds + setId)
}

private fun TrainingSet.withKg(kg: Double?) = copy(actual = (actual ?: TrainingSetActual()).copy(kg = kg))

private fun TrainingSetActual.with(
    field: SetField,
    value: Double?,
) = when (field) {
    SetField.KG -> copy(kg = value)
    SetField.REPS -> copy(reps = value?.toInt())
    SetField.SECONDS -> copy(seconds = value?.toInt())
    SetField.SECONDS_RIGHT -> copy(secondsRight = value?.toInt())
    SetField.METERS -> copy(meters = value)
}

private fun TrainingSetActual.value(field: SetField): Double? =
    when (field) {
        SetField.KG -> kg
        SetField.REPS -> reps?.toDouble()
        SetField.SECONDS -> seconds?.toDouble()
        SetField.SECONDS_RIGHT -> secondsRight?.toDouble()
        SetField.METERS -> meters
    }

private fun WorkoutState.edit(
    setId: String,
    values: Map<SetField, Double?>,
): WorkoutState {
    val (_, set) = findSet(setId) ?: return this
    var next = this
    if (SetField.KG in values && values[SetField.KG] != set.actual?.kg) next = next.changeWeight(setId, values[SetField.KG])
    val others = values - SetField.KG
    if (others.isNotEmpty()) {
        next =
            next.mapSet(setId) {
                it.copy(actual = others.entries.fold(it.actual ?: TrainingSetActual()) { acc, (field, value) -> acc.with(field, value) })
            }
    }
    return if (next === this) this else next.copy(doc = next.doc.copy(rev = doc.rev + 1))
}

private fun WorkoutState.dropSets(ids: List<String>) =
    copy(
        hold = hold?.takeIf { it.setId !in ids },
        leftDone = leftDone?.takeIf { it.setId !in ids },
        effortAskedFor = effortAskedFor?.takeIf { it !in ids },
    )

private fun WorkoutState.skip(
    item: TrainingItem,
    ids: List<String>,
): WorkoutState {
    val skipped =
        dropSets(ids).mapItem(item.id) { it.copy(sets = it.sets.map { s -> if (s.id in ids) s.copy(status = SetStatus.SKIPPED) else s }) }
    return skipped.copy(
        lastItemId = item.id,
        pickedItemId = skipped.pickedItemId.takeIf { it != item.id },
        rest = skipped.rest.takeIf { skipped.doc.items.any { it.hasOpen } },
    )
}

/** Takes the sets that were never done out of an exercise, null when none is left. */
private fun TrainingItem.withoutOpenSets(): TrainingItem? =
    sets.filter { it.status == SetStatus.DONE }.takeIf { it.isNotEmpty() }?.let { copy(sets = it) }

/** An exercise whose partners are gone is no superset any more. */
private fun List<TrainingItem>.withoutLoneGroups() =
    map { item -> if (item.group != null && count { it.group == item.group } == 1) item.copy(group = null) else item }

private fun WorkoutState.addSet(event: WorkoutEvent.AddSet): WorkoutState {
    val item = findItem(event.itemId)
    if (item == null || findSet(event.setId) != null) return this
    val last = item.sets.lastOrNull()
    val wanted = event.kind ?: last?.kind ?: SetKind.WORK
    val source = item.sets.lastOrNull { it.kind == wanted } ?: last
    val added =
        TrainingSet(
            id = event.setId,
            kind = wanted,
            target = source?.target,
            actual = source?.actual?.copy(secondsRight = null),
            effort = null,
            status = SetStatus.OPEN,
            startedAt = null,
            doneAt = null,
            heart = null,
        )
    val at = if (wanted == SetKind.WARMUP) item.sets.indexOfLast { it.kind == SetKind.WARMUP } + 1 else item.sets.size
    return mapItem(item.id) { it.copy(sets = it.sets.take(at) + added + it.sets.drop(at)) }
}

fun effortValue(value: Double): Double = min(MAX_EFFORT, max(0.0, jsRound(value * 2) / 2))

fun WorkoutState.applyEvent(
    event: WorkoutEvent,
    now: Long,
): WorkoutState {
    val current = settle(now)
    // Rating and correcting a set still work after the end.
    if (event is WorkoutEvent.Effort) return current.rate(event)
    if (event is WorkoutEvent.Edit) return current.edit(event.setId, event.values)
    if (current.endedAt != null) return current
    return when (event) {
        is WorkoutEvent.Done -> current.done(event, now)
        is WorkoutEvent.Adjust -> current.adjust(event)
        is WorkoutEvent.SkipSet -> current.openSet(event.setId)?.let { (item, set) -> current.skip(item, listOf(set.id)) }
        is WorkoutEvent.SkipItem ->
            current.findItem(event.itemId)?.takeIf { it.hasOpen }?.let { item ->
                current.skip(item, item.sets.filter { it.isOpen }.map { it.id })
            }
        is WorkoutEvent.Undo -> current.undo(event.setId)
        is WorkoutEvent.AddSet -> current.addSet(event)
        is WorkoutEvent.RemoveSet -> current.removeSet(event.setId)
        is WorkoutEvent.AddItem ->
            if (current.findItem(event.item.id) != null) null else current.withItems(current.doc.items + event.item)
        is WorkoutEvent.RemoveItem -> current.removeItem(event.itemId)
        is WorkoutEvent.MoveItem -> current.moveItem(event)
        is WorkoutEvent.SwapItem -> current.swapItem(event)
        is WorkoutEvent.SetGroup ->
            current.findItem(event.itemId)?.takeIf { it.group != event.group }?.let { item ->
                current.mapItem(item.id) { it.copy(group = event.group) }
            }
        is WorkoutEvent.SetRest -> current.findItem(event.itemId)?.let { current.mapItem(it.id) { i -> i.copy(restSec = event.restSec) } }
        is WorkoutEvent.SetNote -> current.findItem(event.itemId)?.let { current.mapItem(it.id) { i -> i.copy(note = event.note) } }
        is WorkoutEvent.SetWeightStep ->
            current.findItem(event.itemId)?.let { current.mapItem(it.id) { i -> i.copy(weightStepKg = event.weightStepKg) } }
        is WorkoutEvent.Pick ->
            current.findItem(event.itemId)?.takeIf { it.hasOpen && current.hold == null }?.let {
                current.copy(pickedItemId = it.id).bump()
            }
        is WorkoutEvent.ExtendRest -> current.extendRest(event.seconds, now)
        is WorkoutEvent.SkipRest -> if (current.rest == null) null else current.copy(rest = null).bump()
        is WorkoutEvent.StartHold -> current.startHold(event.setId, now)
        is WorkoutEvent.StopHold -> current.stopHold(now)
        is WorkoutEvent.Finish -> current.finish(event.at, now)
        is WorkoutEvent.Effort, is WorkoutEvent.Edit -> null
    } ?: current
}

private fun WorkoutState.openSet(setId: String) = findSet(setId)?.takeIf { (_, set) -> set.isOpen }

private fun WorkoutState.rate(event: WorkoutEvent.Effort): WorkoutState {
    if (findSet(event.setId) == null) return this
    return mapSet(event.setId) { it.copy(effort = event.value?.let(::effortValue)) }
        .copy(effortAskedFor = effortAskedFor.takeIf { it != event.setId })
}

private fun WorkoutState.done(
    event: WorkoutEvent.Done,
    now: Long,
): WorkoutState? {
    val (item, set) = openSet(event.setId) ?: return null
    if (hold != null) return null
    if (event.remote) {
        val last = lastDoneAt()
        if (last != null && now >= last && now - last < REMOTE_GUARD_MS) return null
    }
    val actual = set.actual ?: TrainingSetActual()
    val missing = if (item.mode == ItemMode.REPS) actual.reps == null else (actual.seconds ?: 0) == 0
    if (missing || (event.needsWeight && actual.kg == null)) return null
    val left = leftDone?.takeIf { it.setId == set.id }?.seconds
    val closed =
        if (item.mode == ItemMode.SECONDS && item.perSide) {
            // Only a set taken back has a time of its own for the right side.
            val right = actual.secondsRight.takeIf { left == null } ?: actual.seconds
            actual.copy(seconds = left ?: actual.seconds, secondsRight = right)
        } else {
            actual
        }
    return closeSet(set.id, closed, now, event.effortPrompt)
}

private fun WorkoutState.adjust(event: WorkoutEvent.Adjust): WorkoutState? {
    val (_, set) = openSet(event.setId) ?: return null
    val before = set.actual?.value(event.field)
    val value = jsRound(((before ?: 0.0) + event.delta) * THOUSAND) / THOUSAND
    val next = if (event.signed) value else max(0.0, value)
    return if (next == before) null else edit(event.setId, mapOf(event.field to next))
}

private fun WorkoutState.undo(setId: String): WorkoutState? {
    val (_, set) = findSet(setId) ?: return null
    if (set.isOpen) return null
    val reopened =
        mapSet(setId) {
            it.copy(
                status = SetStatus.OPEN,
                doneAt = null,
                startedAt = null,
                effort = null,
            )
        }
    return reopened.copy(
        rest = reopened.rest?.takeIf { it.setId != setId },
        effortAskedFor = reopened.effortAskedFor.takeIf { it != setId },
    )
}

private fun WorkoutState.removeSet(setId: String): WorkoutState? {
    val (item, set) = findSet(setId) ?: return null
    if (set.status == SetStatus.DONE) return null
    val left = item.sets.filter { it.id != setId }
    val items = doc.items.mapNotNull { if (it.id != item.id) it else it.copy(sets = left).takeIf { left.isNotEmpty() } }
    return dropSets(listOf(setId)).withItems(items.withoutLoneGroups())
}

private fun WorkoutState.removeItem(itemId: String): WorkoutState? {
    val item = findItem(itemId) ?: return null
    val items = doc.items.mapNotNull { if (it.id == itemId) it.withoutOpenSets() else it }
    return dropSets(item.sets.map { it.id }).withItems(items.withoutLoneGroups())
}

private fun WorkoutState.moveItem(event: WorkoutEvent.MoveItem): WorkoutState? {
    val from = doc.items.indexOfFirst { it.id == event.itemId }
    val to = min(doc.items.size - 1, max(0, event.toIndex))
    if (from < 0 || from == to) return null
    return withItems(doc.items.toMutableList().apply { add(to, removeAt(from)) })
}

private fun WorkoutState.swapItem(event: WorkoutEvent.SwapItem): WorkoutState? {
    val old = findItem(event.itemId) ?: return null
    if (findItem(event.item.id) != null) return null
    val replacement = listOfNotNull(old.withoutOpenSets(), event.item.copy(group = old.group))
    return dropSets(old.sets.filter { it.status != SetStatus.DONE }.map { it.id })
        .withItems(doc.items.flatMap { if (it.id == old.id) replacement else listOf(it) })
        .copy(pickedItemId = event.item.id)
}

private fun WorkoutState.extendRest(
    seconds: Int,
    now: Long,
): WorkoutState? {
    val running = rest ?: return null
    if (phaseAt(now) != WorkoutPhase.RESTING) return null
    val endsAt = max(now, instantMillis(running.endsAt) + seconds * SECOND_MS)
    return copy(rest = if (endsAt > now) running.copy(endsAt = isoInstant(endsAt)) else null).bump()
}

private fun WorkoutState.startHold(
    setId: String,
    now: Long,
): WorkoutState? {
    val (item, set) = openSet(setId) ?: return null
    if (hold != null || item.mode == ItemMode.REPS) return null
    val right = leftDone?.setId == set.id
    val seconds = (if (item.mode == ItemMode.SECONDS) set.actual?.seconds else set.target?.seconds) ?: 0
    val started = if (right) bump() else mapSet(set.id) { it.copy(startedAt = isoInstant(now)) }
    val side = if (right) HoldSide.RIGHT else HoldSide.LEFT
    return started.copy(
        leftDone = leftDone.takeIf { right },
        rest = null,
        hold =
            WorkoutHold(
                setId = set.id,
                side = side.takeIf { item.mode == ItemMode.SECONDS && item.perSide },
                startedAt = isoInstant(now),
                endsAt = if (seconds > 0) isoInstant(now + seconds * SECOND_MS) else null,
            ),
    )
}

private fun WorkoutState.stopHold(now: Long): WorkoutState? {
    val running = hold ?: return null
    val seconds = floor((now - instantMillis(running.startedAt)) / SECOND_MS.toDouble()).toInt()
    return if (seconds < 1) copy(hold = null).bump() else endHold(running, seconds, now)
}

private fun WorkoutState.finish(
    at: String?,
    now: Long,
): WorkoutState {
    val end = max(instantMillis(startedAt) + SECOND_MS, at?.let(::instantMillis) ?: now)
    val items =
        doc.items.map { item -> item.copy(sets = item.sets.map { if (it.status == SetStatus.DONE) it else it.copy(actual = null) }) }
    return withItems(items).copy(endedAt = isoInstant(end), rest = null, hold = null, leftDone = null, pickedItemId = null)
}

fun WorkoutState.lastDoneAt(): Long? =
    doc.items
        .flatMap { it.sets }
        .filter { it.status == SetStatus.DONE }
        .mapNotNull { it.doneAt?.let(::instantMillis) }
        .maxOrNull()

/** When a forgotten workout most likely ended: with its last set. */
fun WorkoutState.suggestedEnd(): String = lastDoneAt()?.let(::isoInstant) ?: startedAt

/** Done sets that were due a "reps left" answer and have none. */
fun WorkoutState.unansweredEffort(prompt: EffortPrompt): List<String> {
    if (prompt == EffortPrompt.NEVER) return emptyList()
    return doc.items.filter { it.mode == ItemMode.REPS }.flatMap { item ->
        val done = item.sets.filter { it.status == SetStatus.DONE && it.kind == SetKind.WORK }
        (if (prompt == EffortPrompt.EVERY) done else done.takeLast(1)).filter { it.effort == null }.map { it.id }
    }
}

/** A done set of the last workout with an exercise. */
data class LastSet(
    val kind: String,
    val actual: TrainingSetActual,
)

data class PrefillInput(
    /** Position among the sets of its kind. */
    val index: Int,
    val kind: String,
    /** Lowest and highest repetitions of the plan. */
    val range: List<Int>? = null,
    val plannedKg: Double? = null,
    val plannedSeconds: Int? = null,
    /** A weight the user accepted. */
    val suggestedKg: Double? = null,
    val last: List<LastSet> = emptyList(),
)

data class PrefillValues(
    val kg: Double?,
    val reps: Int?,
    val seconds: Int?,
)

/** The values a set starts with. */
fun prefill(input: PrefillInput): PrefillValues {
    val before = input.last.filter { it.kind == input.kind }
    val same = before.getOrNull(min(input.index, before.size - 1))?.actual
    val kg = input.suggestedKg ?: input.plannedKg ?: same?.kg
    val low = input.range?.getOrNull(0)
    val high = input.range?.getOrNull(1)
    val lastReps = same?.reps
    val reps =
        if (lastReps == null || kg != same.kg) {
            low ?: lastReps
        } else {
            min(high ?: lastReps, max(low ?: lastReps, lastReps))
        }
    return PrefillValues(kg, reps, input.plannedSeconds ?: same?.seconds)
}

private const val THOUSAND = 1000.0
