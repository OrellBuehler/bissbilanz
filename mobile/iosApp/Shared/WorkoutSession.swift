import Foundation

/// The running workout as a pure function: `apply(_:at:)`. A Swift port of
/// `$lib/training/workout-session.ts` and `training/WorkoutSession.kt`, pinned by
/// `tests/fixtures/shared/workout-session.json`: change the three and the fixture together.
/// Every tap goes through it, on the phone and later on the watch. Times are instants, never
/// counters, so a killed app loses nothing. While a set is open, `actual` holds the values
/// shown for it; finishing drops the ones never done.
struct WorkoutState: Codable, Equatable, Identifiable, Sendable {
    let id: String
    /// The local day the workout started on.
    var date: String
    var startedAt: String
    var endedAt: String?
    var doc: TrainingSessionDoc
    /// Chosen to come next; forgotten once one of its sets is closed.
    var pickedItemId: String?
    /// Where the last set was closed.
    var lastItemId: String?
    var rest: WorkoutRest?
    var hold: WorkoutHold?
    /// The left side of a one-sided hold that waits for its right side.
    var leftDone: WorkoutLeftDone?
    /// The set whose "reps left" question is open.
    var effortAskedFor: String?
    /// Sets whose weight the user chose, which a change further up leaves alone.
    var touchedSetIds: [String] = []
}

struct WorkoutRest: Codable, Equatable, Sendable {
    let setId: String
    var startedAt: String
    var endsAt: String
}

struct WorkoutHold: Codable, Equatable, Sendable {
    enum Side: String, Codable, Sendable {
        case left
        case right
    }

    let setId: String
    var side: Side?
    var startedAt: String
    /// nil counts up.
    var endsAt: String?
}

struct WorkoutLeftDone: Codable, Equatable, Sendable {
    let setId: String
    let seconds: Int
}

enum WorkoutPhase: String, Sendable {
    case holding
    case resting
    case ready
    case complete
    case ended
}

enum WorkoutField: String, Sendable {
    case kg
    case reps
    case seconds
    case secondsRight
    case meters
}

enum WorkoutEvent: Equatable, Sendable {
    /// `needsWeight` refuses a set without one. `remote` is a button outside the app, guarded
    /// against double taps.
    case done(setId: String, needsWeight: Bool = false, effortPrompt: EffortPrompt = .last, remote: Bool = false)
    case adjust(setId: String, field: WorkoutField, delta: Double, signed: Bool = false)
    case edit(setId: String, values: [WorkoutField: Double?])
    case skipSet(setId: String)
    case skipItem(itemId: String)
    case undo(setId: String)
    case addSet(itemId: String, setId: String, kind: String? = nil)
    case removeSet(setId: String)
    case addItem(TrainingItem)
    case removeItem(itemId: String)
    case moveItem(itemId: String, toIndex: Int)
    case swapItem(itemId: String, item: TrainingItem)
    case setGroup(itemId: String, group: String?)
    case setRest(itemId: String, restSec: Int)
    case setNote(itemId: String, note: String?)
    case setWeightStep(itemId: String, kg: Double?)
    case pick(itemId: String)
    case extendRest(seconds: Int)
    case skipRest
    case startHold(setId: String)
    case stopHold
    case effort(setId: String, value: Double?)
    case finish(at: String? = nil)
}

extension TrainingSet {
    var isOpen: Bool {
        status == TrainingValue.Status.open
    }

    var isDone: Bool {
        status == TrainingValue.Status.done
    }

    var isWarmup: Bool {
        kind == TrainingValue.Kind.warmup
    }

    var isWork: Bool {
        kind == TrainingValue.Kind.work
    }
}

extension TrainingItem {
    var hasOpen: Bool {
        sets.contains { $0.isOpen }
    }

    fileprivate var closedWorkSets: Int {
        sets.count { $0.isWork && !$0.isOpen }
    }

    /// Without the sets that were never done, nil when none is left.
    fileprivate var withoutOpenSets: TrainingItem? {
        var copy = self
        copy.sets = sets.filter(\.isDone)
        return copy.sets.isEmpty ? nil : copy
    }
}

extension TrainingSetActual {
    fileprivate subscript(field: WorkoutField) -> Double? {
        get {
            switch field {
            case .kg: kg
            case .reps: reps.map(Double.init)
            case .seconds: seconds.map(Double.init)
            case .secondsRight: secondsRight.map(Double.init)
            case .meters: meters
            }
        }
        set {
            switch field {
            case .kg: kg = newValue
            case .reps: reps = newValue.map { Int($0) }
            case .seconds: seconds = newValue.map { Int($0) }
            case .secondsRight: secondsRight = newValue.map { Int($0) }
            case .meters: meters = newValue
            }
        }
    }
}

// MARK: - Reading

extension WorkoutState {
    static let warmupRestMaxSec = 60
    private static let remoteGuardMs: Int64 = 2000
    private static let secondMs: Int64 = 1000

    func findSet(_ setId: String) -> (item: TrainingItem, set: TrainingSet)? {
        for item in doc.items {
            if let set = item.sets.first(where: { $0.id == setId }) { return (item, set) }
        }
        return nil
    }

    func findItem(_ itemId: String?) -> TrainingItem? {
        doc.items.first { $0.id == itemId }
    }

    private func group(of item: TrainingItem) -> [TrainingItem] {
        item.group == nil ? [item] : doc.items.filter { $0.group == item.group }
    }

    /// Warm-ups first, then the exercise with the fewest closed work sets, first in order.
    private static func openSet(in items: [TrainingItem]) -> String? {
        for item in items {
            if let warmup = item.sets.first(where: { $0.isOpen && $0.isWarmup }) { return warmup.id }
        }
        let next = items.filter(\.hasOpen).min { $0.closedWorkSets < $1.closedWorkSets }
        return next?.sets.first(where: \.isOpen)?.id
    }

    var nextSetId: String? {
        let items = doc.items
        if let picked = findItem(pickedItemId), picked.hasOpen { return Self.openSet(in: [picked]) }
        let lastIndex = items.firstIndex { $0.id == lastItemId }
        if let lastIndex, let next = Self.openSet(in: group(of: items[lastIndex])) { return next }
        let following = items.dropFirst(lastIndex.map { $0 + 1 } ?? 0).first(where: \.hasOpen)
            ?? items.first(where: \.hasOpen)
        return following.flatMap { Self.openSet(in: group(of: $0)) }
    }

    func phase(at now: Int64) -> WorkoutPhase {
        if endedAt != nil { return .ended }
        if let hold, hold.endsAt.map({ WorkoutInstant.millis($0) > now }) ?? true { return .holding }
        let open = doc.items.contains(where: \.hasOpen)
        if open, let rest, WorkoutInstant.millis(rest.endsAt) > now { return .resting }
        return open ? .ready : .complete
    }

    var lastDoneAt: Int64? {
        doc.items.flatMap(\.sets).filter(\.isDone).compactMap { $0.doneAt.map(WorkoutInstant.millis) }.max()
    }

    /// When a forgotten workout most likely ended: with its last set.
    var suggestedEnd: String {
        lastDoneAt.map(WorkoutInstant.string) ?? startedAt
    }

    /// Done sets that were due a "reps left" answer and have none.
    func unansweredEffort(_ prompt: EffortPrompt) -> [String] {
        guard prompt != .never else { return [] }
        return doc.items.filter { $0.mode == TrainingValue.Mode.reps }.flatMap { item -> [String] in
            let done = item.sets.filter { $0.isDone && $0.isWork }
            return (prompt == .every ? done : done.suffix(1)).filter { $0.effort == nil }.map(\.id)
        }
    }

    /// Rest after `set` of `item` was closed, 0 for none.
    private func rest(after set: TrainingSet, of item: TrainingItem) -> Int {
        guard doc.items.contains(where: \.hasOpen) else { return 0 }
        if set.isWarmup { return min(Self.warmupRestMaxSec, item.restSec) }
        let group = group(of: item)
        let closed = item.closedWorkSets
        let roundIsOpen = group.contains { other in
            other.closedWorkSets < closed && other.sets.contains { $0.isOpen && $0.isWork }
        }
        return roundIsOpen ? 0 : group.map(\.restSec).max() ?? 0
    }
}

// MARK: - Changing

extension WorkoutState {
    /// The state after `event`. An event that does not fit leaves the settled state as it was.
    func apply(_ event: WorkoutEvent, at now: Int64) -> WorkoutState {
        let current = settled(at: now)
        // Rating and correcting a set still work after the end.
        if case let .effort(setId, value) = event { return current.rated(setId, value) }
        if case let .edit(setId, values) = event { return current.edited(setId, values) }
        if current.endedAt != nil { return current }
        return current.changed(by: event, at: now) ?? current
    }

    /// Brings the state up to `now`: a hold past its end closes its set at that instant, a rest
    /// past its end is over. A clock set back restarts the running count, so neither lasts
    /// longer than it should.
    func settled(at now: Int64) -> WorkoutState {
        guard endedAt == nil else { return self }
        var next = self
        if var hold = next.hold {
            let startedAt = WorkoutInstant.millis(hold.startedAt)
            if startedAt > now {
                hold.endsAt = hold.endsAt.map { WorkoutInstant.string(now + WorkoutInstant.millis($0) - startedAt) }
                hold.startedAt = WorkoutInstant.string(now)
                next.hold = hold
            }
            if let end = hold.endsAt.map(WorkoutInstant.millis), end <= now {
                let seconds = Double(end - WorkoutInstant.millis(hold.startedAt)) / Double(Self.secondMs)
                next = next.ending(hold, seconds: Int(seconds.rounded()), at: end)
            }
        }
        if var rest = next.rest {
            let startedAt = WorkoutInstant.millis(rest.startedAt)
            let endsAt = WorkoutInstant.millis(rest.endsAt)
            if endsAt <= now {
                next.rest = nil
            } else if startedAt > now {
                rest.startedAt = WorkoutInstant.string(now)
                rest.endsAt = WorkoutInstant.string(now + endsAt - startedAt)
                next.rest = rest
            }
        }
        return next
    }

    private func changed(by event: WorkoutEvent, at now: Int64) -> WorkoutState? {
        switch event {
        case let .done(setId, needsWeight, effortPrompt, remote):
            done(setId, needsWeight: needsWeight, prompt: effortPrompt, remote: remote, at: now)
        case let .adjust(setId, field, delta, signed):
            adjusted(setId, field, by: delta, signed: signed)
        case let .skipSet(setId):
            openSet(setId).map { skipping([setId], of: $0.item) }
        case let .skipItem(itemId):
            findItem(itemId).flatMap { item in
                item.hasOpen ? skipping(item.sets.filter(\.isOpen).map(\.id), of: item) : nil
            }
        case let .undo(setId):
            undone(setId)
        case let .addSet(itemId, setId, kind):
            addingSet(setId, to: itemId, kind: kind)
        case let .removeSet(setId):
            removingSet(setId)
        case let .addItem(item):
            findItem(item.id) == nil ? with(items: doc.items + [item]) : nil
        case let .removeItem(itemId):
            removingItem(itemId)
        case let .moveItem(itemId, toIndex):
            movingItem(itemId, to: toIndex)
        case let .swapItem(itemId, item):
            swapping(itemId, for: item)
        case let .setGroup(itemId, group):
            findItem(itemId).flatMap { item in
                item.group == group ? nil : mapItem(itemId) { $0.group = group }
            }
        case let .setRest(itemId, restSec):
            findItem(itemId) == nil ? nil : mapItem(itemId) { $0.restSec = restSec }
        case let .setNote(itemId, note):
            findItem(itemId) == nil ? nil : mapItem(itemId) { $0.note = note }
        case let .setWeightStep(itemId, kg):
            findItem(itemId) == nil ? nil : mapItem(itemId) { $0.weightStepKg = kg }
        case let .pick(itemId):
            picking(itemId)
        case let .extendRest(seconds):
            extendingRest(by: seconds, at: now)
        case .skipRest:
            rest == nil ? nil : bumped { $0.rest = nil }
        case let .startHold(setId):
            startingHold(setId, at: now)
        case .stopHold:
            stoppingHold(at: now)
        case let .finish(end):
            finished(at: end, now: now)
        case .effort, .edit:
            nil
        }
    }

    private func with(items: [TrainingItem]) -> WorkoutState {
        var next = self
        next.doc.items = items
        next.doc.rev += 1
        return next
    }

    /// One accepted change that leaves the exercises as they are.
    private func bumped(_ change: (inout WorkoutState) -> Void) -> WorkoutState {
        var next = self
        change(&next)
        next.doc.rev += 1
        return next
    }

    private func mapItem(_ itemId: String, _ change: (inout TrainingItem) -> Void) -> WorkoutState {
        with(items: doc.items.map { item in
            guard item.id == itemId else { return item }
            var copy = item
            change(&copy)
            return copy
        })
    }

    private func mapSet(_ setId: String, _ change: (inout TrainingSet) -> Void) -> WorkoutState {
        with(items: doc.items.map { item in
            guard let index = item.sets.firstIndex(where: { $0.id == setId }) else { return item }
            var copy = item
            change(&copy.sets[index])
            return copy
        })
    }

    private func openSet(_ setId: String) -> (item: TrainingItem, set: TrainingSet)? {
        findSet(setId).flatMap { $0.set.isOpen ? $0 : nil }
    }

    private static func asksEffort(_ item: TrainingItem, _ set: TrainingSet, _ prompt: EffortPrompt) -> Bool {
        guard set.isWork, item.mode == TrainingValue.Mode.reps, prompt != .never else { return false }
        return prompt == .every || !item.sets.contains { $0.isOpen && $0.isWork }
    }

    private func closing(
        _ setId: String, actual: TrainingSetActual, at now: Int64, prompt: EffortPrompt
    ) -> WorkoutState {
        var next = mapSet(setId) {
            $0.actual = actual
            $0.status = TrainingValue.Status.done
            $0.doneAt = WorkoutInstant.string(now)
        }
        guard let (item, set) = next.findSet(setId) else { return self }
        let restSec = next.rest(after: set, of: item)
        next.hold = nil
        next.leftDone = nil
        next.lastItemId = item.id
        if next.pickedItemId == item.id { next.pickedItemId = nil }
        next.rest = restSec > 0
            ? WorkoutRest(
                setId: setId,
                startedAt: WorkoutInstant.string(now),
                endsAt: WorkoutInstant.string(now + Int64(restSec) * Self.secondMs)
            )
            : nil
        next.effortAskedFor = Self.asksEffort(item, set, prompt) ? setId : nil
        return next
    }

    /// A side or a whole set of a timed exercise ends after `seconds`.
    private func ending(_ hold: WorkoutHold, seconds: Int, at now: Int64) -> WorkoutState {
        guard let (_, set) = findSet(hold.setId) else { return bumped { $0.hold = nil } }
        if hold.side == .left {
            return bumped {
                $0.hold = nil
                $0.leftDone = WorkoutLeftDone(setId: hold.setId, seconds: seconds)
            }
        }
        var actual = set.actual ?? TrainingSetActual()
        if hold.side == .right {
            actual.seconds = leftDone?.seconds ?? seconds
            actual.secondsRight = seconds
        } else {
            actual.seconds = seconds
        }
        return closing(hold.setId, actual: actual, at: now, prompt: .never)
    }

    private func changingWeight(_ setId: String, to kg: Double?) -> WorkoutState {
        guard let (item, set) = findSet(setId),
              let position = item.sets.firstIndex(where: { $0.id == setId })
        else { return self }
        let before = set.actual?.kg
        var next = mapItem(item.id) { copy in
            for (index, other) in item.sets.enumerated() {
                let follows = index > position && other.isOpen && other.kind == set.kind
                    && other.actual?.kg == before && !touchedSetIds.contains(other.id)
                guard index == position || follows else { continue }
                var actual = other.actual ?? TrainingSetActual()
                actual.kg = kg
                copy.sets[index].actual = actual
            }
        }
        if !next.touchedSetIds.contains(setId) { next.touchedSetIds.append(setId) }
        return next
    }

    private func edited(_ setId: String, _ values: [WorkoutField: Double?]) -> WorkoutState {
        guard let (_, set) = findSet(setId) else { return self }
        var next = self
        var changed = false
        if let kg = values[.kg], kg != set.actual?.kg {
            next = next.changingWeight(setId, to: kg)
            changed = true
        }
        let others = values.filter { $0.key != .kg }
        if !others.isEmpty {
            next = next.mapSet(setId) { copy in
                var actual = copy.actual ?? TrainingSetActual()
                for (field, value) in others {
                    actual[field] = value
                }
                copy.actual = actual
            }
            changed = true
        }
        guard changed else { return self }
        next.doc.rev = doc.rev + 1
        return next
    }

    /// Forgets everything that points at sets that are going away.
    private func dropping(_ ids: [String]) -> WorkoutState {
        var next = self
        if let hold, ids.contains(hold.setId) { next.hold = nil }
        if let leftDone, ids.contains(leftDone.setId) { next.leftDone = nil }
        if let effortAskedFor, ids.contains(effortAskedFor) { next.effortAskedFor = nil }
        return next
    }

    private func skipping(_ ids: [String], of item: TrainingItem) -> WorkoutState {
        var next = dropping(ids).mapItem(item.id) { copy in
            for index in copy.sets.indices where ids.contains(copy.sets[index].id) {
                copy.sets[index].status = TrainingValue.Status.skipped
            }
        }
        next.lastItemId = item.id
        if next.pickedItemId == item.id { next.pickedItemId = nil }
        if !next.doc.items.contains(where: \.hasOpen) { next.rest = nil }
        return next
    }

    private func addingSet(_ setId: String, to itemId: String, kind: String?) -> WorkoutState? {
        guard let item = findItem(itemId), findSet(setId) == nil else { return nil }
        let last = item.sets.last
        let wanted = kind ?? last?.kind ?? TrainingValue.Kind.work
        let source = item.sets.last { $0.kind == wanted } ?? last
        var actual = source?.actual
        actual?.secondsRight = nil
        let added = TrainingSet(
            id: setId, kind: wanted, target: source?.target, actual: actual, status: TrainingValue.Status.open
        )
        let position = wanted == TrainingValue.Kind.warmup
            ? (item.sets.lastIndex(where: \.isWarmup).map { $0 + 1 } ?? 0)
            : item.sets.count
        return mapItem(itemId) { $0.sets.insert(added, at: position) }
    }

    static func effortValue(_ value: Double) -> Double {
        min(5, max(0, (value * 2 + 0.5).rounded(.down) / 2))
    }

    private func rated(_ setId: String, _ value: Double?) -> WorkoutState {
        guard findSet(setId) != nil else { return self }
        var next = mapSet(setId) { $0.effort = value.map(Self.effortValue) }
        if next.effortAskedFor == setId { next.effortAskedFor = nil }
        return next
    }

    private func done(
        _ setId: String, needsWeight: Bool, prompt: EffortPrompt, remote: Bool, at now: Int64
    ) -> WorkoutState? {
        guard let (item, set) = openSet(setId), hold == nil else { return nil }
        if remote, let last = lastDoneAt, now >= last, now - last < Self.remoteGuardMs { return nil }
        var actual = set.actual ?? TrainingSetActual()
        let missing = item.mode == TrainingValue.Mode.reps ? actual.reps == nil : (actual.seconds ?? 0) == 0
        if missing || (needsWeight && actual.kg == nil) { return nil }
        if item.mode == TrainingValue.Mode.seconds, item.perSide {
            if let leftDone, leftDone.setId == setId {
                actual.secondsRight = actual.seconds
                actual.seconds = leftDone.seconds
            } else if actual.secondsRight == nil {
                // Only a set taken back has a time of its own for the right side.
                actual.secondsRight = actual.seconds
            }
        }
        return closing(setId, actual: actual, at: now, prompt: prompt)
    }

    private func adjusted(_ setId: String, _ field: WorkoutField, by delta: Double, signed: Bool) -> WorkoutState? {
        guard let (_, set) = openSet(setId) else { return nil }
        let before = set.actual?[field]
        let value = (((before ?? 0) + delta) * 1000 + 0.5).rounded(.down) / 1000
        let next = signed ? value : max(0, value)
        return next == before ? nil : edited(setId, [field: next])
    }

    private func undone(_ setId: String) -> WorkoutState? {
        guard let (_, set) = findSet(setId), !set.isOpen else { return nil }
        var next = mapSet(setId) {
            $0.status = TrainingValue.Status.open
            $0.doneAt = nil
            $0.startedAt = nil
            $0.effort = nil
        }
        if next.rest?.setId == setId { next.rest = nil }
        if next.effortAskedFor == setId { next.effortAskedFor = nil }
        return next
    }

    private func removingSet(_ setId: String) -> WorkoutState? {
        guard let (item, set) = findSet(setId), !set.isDone else { return nil }
        let items = doc.items.compactMap { other -> TrainingItem? in
            guard other.id == item.id else { return other }
            var copy = other
            copy.sets.removeAll { $0.id == setId }
            return copy.sets.isEmpty ? nil : copy
        }
        return dropping([setId]).with(items: Self.withoutLoneGroups(items))
    }

    /// An exercise whose partners are gone is no superset any more.
    private static func withoutLoneGroups(_ items: [TrainingItem]) -> [TrainingItem] {
        items.map { item in
            guard item.group != nil, items.count(where: { $0.group == item.group }) == 1 else { return item }
            var copy = item
            copy.group = nil
            return copy
        }
    }

    private func removingItem(_ itemId: String) -> WorkoutState? {
        guard let item = findItem(itemId) else { return nil }
        let items = doc.items.compactMap { $0.id == itemId ? $0.withoutOpenSets : $0 }
        return dropping(item.sets.map(\.id)).with(items: Self.withoutLoneGroups(items))
    }

    private func movingItem(_ itemId: String, to index: Int) -> WorkoutState? {
        guard let from = doc.items.firstIndex(where: { $0.id == itemId }) else { return nil }
        let target = min(doc.items.count - 1, max(0, index))
        guard from != target else { return nil }
        var items = doc.items
        items.insert(items.remove(at: from), at: target)
        return with(items: items)
    }

    private func swapping(_ itemId: String, for item: TrainingItem) -> WorkoutState? {
        guard let old = findItem(itemId), findItem(item.id) == nil else { return nil }
        var added = item
        added.group = old.group
        let replacement = [old.withoutOpenSets, added].compactMap(\.self)
        var next = dropping(old.sets.filter { !$0.isDone }.map(\.id))
            .with(items: doc.items.flatMap { $0.id == itemId ? replacement : [$0] })
        next.pickedItemId = item.id
        return next
    }

    private func picking(_ itemId: String) -> WorkoutState? {
        guard let item = findItem(itemId), item.hasOpen, hold == nil else { return nil }
        return bumped { $0.pickedItemId = itemId }
    }

    private func extendingRest(by seconds: Int, at now: Int64) -> WorkoutState? {
        guard var running = rest, phase(at: now) == .resting else { return nil }
        let endsAt = max(now, WorkoutInstant.millis(running.endsAt) + Int64(seconds) * Self.secondMs)
        running.endsAt = WorkoutInstant.string(endsAt)
        return bumped { $0.rest = endsAt > now ? running : nil }
    }

    private func startingHold(_ setId: String, at now: Int64) -> WorkoutState? {
        guard let (item, set) = openSet(setId), hold == nil, item.mode != TrainingValue.Mode.reps else { return nil }
        let timed = item.mode == TrainingValue.Mode.seconds
        let right = leftDone?.setId == setId
        let seconds = (timed ? set.actual?.seconds : set.target?.seconds) ?? 0
        var next = right ? bumped { _ in } : mapSet(setId) { $0.startedAt = WorkoutInstant.string(now) }
        if !right { next.leftDone = nil }
        next.rest = nil
        next.hold = WorkoutHold(
            setId: setId,
            side: timed && item.perSide ? (right ? .right : .left) : nil,
            startedAt: WorkoutInstant.string(now),
            endsAt: seconds > 0 ? WorkoutInstant.string(now + Int64(seconds) * Self.secondMs) : nil
        )
        return next
    }

    private func stoppingHold(at now: Int64) -> WorkoutState? {
        guard let running = hold else { return nil }
        let seconds = Int((now - WorkoutInstant.millis(running.startedAt)) / Self.secondMs)
        return seconds < 1 ? bumped { $0.hold = nil } : ending(running, seconds: seconds, at: now)
    }

    private func finished(at end: String?, now: Int64) -> WorkoutState {
        let endedAt = max(WorkoutInstant.millis(startedAt) + Self.secondMs, end.map(WorkoutInstant.millis) ?? now)
        var next = with(items: doc.items.map { item in
            var copy = item
            for index in copy.sets.indices where !copy.sets[index].isDone {
                copy.sets[index].actual = nil
            }
            return copy
        })
        next.endedAt = WorkoutInstant.string(endedAt)
        next.rest = nil
        next.hold = nil
        next.leftDone = nil
        next.pickedItemId = nil
        return next
    }
}

// MARK: - Starting values

/// A done set of the last workout with an exercise.
struct WorkoutLastSet: Codable, Equatable, Sendable {
    let kind: String
    let actual: TrainingSetActual
}

struct WorkoutPrefill: Equatable, Sendable {
    /// Position among the sets of its kind.
    let index: Int
    let kind: String
    /// Lowest and highest repetitions of the plan.
    var range: [Int]?
    var plannedKg: Double?
    var plannedSeconds: Int?
    /// A weight the user accepted.
    var suggestedKg: Double?
    var last: [WorkoutLastSet] = []

    /// The values a set starts with.
    var values: TrainingSetActual {
        let before = last.filter { $0.kind == kind }
        let same = before.isEmpty ? nil : before[min(index, before.count - 1)].actual
        let kg = suggestedKg ?? plannedKg ?? same?.kg
        let low = range?.first
        let high = range.flatMap { $0.count > 1 ? $0[1] : nil }
        let reps: Int?
        if let lastReps = same?.reps, kg == same?.kg {
            reps = min(high ?? lastReps, max(low ?? lastReps, lastReps))
        } else {
            reps = low ?? same?.reps
        }
        return TrainingSetActual(kg: kg, reps: reps, seconds: plannedSeconds ?? same?.seconds)
    }
}

// MARK: - Effort

/// Effort is stored as repetitions left, 0 to 5 in half steps (5 means 5 or more). RPE is the
/// same value counted from 10. Pinned by `tests/fixtures/shared/training-effort.json`.
enum WorkoutEffort {
    private static let maxLeft = 5.0
    private static let rpeMax = 10.0

    static let choices: [Double] = [0, 1, 2, 3, 4, 5]

    static func fromInput(_ value: Double, scale: EffortScale) -> Double? {
        guard value.isFinite, (0 ... rpeMax).contains(value) else { return nil }
        let left = scale == .rpe ? rpeMax - value : value
        return min(maxLeft, (left * 2 + 0.5).rounded(.down) / 2)
    }

    /// "0" to "5+" repetitions left, or "10" to "≤5" as RPE.
    static func label(_ effort: Double, scale: EffortScale) -> String {
        if scale == .rpe { return effort >= maxLeft ? "≤5" : plain(rpeMax - effort) }
        return effort >= maxLeft ? "5+" : plain(effort)
    }

    private static func plain(_ value: Double) -> String {
        value == value.rounded() ? String(Int(value)) : String(value)
    }
}
