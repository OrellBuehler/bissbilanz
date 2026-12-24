import SwiftUI

/// Makes an exercise the catalogue does not have, or changes `exercise`.
struct OwnExerciseSheet: View {
    private static let longestName = 100
    private static let largestWeightStep = 100.0

    let library: TrainingLibrary
    let exercise: TrainingExercise?
    let onSaved: (TrainingExercise) -> Void

    @Environment(TrainingRepository.self) private var trainingRepository
    @Environment(\.dismiss) private var dismiss
    @State private var name: String
    @State private var equipment: String
    @State private var mode: String
    @State private var perSide: Bool
    @State private var weightStep: Double?
    @State private var shares: [String: Double]
    @State private var isNameMissing = false
    @FocusState private var isNameFocused: Bool

    init(
        library: TrainingLibrary,
        exercise: TrainingExercise?,
        name: String = "",
        onSaved: @escaping (TrainingExercise) -> Void
    ) {
        self.library = library
        self.exercise = exercise
        self.onSaved = onSaved
        _name = State(initialValue: exercise?.name ?? String(name.prefix(Self.longestName)))
        _equipment = State(initialValue: exercise?.doc.equipment ?? "barbell")
        _mode = State(initialValue: exercise?.doc.mode ?? TrainingValue.Mode.reps)
        _perSide = State(initialValue: exercise?.doc.perSide ?? false)
        _weightStep = State(initialValue: exercise?.doc.weightStepKg)
        _shares = State(initialValue: exercise?.doc.contributions ?? [:])
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Ledger.Metric.blockGap) {
                    LedgerScreenHeader(
                        title: exercise == nil ? L10n.trainingNewExercise : L10n.trainingEditExercise
                    ) {
                        Button(L10n.close) { dismiss() }
                            .buttonStyle(.ledgerQuiet)
                    }
                    nameField
                    details
                    TrainingMuscleChoice(library: library, shares: $shares)
                }
                .padding(.top, 14)
                .padding(.bottom, Ledger.Metric.screenPadding)
                .ledgerScreenPadding()
            }
            .keyboardDismissable()
            .toolbar(.hidden, for: .navigationBar)
            .safeAreaInset(edge: .bottom) {
                LedgerBottomBar {
                    Button(L10n.trainingSave, action: save)
                        .buttonStyle(.ledgerPrimaryWide)
                        .controlSize(.large)
                }
            }
        }
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
    }

    private var nameField: some View {
        VStack(alignment: .leading, spacing: 6) {
            LedgerLabeledField(L10n.trainingName) {
                TextField(L10n.trainingName, text: $name)
                    .focused($isNameFocused)
                    .submitLabel(.done)
                    .accessibilityIdentifier("training.exerciseName")
            }
            if isNameMissing {
                LedgerFormNote(L10n.trainingNameMissing, tint: Ledger.destructive)
            }
        }
        .onChange(of: name) { _, typed in
            isNameMissing = false
            if typed.count > Self.longestName { name = String(typed.prefix(Self.longestName)) }
        }
    }

    private var details: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerChoiceRow(
                L10n.trainingFilterEquipment,
                selection: $equipment,
                options: TrainingFormat.equipmentIds,
                title: { TrainingFormat.equipment($0) }
            )
            LedgerChoiceRow(
                L10n.trainingMeasuredIn,
                selection: $mode,
                options: [TrainingValue.Mode.reps, TrainingValue.Mode.seconds],
                title: { $0 == TrainingValue.Mode.seconds ? L10n.trainingModeSeconds : L10n.trainingModeReps }
            )
            LedgerToggleRow(L10n.trainingPerSide, isOn: $perSide)
            TrainingNumberRow(
                label: L10n.trainingWeightStep,
                value: weightStep,
                suffix: L10n.ledgerKgUnit,
                largest: Self.largestWeightStep,
                prompt: TrainingFormat.number(library.catalog.rules.weightStep(equipment)),
                onChange: { weightStep = $0 }
            )
        }
    }

    private func save() {
        let kept = name.trimmingCharacters(in: .whitespacesAndNewlines)
        isNameMissing = kept.isEmpty
        guard !isNameMissing else {
            isNameFocused = true
            return
        }
        let saved = TrainingExercise(
            id: exercise?.id ?? TrainingValue.newId(),
            name: kept,
            archived: exercise?.archived ?? false,
            doc: TrainingExerciseDoc(
                equipment: equipment,
                mode: mode,
                perSide: perSide,
                contributions: shares,
                alsoInvolved: exercise?.doc.alsoInvolved ?? [],
                weightStepKg: weightStep.flatMap { $0 > 0 ? $0 : nil }
            )
        )
        trainingRepository.save(saved)
        onSaved(saved)
        dismiss()
    }
}

/// The muscles of an own exercise: a tap makes one a main muscle, the next a helper, the third
/// takes it out again.
private struct TrainingMuscleChoice: View {
    let library: TrainingLibrary
    @Binding var shares: [String: Double]

    var body: some View {
        TrainingSection(title: L10n.trainingMuscles) {
            LedgerFormNote(L10n.trainingMusclesHint)
                .padding(.top, 10)
                .padding(.bottom, 12)
            TrainingFlow {
                ForEach(library.catalog.muscles.filter { $0.parent == nil }) { muscle in
                    TrainingMuscleChip(name: library.muscleName(muscle.id), share: shares[muscle.id]) {
                        shares[muscle.id] = next(after: shares[muscle.id])
                    }
                }
            }
        }
    }

    private func next(after share: Double?) -> Double? {
        switch share {
        case nil: TrainingEntry.mainShare
        case TrainingEntry.mainShare: TrainingEntry.helperShare
        default: nil
        }
    }
}

private struct TrainingMuscleChip: View {
    let name: String
    let share: Double?
    let action: () -> Void

    private var isMain: Bool {
        share == TrainingEntry.mainShare
    }

    private var color: Color {
        guard share != nil else { return Ledger.secondary }
        return isMain ? Ledger.onInk : Ledger.ink
    }

    private var fill: Color {
        guard share != nil else { return Ledger.ground }
        return isMain ? Ledger.ink : Ledger.raised
    }

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous)
        Button(action: action) {
            HStack(spacing: 6) {
                Text(name)
                    .ledgerType(.tab)
                if share != nil {
                    Text(isMain ? L10n.trainingMain : L10n.trainingHelper)
                        .ledgerType(.caption)
                }
            }
            .foregroundStyle(color)
            .padding(.horizontal, 12)
            .frame(minHeight: Ledger.Metric.touchTarget)
            .background(fill, in: shape)
            .overlay {
                shape.strokeBorder(share == nil ? Ledger.hairline : Ledger.ink, lineWidth: Ledger.Metric.rule)
            }
            .contentShape(shape)
        }
        .buttonStyle(.ledgerPress)
        .accessibilityAddTraits(share == nil ? [] : .isSelected)
    }
}
