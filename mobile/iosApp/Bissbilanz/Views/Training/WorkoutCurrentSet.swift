import SwiftUI

/// The set that is to be done now: which exercise, its values, last time's, how hard the set
/// before was, all sets of the exercise, and what comes next.
struct WorkoutCurrentSet: View {
    let workout: WorkoutState
    let item: TrainingItem
    let set: TrainingSet
    let library: TrainingLibrary
    let scale: EffortScale
    let isWeightMissing: Bool
    let onDetails: () -> Void
    let onList: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            WorkoutSetHeader(workout: workout, item: item, set: set, library: library, onDetails: onDetails)
            if let hold = workout.hold {
                WorkoutHoldFigure(hold: hold)
            } else {
                WorkoutSetValues(item: item, set: set, library: library, isWeightMissing: isWeightMissing)
                    .id(set.id)
            }
            WorkoutLastTimeRow(item: item, workoutId: workout.id, library: library, onOpen: onDetails)
            WorkoutLatestEffort(workout: workout, library: library, scale: scale)
            WorkoutSetList(item: item, current: set, isExtraWeight: library.hasExtraWeight(item), scale: scale)
                .padding(.top, Ledger.Metric.blockGap)
            WorkoutNextRow(workout: workout, item: item, library: library, onOpen: onList)
                .padding(.top, Ledger.Metric.sectionGap)
        }
    }
}

private struct WorkoutSetHeader: View {
    let workout: WorkoutState
    let item: TrainingItem
    let set: TrainingSet
    let library: TrainingLibrary
    let onDetails: () -> Void

    private var position: String {
        let position = TrainingFormat.position(of: set, in: item)
        let text = set.isWarmup
            ? L10n.trainingWarmupOf(position.number, position.count)
            : L10n.trainingSetOf(position.number, position.count)
        return item.group == nil ? text : "\(text) · \(L10n.trainingSuperset)"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 2) {
                Text(L10n.trainingExerciseOf(
                    (workout.doc.items.firstIndex { $0.id == item.id } ?? 0) + 1, workout.doc.items.count
                ))
                .ledgerType(.eyebrow)
                .foregroundStyle(Ledger.secondary)
                Button(action: onDetails) {
                    LedgerTitle(library.name(of: item), type: .titleLarge)
                }
                .buttonStyle(.ledgerPress)
                .accessibilityIdentifier("workout.exercise")
            }
            VStack(alignment: .leading, spacing: 8) {
                Text(ChatNumberStyle.styled(position, type: .bodyDense))
                    .foregroundStyle(Ledger.ink)
                TrainingSetTicks(sets: item.sets, currentId: set.id)
                if let note = item.note {
                    LedgerFormNote(note)
                }
            }
        }
    }
}

/// The running hold, large: what is left of it, or how long it lasts so far.
private struct WorkoutHoldFigure: View {
    let hold: WorkoutHold

    private var label: String {
        switch hold.side {
        case .left: L10n.trainingLeft
        case .right: L10n.trainingRight
        case nil: L10n.trainingTime
        }
    }

    private var seconds: Int {
        if let end = hold.endsAt {
            return Int(WorkoutInstant.date(end).timeIntervalSince(AppClock.now).rounded(.up))
        }
        return Int(AppClock.now.timeIntervalSince(WorkoutInstant.date(hold.startedAt)))
    }

    var body: some View {
        VStack(spacing: 4) {
            Text(label)
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
            TimelineView(.periodic(from: WorkoutInstant.date(hold.startedAt), by: 0.5)) { _ in
                Text(TrainingFormat.clock(seconds))
                    .ledgerType(.display)
                    .foregroundStyle(Ledger.ink)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 32)
        .accessibilityElement(children: .combine)
    }
}

/// The steppers of the open set: weight and repetitions, seconds, or minutes.
private struct WorkoutSetValues: View {
    let item: TrainingItem
    let set: TrainingSet
    let library: TrainingLibrary
    let isWeightMissing: Bool

    @Environment(WorkoutStore.self) private var workoutStore
    /// Extra weight was asked for or is being changed, though it may be empty or 0 on the way.
    @State private var addsWeight = false

    private var isExtra: Bool {
        library.hasExtraWeight(item)
    }

    private var kg: Double? {
        self.set.actual?.kg
    }

    private var takesWeight: Bool {
        item.mode == TrainingValue.Mode.reps || item.mode == TrainingValue.Mode.seconds
    }

    private var showsWeight: Bool {
        takesWeight && (!isExtra || (kg ?? 0) != 0 || addsWeight)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if showsWeight { weight }
            switch item.mode {
            case TrainingValue.Mode.reps: reps
            case TrainingValue.Mode.seconds: seconds
            default: minutes
            }
            if takesWeight, !showsWeight {
                Button { addsWeight = true } label: {
                    LedgerAddRowLabel(title: L10n.trainingAddExtraWeight)
                }
                .buttonStyle(.ledgerPress)
            }
        }
    }

    private var weightHint: String? {
        if isWeightMissing { return L10n.trainingEnterWeight }
        return isExtra ? L10n.trainingExtraWeightHint : nil
    }

    private var weight: some View {
        TrainingStepper(
            label: isExtra ? L10n.trainingExtraWeight : L10n.trainingWeight,
            value: kg,
            step: library[item.exerciseId]?.info.weightStepKg ?? library.catalog.rules.weightStep("other"),
            unit: L10n.ledgerKgUnit,
            hint: weightHint,
            kind: isExtra ? .signed : .decimal,
            isMissing: isWeightMissing,
            onStep: {
                addsWeight = true
                adjust(.kg, by: $0, signed: isExtra)
            },
            onType: {
                addsWeight = true
                enter(.kg, $0)
            }
        )
    }

    private var reps: some View {
        TrainingStepper(
            label: item.perSide ? L10n.trainingRepsPerSide : L10n.trainingRepsLabel,
            value: set.actual?.reps.map(Double.init),
            step: 1,
            onStep: { adjust(.reps, by: $0) },
            onType: { enter(.reps, $0?.rounded()) }
        )
    }

    private var seconds: some View {
        TrainingStepper(
            label: L10n.trainingTime,
            value: set.actual?.seconds.map(Double.init),
            step: 5,
            unit: L10n.trainingSecondsUnit,
            onStep: { adjust(.seconds, by: $0) },
            onType: { enter(.seconds, $0?.rounded()) }
        )
    }

    private var minutes: some View {
        TrainingStepper(
            label: L10n.trainingTime,
            value: set.actual?.seconds.map { (Double($0) / 6).rounded() / 10 },
            step: 1,
            unit: L10n.trainingMinutesUnit,
            kind: .decimal,
            onStep: { adjust(.seconds, by: $0 * 60) },
            onType: { minutes in enter(.seconds, minutes.map { ($0 * 60).rounded() }) }
        )
    }

    private func adjust(_ field: WorkoutField, by delta: Double, signed: Bool = false) {
        workoutStore.dispatch(.adjust(setId: set.id, field: field, delta: delta, signed: signed))
    }

    private func enter(_ field: WorkoutField, _ value: Double?) {
        workoutStore.dispatch(.edit(setId: set.id, values: [field: value]))
    }
}

/// The work sets of the last workout with this exercise.
private struct WorkoutLastTimeRow: View {
    let item: TrainingItem
    let workoutId: String
    let library: TrainingLibrary
    let onOpen: () -> Void

    @Environment(TrainingRepository.self) private var trainingRepository

    private var text: String? {
        guard let last = trainingRepository.lastTime(item.exerciseId, except: workoutId) else {
            return L10n.trainingFirstTime
        }
        let work = last.sets.filter { $0.kind == TrainingValue.Kind.work }.map(\.actual)
        guard !work.isEmpty else { return nil }
        return TrainingFormat.sets(work, mode: item.mode, isExtra: library.hasExtraWeight(item))
    }

    var body: some View {
        if let text {
            Button(action: onOpen) {
                TrainingRow(title: L10n.trainingLastTime, subtitle: text)
            }
            .buttonStyle(.ledgerPress)
        }
    }
}

/// "Reps left" of the set just done: the open question, or the last answer to tap again.
private struct WorkoutLatestEffort: View {
    let workout: WorkoutState
    let library: TrainingLibrary
    let scale: EffortScale

    @Environment(WorkoutStore.self) private var workoutStore
    @State private var openFor: String?

    private var latest: (item: TrainingItem, set: TrainingSet)? {
        workout.doc.items.filter { $0.mode == TrainingValue.Mode.reps }
            .flatMap { item in item.sets.map { (item: item, set: $0) } }
            .filter { $0.set.isDone && $0.set.isWork }
            .max { ($0.set.doneAt ?? "") < ($1.set.doneAt ?? "") }
    }

    private func label(_ entry: (item: TrainingItem, set: TrainingSet)) -> String {
        "\(library.name(of: entry.item)), \(TrainingFormat.setLabel(entry.set, in: entry.item))"
    }

    var body: some View {
        let latest = self.latest
        let asked = workout.effortAskedFor.flatMap { workout.findSet($0) }
        if let shown = asked ?? latest.flatMap({ $0.set.id == openFor ? $0 : nil }) {
            TrainingEffortPicker(value: shown.set.effort, scale: scale, context: label(shown)) { value in
                workoutStore.dispatch(.effort(setId: shown.set.id, value: value))
                openFor = nil
            }
            .padding(.top, Ledger.Metric.sectionGap)
        } else if let latest {
            Button { openFor = latest.set.id } label: {
                TrainingRow(
                    title: scale == .rpe ? L10n.trainingRpe : L10n.trainingRepsLeft,
                    subtitle: label(latest),
                    value: latest.set.effort.map { WorkoutEffort.label($0, scale: scale) } ?? "–"
                )
            }
            .buttonStyle(.ledgerPress)
        }
    }
}

/// Every set of the exercise, to look at and to correct.
private struct WorkoutSetList: View {
    let item: TrainingItem
    let current: TrainingSet
    let isExtraWeight: Bool
    let scale: EffortScale

    @Environment(WorkoutStore.self) private var workoutStore
    @State private var openSet: String?

    var body: some View {
        TrainingSection(title: L10n.trainingSets) {
            ForEach(item.sets) { set in
                TrainingSetRow(
                    set: set,
                    item: item,
                    isExtraWeight: isExtraWeight,
                    scale: scale,
                    isCurrent: set.id == current.id,
                    isOpen: openSet == set.id,
                    onToggle: { openSet = openSet == set.id ? nil : set.id },
                    onEvent: { workoutStore.dispatch($0) },
                    actions: { actions(for: set) }
                )
            }
            HStack(spacing: 20) {
                LedgerSectionAction(title: L10n.trainingAddSet, systemImage: "plus") {
                    add(TrainingValue.Kind.work)
                }
                if item.mode == TrainingValue.Mode.reps {
                    LedgerSectionAction(title: L10n.trainingAddWarmup) { add(TrainingValue.Kind.warmup) }
                }
            }
            .padding(.leading, -8)
            .frame(minHeight: Ledger.Metric.touchTarget)
        }
    }

    @ViewBuilder
    private func actions(for set: TrainingSet) -> some View {
        if set.isOpen {
            Button(L10n.trainingSkipSet) { workoutStore.dispatch(.skipSet(setId: set.id)) }
                .buttonStyle(.ledgerSecondary)
            Button(L10n.trainingRemoveSet, role: .destructive) { workoutStore.dispatch(.removeSet(setId: set.id)) }
                .buttonStyle(.ledgerSecondary)
        } else {
            Button(L10n.trainingNotDone) { workoutStore.dispatch(.undo(setId: set.id)) }
                .buttonStyle(.ledgerSecondary)
        }
    }

    private func add(_ kind: String) {
        workoutStore.dispatch(.addSet(itemId: item.id, setId: TrainingValue.newId(), kind: kind))
    }
}

/// The exercise after this one; opens the list of all of them.
private struct WorkoutNextRow: View {
    let workout: WorkoutState
    let item: TrainingItem
    let library: TrainingLibrary
    let onOpen: () -> Void

    private var following: TrainingItem? {
        let items = workout.doc.items
        let position = items.firstIndex { $0.id == item.id } ?? 0
        return items.dropFirst(position + 1).first(where: \.hasOpen) ?? items.prefix(position).first(where: \.hasOpen)
    }

    var body: some View {
        let following = self.following
        Button(action: onOpen) {
            TrainingRow(
                title: following.map { "\(L10n.trainingNext): \(library.name(of: $0))" } ?? L10n.trainingAllExercises,
                subtitle: following.map { L10n.trainingSetCount($0.sets.count) }
            )
        }
        .buttonStyle(.ledgerPress)
        .accessibilityIdentifier("workout.next")
    }
}
