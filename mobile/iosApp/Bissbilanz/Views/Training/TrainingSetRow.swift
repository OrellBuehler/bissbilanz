import SwiftUI

/// One set as a ledger line. Open, it unfolds its values, how hard it was and its actions
/// (skip, remove, not done) in the raised block.
struct TrainingSetRow<Actions: View>: View {
    let set: TrainingSet
    let item: TrainingItem
    let isExtraWeight: Bool
    let scale: EffortScale
    var isCurrent = false
    let isOpen: Bool
    /// nil while the workout can only be read.
    let onToggle: (() -> Void)?
    let onEvent: (WorkoutEvent) -> Void
    @ViewBuilder let actions: Actions

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let onToggle {
                Button(action: onToggle) { row }
                    .buttonStyle(.ledgerPress)
            } else {
                row
            }
            if isOpen {
                LedgerExpandedRow {
                    TrainingSetFields(set: set, item: item, isExtraWeight: isExtraWeight) { field, value in
                        onEvent(.edit(setId: set.id, values: [field: value]))
                    }
                    if item.mode == TrainingValue.Mode.reps, set.isWork, set.isDone {
                        TrainingEffortPicker(value: set.effort, scale: scale) {
                            onEvent(.effort(setId: set.id, value: $0))
                        }
                    }
                    TrainingFlow {
                        actions
                        Button(L10n.close) { onToggle?() }
                            .buttonStyle(.ledgerQuiet)
                    }
                }
                .padding(.bottom, 8)
            }
        }
    }

    private var row: some View {
        TrainingRow(
            title: TrainingFormat.setLabel(set, in: item),
            subtitle: set.effort.map { TrainingFormat.effort($0, scale: scale) },
            value: value,
            valueColor: set.isDone ? Ledger.ink : Ledger.secondary,
            titleType: isCurrent ? .button : .bodyDense,
            divider: !isOpen
        )
        .accessibilityValue(status)
    }

    private var value: String {
        if set.status == TrainingValue.Status.skipped { return L10n.trainingStatusSkipped }
        guard let actual = set.actual, actual.reps != nil || actual.seconds != nil else { return "–" }
        return TrainingFormat.sets([actual], mode: item.mode, isExtra: isExtraWeight)
    }

    private var status: String {
        switch set.status {
        case TrainingValue.Status.done: L10n.trainingStatusDone
        case TrainingValue.Status.skipped: L10n.trainingStatusSkipped
        default: L10n.trainingStatusOpen
        }
    }
}

/// The values of a set as number fields. An emptied one keeps its value, except the weight and
/// the distance, which a set can do without.
private struct TrainingSetFields: View {
    /// What the server takes.
    private static let longestKm = 1000.0

    let set: TrainingSet
    let item: TrainingItem
    let isExtraWeight: Bool
    let onEdit: (WorkoutField, Double?) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if item.mode != TrainingValue.Mode.cardio {
                TrainingNumberRow(
                    label: isExtraWeight ? L10n.trainingExtraWeight : L10n.trainingWeight,
                    value: set.actual?.kg,
                    supportingText: isExtraWeight ? L10n.trainingExtraWeightHint : nil,
                    suffix: L10n.ledgerKgUnit,
                    kind: isExtraWeight ? .signed : .decimal
                ) { onEdit(.kg, $0) }
            }
            switch item.mode {
            case TrainingValue.Mode.reps: reps
            case TrainingValue.Mode.seconds: seconds
            default: cardio
            }
        }
    }

    private var reps: some View {
        TrainingNumberRow(
            label: item.perSide ? L10n.trainingRepsPerSide : L10n.trainingRepsLabel,
            value: set.actual?.reps.map(Double.init),
            kind: .whole,
            divider: false
        ) { whole(.reps, $0) }
    }

    @ViewBuilder private var seconds: some View {
        let hasBothSides = item.perSide && set.isDone
        TrainingNumberRow(
            label: item.perSide ? L10n.trainingLeft : L10n.trainingTime,
            value: set.actual?.seconds.map(Double.init),
            suffix: L10n.trainingSecondsUnit,
            kind: .whole,
            divider: hasBothSides
        ) { whole(.seconds, $0) }
        if hasBothSides {
            TrainingNumberRow(
                label: L10n.trainingRight,
                value: set.actual?.secondsRight.map(Double.init),
                suffix: L10n.trainingSecondsUnit,
                kind: .whole,
                divider: false
            ) { whole(.secondsRight, $0) }
        }
    }

    @ViewBuilder private var cardio: some View {
        TrainingNumberRow(
            label: L10n.trainingTime,
            value: set.actual?.seconds.map { Double($0) / 60 },
            suffix: L10n.trainingMinutesUnit
        ) { minutes in whole(.seconds, minutes.map { $0 * 60 }) }
        TrainingNumberRow(
            label: L10n.trainingDistance,
            value: set.actual?.meters.map { $0 / 1000 },
            suffix: "km",
            largest: Self.longestKm,
            divider: false
        ) { km in onEdit(.meters, km.map { ($0 * 1000).rounded() }) }
    }

    private func whole(_ field: WorkoutField, _ value: Double?) {
        if let value { onEdit(field, value.rounded()) }
    }
}

/// A `TrainingNumberField` as a form row.
struct TrainingNumberRow: View {
    let label: String
    let value: Double?
    var supportingText: String?
    var suffix: String?
    var kind: TrainingNumberField.Kind = .decimal
    var largest = TypedNumber.maxKg
    var prompt = "–"
    var wantsFocus = false
    var divider: Bool?
    let onChange: (Double?) -> Void

    var body: some View {
        LedgerFieldRow(label, supportingText: supportingText, suffix: suffix, divider: divider) {
            TrainingNumberField(
                value: value, kind: kind, largest: largest, prompt: prompt, wantsFocus: wantsFocus, onChange: onChange
            )
        }
    }
}
