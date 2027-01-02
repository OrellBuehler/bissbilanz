import SwiftUI

/// How an exercise is done, which muscles it works, and its last workouts.
struct ExerciseDetails: View {
    private static let pastShown = 5

    let exerciseId: String
    let library: TrainingLibrary
    /// nil where a workout cannot be opened, over the running one.
    var onOpenSession: ((String) -> Void)?

    @Environment(TrainingRepository.self) private var trainingRepository
    @State private var howTo: TrainingText?

    var body: some View {
        VStack(alignment: .leading, spacing: Ledger.Metric.blockGap) {
            if let howTo {
                TrainingSection(title: L10n.trainingHowTo) {
                    Text(howTo.text(library.language))
                        .ledgerType(.body)
                        .foregroundStyle(Ledger.ink)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.top, 12)
                }
            }
            if let entry = library[exerciseId], entry.info.mode != TrainingValue.Mode.cardio {
                ExerciseMuscles(entry: entry, library: library)
            }
            ExercisePast(times: past, entry: library[exerciseId], onOpenSession: onOpenSession)
        }
        .task(id: exerciseId) { await loadHowTo() }
    }

    private var past: [TrainingLastTime] {
        let sessions = trainingRepository.sessions ?? []
        return Array(sessions.lazy.compactMap { $0.lastSets(of: exerciseId) }.prefix(Self.pastShown))
    }

    private func loadHowTo() async {
        do {
            howTo = try await TrainingAssets.shared.howTo()[exerciseId]
        } catch {
            ErrorReporter.capture(error, context: ["operation": "ExerciseDetails.loadHowTo"])
        }
    }
}

private struct ExerciseMuscles: View {
    let entry: TrainingEntry
    let library: TrainingLibrary

    private var basis: String? {
        switch library.catalog.exerciseById[entry.id]?.basis {
        case "study": L10n.trainingBasisStudy
        case "anatomy": L10n.trainingBasisAnatomy
        case "convention": L10n.trainingBasisConvention
        default: nil
        }
    }

    var body: some View {
        let main = library.muscleNames(of: entry, main: true)
        let helpers = library.muscleNames(of: entry, main: false)
        TrainingSection(title: L10n.trainingMuscles) {
            row(L10n.trainingMainMuscles, main)
            row(main.isEmpty ? L10n.trainingMuscles : L10n.trainingHelperMuscles, helpers)
            row(L10n.trainingAlsoInvolved, library.muscleNames(entry.alsoInvolved))
            LedgerValueRow(
                label: L10n.trainingFilterEquipment,
                value: TrainingFormat.equipment(entry.info.equipment),
                isNumeric: false
            )
            if let basis {
                LedgerFormNote(basis)
                    .padding(.top, 10)
            }
        }
    }

    @ViewBuilder
    private func row(_ label: String, _ names: String) -> some View {
        if !names.isEmpty {
            TrainingRow(title: label, subtitle: names, subtitleLines: 4)
        }
    }
}

private struct ExercisePast: View {
    let times: [TrainingLastTime]
    let entry: TrainingEntry?
    let onOpenSession: ((String) -> Void)?

    var body: some View {
        TrainingSection(title: L10n.trainingPastSets) {
            ForEach(times, id: \.sessionId) { time in
                if let onOpenSession {
                    Button { onOpenSession(time.sessionId) } label: { row(time) }
                        .buttonStyle(.ledgerPress)
                } else {
                    row(time)
                }
            }
            if times.isEmpty {
                LedgerFormNote(L10n.trainingNeverDone)
                    .padding(.vertical, 12)
            }
        }
    }

    private func row(_ time: TrainingLastTime) -> some View {
        TrainingRow(
            title: LedgerDateFormat.relativeDay(isoDay: time.date),
            subtitle: TrainingFormat.sets(
                time.sets.filter { $0.kind == TrainingValue.Kind.work }.map(\.actual),
                mode: entry?.info.mode ?? TrainingValue.Mode.reps,
                isExtra: entry?.info.extraWeight ?? false
            )
        )
    }
}

/// The exercise behind the running set: its rest, weight step and note to change, then what the
/// catalogue says.
struct WorkoutItemSheet: View {
    private static let rests = [0, 30, 45, 60, 90, 120, 150, 180, 240, 300]
    private static let weightSteps = [0.5, 1, 1.25, 2, 2.5, 4, 5, 10]
    /// What the server takes.
    private static let longestNote = 1000

    let item: TrainingItem
    let library: TrainingLibrary
    let onEvent: (WorkoutEvent) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var note: String

    init(item: TrainingItem, library: TrainingLibrary, onEvent: @escaping (WorkoutEvent) -> Void) {
        self.item = item
        self.library = library
        self.onEvent = onEvent
        _note = State(initialValue: item.note ?? "")
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Ledger.Metric.blockGap) {
                    LedgerScreenHeader(title: library.name(of: item)) {
                        Button(L10n.close) { dismiss() }
                            .buttonStyle(.ledgerQuiet)
                    }
                    settings
                    ExerciseDetails(exerciseId: item.exerciseId, library: library)
                }
                .padding(.top, 14)
                .padding(.bottom, Ledger.Metric.screenPadding)
                .ledgerScreenPadding()
            }
            .keyboardDismissable()
            .toolbar(.hidden, for: .navigationBar)
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }

    private var settings: some View {
        VStack(alignment: .leading, spacing: 14) {
            if item.mode != TrainingValue.Mode.cardio { choices }
            LedgerLabeledField(L10n.trainingNote) {
                TextField(L10n.trainingNote, text: $note, prompt: ledgerPrompt(L10n.trainingNotePlaceholder))
                    .submitLabel(.done)
            }
            .onChange(of: note) { _, typed in
                let kept = String(typed.prefix(Self.longestNote))
                if kept != typed { note = kept }
                let trimmed = kept.trimmingCharacters(in: .whitespacesAndNewlines)
                onEvent(.setNote(itemId: item.id, note: trimmed.isEmpty ? nil : trimmed))
            }
        }
    }

    private var choices: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerChoiceRow(
                L10n.trainingRestBetween,
                selection: Binding(
                    get: { item.restSec },
                    set: { onEvent(.setRest(itemId: item.id, restSec: $0)) }
                ),
                options: Self.rests.contains(item.restSec) ? Self.rests : (Self.rests + [item.restSec]).sorted(),
                isNumeric: item.restSec > 0,
                title: { $0 == 0 ? L10n.trainingNoRest : TrainingFormat.clock($0) }
            )
            // An own exercise has the step in its own form.
            if let info = library[item.exerciseId]?.info, !info.own { weightStepRow(info) }
        }
    }

    private func weightStepRow(_ info: TrainingExerciseInfo) -> some View {
        let step = item.weightStep(info)
        return LedgerChoiceRow(
            L10n.trainingWeightStep,
            selection: Binding(
                get: { step },
                set: { onEvent(.setWeightStep(itemId: item.id, kg: $0 == info.weightStepKg ? nil : $0)) }
            ),
            options: Self.weightSteps.contains(step) ? Self.weightSteps : (Self.weightSteps + [step]).sorted(),
            isNumeric: true,
            title: { TrainingFormat.weight($0, isExtra: false) }
        )
    }
}
