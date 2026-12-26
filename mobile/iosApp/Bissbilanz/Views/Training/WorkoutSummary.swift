import SwiftUI

/// What was done so far, the effort questions still open, and the notes; shown before finishing.
struct WorkoutSummary: View {
    let workout: WorkoutState
    let library: TrainingLibrary
    let effort: TrainingEffortSettings
    let onEvent: (WorkoutEvent) -> Void
    let onAdd: () -> Void
    let onPick: (String) -> Void

    @Environment(WorkoutStore.self) private var workoutStore

    var body: some View {
        VStack(alignment: .leading, spacing: Ledger.Metric.blockGap) {
            WorkoutSummaryFigure(workout: workout)
            WorkoutSummaryEffort(workout: workout, library: library, effort: effort, onEvent: onEvent)
            WorkoutSummaryExercises(
                workout: workout, library: library, scale: effort.scale, onEvent: onEvent, onAdd: onAdd, onPick: onPick
            )
            WorkoutNotes(notes: workout.doc.notes) { workoutStore.setNotes($0) }
        }
    }
}

private struct WorkoutSummaryFigure: View {
    let workout: WorkoutState

    var body: some View {
        let sets = workout.doc.items.flatMap(\.sets)
        let done = sets.count(where: \.isDone)
        let open = sets.count(where: \.isOpen)
        VStack(alignment: .leading, spacing: 6) {
            WorkoutElapsed(startedAt: workout.startedAt)
                .ledgerType(.display)
                .foregroundStyle(Ledger.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.5)
            Text(ChatNumberStyle.styled(L10n.trainingSetCount(done), type: .label))
                .foregroundStyle(Ledger.secondary)
            if done == 0 {
                LedgerFormNote(L10n.trainingNothingDone)
            } else if open > 0 {
                LedgerFormNote(L10n.trainingOpenSets(open))
            }
        }
    }
}

/// The questions stay listed once answered, until the summary is left, so a tap can be corrected.
private struct WorkoutSummaryEffort: View {
    let workout: WorkoutState
    let library: TrainingLibrary
    let effort: TrainingEffortSettings
    let onEvent: (WorkoutEvent) -> Void

    @State private var asked: [String] = []

    private var questions: [(item: TrainingItem, set: TrainingSet)] {
        asked.compactMap { workout.findSet($0) }.filter(\.set.isDone)
    }

    var body: some View {
        let missing = workout.unansweredEffort(effort.prompt)
        let questions = self.questions
        VStack(alignment: .leading, spacing: 0) {
            if !questions.isEmpty {
                TrainingSection(title: effort.scale == .rpe ? L10n.trainingRpe : L10n.trainingRepsLeft) {
                    VStack(alignment: .leading, spacing: 20) {
                        ForEach(questions, id: \.set.id) { entry in
                            TrainingEffortPicker(
                                value: entry.set.effort, scale: effort.scale, context: context(of: entry)
                            ) { onEvent(.effort(setId: entry.set.id, value: $0)) }
                        }
                    }
                    .padding(.top, 14)
                }
            }
        }
        .onChange(of: missing, initial: true) { _, missing in
            asked += missing.filter { !asked.contains($0) }
        }
    }

    private func context(of entry: (item: TrainingItem, set: TrainingSet)) -> String {
        "\(library.name(of: entry.item)), \(TrainingFormat.setLabel(entry.set, in: entry.item))"
    }
}

private struct WorkoutSummaryExercises: View {
    let workout: WorkoutState
    let library: TrainingLibrary
    let scale: EffortScale
    let onEvent: (WorkoutEvent) -> Void
    let onAdd: () -> Void
    let onPick: (String) -> Void

    /// An exercise without open sets unfolds here, so its last set can be corrected too.
    @State private var unfolded: String?

    var body: some View {
        TrainingSection(title: L10n.trainingExercises) {
            ForEach(workout.doc.items) { item in
                Button {
                    if item.hasOpen {
                        onPick(item.id)
                    } else {
                        unfolded = unfolded == item.id ? nil : item.id
                    }
                } label: { row(item) }
                    .buttonStyle(.ledgerPress)
                if unfolded == item.id, !item.hasOpen {
                    WorkoutClosedSets(
                        item: item, isExtraWeight: library.hasExtraWeight(item), scale: scale, onEvent: onEvent
                    )
                }
            }
            Button(action: onAdd) { LedgerAddRowLabel(title: L10n.trainingAddExercise) }
                .buttonStyle(.ledgerPress)
        }
    }

    private func row(_ item: TrainingItem) -> some View {
        let done = item.sets.filter(\.isDone).compactMap(\.actual)
        return TrainingRow(
            title: library.name(of: item),
            subtitle: done.isEmpty
                ? L10n.trainingStatusOpen
                : TrainingFormat.sets(done, mode: item.mode, isExtra: library.hasExtraWeight(item)),
            value: "\(done.count) / \(item.sets.count)"
        )
    }
}

private struct WorkoutClosedSets: View {
    let item: TrainingItem
    let isExtraWeight: Bool
    let scale: EffortScale
    let onEvent: (WorkoutEvent) -> Void

    @State private var openSet: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(item.sets) { set in
                TrainingSetRow(
                    set: set,
                    item: item,
                    isExtraWeight: isExtraWeight,
                    scale: scale,
                    isOpen: openSet == set.id,
                    onToggle: { openSet = openSet == set.id ? nil : set.id },
                    onEvent: onEvent
                ) {
                    Button(L10n.trainingNotDone) { onEvent(.undo(setId: set.id)) }
                        .buttonStyle(.ledgerSecondary)
                }
            }
            Button {
                onEvent(.addSet(itemId: item.id, setId: TrainingValue.newId(), kind: TrainingValue.Kind.work))
            } label: { LedgerAddRowLabel(title: L10n.trainingAddSet) }
                .buttonStyle(.ledgerPress)
        }
        .padding(.leading, 16)
        .padding(.bottom, 12)
    }
}

/// The notes of a workout, stored as they are typed.
struct WorkoutNotes: View {
    /// What the server takes.
    private static let longest = 4000

    let notes: String?
    let onChange: (String?) -> Void

    @State private var text: String

    init(notes: String?, onChange: @escaping (String?) -> Void) {
        self.notes = notes
        self.onChange = onChange
        _text = State(initialValue: notes ?? "")
    }

    var body: some View {
        LedgerTextAreaSection(L10n.trainingNotes, text: $text)
            .onChange(of: text) { _, typed in
                let kept = String(typed.prefix(Self.longest))
                if kept != typed { text = kept }
                onChange(kept.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : kept)
            }
    }
}
