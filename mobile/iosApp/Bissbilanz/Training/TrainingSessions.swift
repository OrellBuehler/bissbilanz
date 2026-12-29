import Foundation

/// The done sets of the newest workout with an exercise.
struct TrainingLastTime: Equatable, Sendable {
    let sessionId: String
    let date: String
    let sets: [WorkoutLastSet]
    var restSec = 0
    var weightStepKg: Double?
    var note: String?
}

extension TrainingSession {
    var isStrength: Bool {
        doc.activity == TrainingValue.strength
    }

    var doneSets: [TrainingSet] {
        doc.items.flatMap(\.sets).filter(\.isDone)
    }

    /// Minutes of a finished workout.
    var durationMinutes: Int {
        guard let endedAt else { return 0 }
        let millis = WorkoutInstant.millis(endedAt) - WorkoutInstant.millis(startedAt)
        return max(0, Int((Double(millis) / 60000).rounded()))
    }

    /// The done sets of an exercise in a finished workout, nil when there are none.
    func lastSets(of exerciseId: String) -> TrainingLastTime? {
        guard endedAt != nil else { return nil }
        let items = doc.items.filter { $0.exerciseId == exerciseId }
        let sets = items.flatMap(\.sets).filter(\.isDone)
            .compactMap { set in set.actual.map { WorkoutLastSet(kind: set.kind, actual: $0) } }
        guard let item = items.last, !sets.isEmpty else { return nil }
        return TrainingLastTime(
            sessionId: id, date: date, sets: sets,
            restSec: item.restSec, weightStepKg: item.weightStepKg, note: item.note
        )
    }

    /// A strength workout entered afterwards; its exercises are added to it like to any past one.
    static func past(date: String, startedAt: String, endedAt: String, bodyWeightKg: Double? = nil) -> TrainingSession {
        TrainingSession(
            id: TrainingValue.newId(), date: date, startedAt: startedAt, endedAt: endedAt,
            doc: TrainingSessionDoc(bodyWeightKg: bodyWeightKg, activity: TrainingValue.strength)
        )
    }

    private var reopened: WorkoutState {
        WorkoutState(id: id, date: date, startedAt: startedAt, doc: doc)
    }

    /// The end of a workout that never got one, because its device went quiet: its last set.
    var suggestedEnd: String {
        reopened.suggestedEnd
    }

    /// Applies changes to a workout of the past. Its end stays where it is, and so do the values
    /// of sets that are not done: they can still be counted. Its cardio minutes and calories
    /// still have to be worked out again.
    func applying(_ events: [WorkoutEvent]) -> TrainingSession {
        let end = endedAt ?? suggestedEnd
        let at = WorkoutInstant.millis(end)
        var copy = self
        copy.endedAt = end
        copy.doc = events.reduce(reopened) { $0.apply($1, at: at) }.doc
        return copy
    }

    /// The exercises of an earlier workout with today's starting values. Rests, weight steps, notes
    /// and supersets come along; an exercise that is no longer known keeps its own details.
    func itemsToRepeat(library: TrainingLibrary, lastTimes: [String: TrainingLastTime]) -> [TrainingItem] {
        let rules = library.catalog.rules
        var groups: [String: String] = [:]
        return doc.items.map { item in
            let info = library[item.exerciseId]?.info ?? TrainingExerciseInfo(
                id: item.exerciseId,
                name: item.name,
                mode: item.mode,
                perSide: item.perSide,
                weightStepKg: rules.weightStep("other")
            )
            let kinds = item.sets.filter { $0.status != TrainingValue.Status.skipped }.map(\.kind)
            var copy = TrainingItem.new(info, last: lastTimes[item.exerciseId], rules: rules, planned: kinds)
            copy.restSec = item.restSec
            copy.weightStepKg = item.weightStepKg
            copy.note = item.note
            if let group = item.group {
                copy.group = groups[group] ?? TrainingValue.newId()
                groups[group] = copy.group
            }
            return copy
        }
    }
}

extension TrainingItem {
    private static let usualWeightStep = 2.5

    /// A set needs its repetitions or its seconds before it can count as done, and its weight
    /// where the exercise is done with one.
    func canBeDone(_ set: TrainingSet, needsWeight: Bool = false) -> Bool {
        if needsWeight, set.actual?.kg == nil { return false }
        return mode == TrainingValue.Mode.reps ? set.actual?.reps != nil : (set.actual?.seconds ?? 0) > 0
    }

    /// What one tap on the stepper of the weight adds.
    func weightStep(_ info: TrainingExerciseInfo?) -> Double {
        weightStepKg ?? info?.weightStepKg ?? Self.usualWeightStep
    }

    /// Adds this exercise to a workout of the past: every set that has its values counts at once.
    func addedToPast(needsWeight: Bool) -> [WorkoutEvent] {
        [WorkoutEvent.addItem(self)] + sets.map { WorkoutEvent.done(setId: $0.id, needsWeight: needsWeight) }
    }

    /// Takes this exercise out of a workout of the past, its done sets included.
    var removedFromPast: [WorkoutEvent] {
        sets.filter { !$0.isOpen }.map { WorkoutEvent.undo(setId: $0.id) } + [WorkoutEvent.removeItem(itemId: id)]
    }

    /// An exercise as it is added to a workout: the sets, the rest, the weight step and the note
    /// of last time, else the usual ones.
    static func new(
        _ info: TrainingExerciseInfo, last: TrainingLastTime?, rules: TrainingRules, planned: [String]? = nil
    ) -> TrainingItem {
        let planned = planned ?? last?.sets.map(\.kind) ?? []
        let isCardio = info.mode == TrainingValue.Mode.cardio
        let kinds = isCardio
            ? [TrainingValue.Kind.work]
            : planned.isEmpty ? Array(repeating: TrainingValue.Kind.work, count: rules.defaults.sets) : planned
        var seen: [String: Int] = [:]
        let sets = kinds.map { kind -> TrainingSet in
            let index = seen[kind, default: 0]
            seen[kind] = index + 1
            let counted = info.mode == TrainingValue.Mode.reps
            var values = WorkoutPrefill(
                index: index,
                kind: kind,
                range: last == nil && counted ? rules.defaults.reps : nil,
                last: last?.sets ?? []
            ).values
            if counted {
                values.seconds = nil
            } else {
                values.reps = nil
                values.seconds = values.seconds ?? rules.defaults.seconds
            }
            return TrainingSet(
                id: TrainingValue.newId(), kind: kind, actual: isCardio ? nil : values,
                status: TrainingValue.Status.open
            )
        }
        return TrainingItem(
            id: TrainingValue.newId(),
            exerciseId: info.id,
            name: info.name,
            mode: info.mode,
            perSide: info.perSide,
            restSec: last?.restSec ?? info.restSec,
            weightStepKg: last?.weightStepKg,
            note: last?.note,
            sets: sets
        )
    }
}

extension WorkoutState {
    static func new(
        at now: Int64, date: String, bodyWeightKg: Double?, name: String? = nil, items: [TrainingItem] = []
    ) -> WorkoutState {
        WorkoutState(
            id: TrainingValue.newId(),
            date: date,
            startedAt: WorkoutInstant.string(now),
            doc: TrainingSessionDoc(
                name: name, bodyWeightKg: bodyWeightKg, activity: TrainingValue.strength, items: items
            )
        )
    }

    /// The row of a workout, without its cardio minutes and calories.
    var session: TrainingSession {
        TrainingSession(id: id, date: date, startedAt: startedAt, endedAt: endedAt, doc: doc)
    }

    /// Milliseconds since the last set was closed, or the workout started.
    func quiet(at now: Int64) -> Int64 {
        now - (lastDoneAt ?? WorkoutInstant.millis(startedAt))
    }
}

extension [TrainingSession] {
    /// The exercises and activities used last, newest first and each once.
    var recentExerciseIds: [String] {
        flatMap { $0.isStrength ? $0.doc.items.map(\.exerciseId) : [$0.doc.activity] }.uniqued(by: \.self)
    }

    /// The newest workout of every different set of exercises, to start one of them again.
    var distinctWorkouts: [TrainingSession] {
        filter { $0.isStrength && !$0.doc.items.isEmpty }.uniqued { $0.doc.items.map(\.exerciseId).sorted() }
    }
}

extension Sequence {
    fileprivate func uniqued<Key: Hashable>(by key: (Element) -> Key) -> [Element] {
        var seen: Set<Key> = []
        return filter { seen.insert(key($0)).inserted }
    }
}

/// A run or a ride logged by hand.
struct TrainingCardioEntry: Equatable, Sendable {
    var id = TrainingValue.newId()
    var activity: String
    var date: String
    var startedAt: String
    var minutes: Int
    var distanceM: Double?
    /// Effort of the whole workout, 1 to 10.
    var workoutEffort: Double?
    var bodyWeightKg: Double?
    var notes: String?

    /// The row, without its cardio minutes and calories. What the form does not show stays as it
    /// was in `edited`.
    func session(changing edited: TrainingSession? = nil) -> TrainingSession {
        var row = edited ?? TrainingSession(
            id: id, date: date, startedAt: startedAt, doc: TrainingSessionDoc(activity: activity)
        )
        if edited?.endedAt == nil || row.startedAt != startedAt || row.durationMinutes != minutes {
            row.endedAt = WorkoutInstant.string(WorkoutInstant.millis(startedAt) + Int64(minutes) * 60000)
        }
        row.date = date
        row.startedAt = startedAt
        row.doc.rev += edited == nil ? 0 : 1
        row.doc.activity = activity
        row.doc.distanceM = distanceM
        row.doc.workoutEffort = workoutEffort
        row.doc.bodyWeightKg = bodyWeightKg
        row.doc.notes = notes
        return row
    }
}
