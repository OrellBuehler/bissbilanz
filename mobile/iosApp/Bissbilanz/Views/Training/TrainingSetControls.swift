import SwiftUI
import UIKit

/// A number typed in place. It keeps what is typed while it has the focus, hands every number
/// over at once (the pads have no return key), and shows the stored value again after.
struct TrainingNumberField: View {
    enum Kind {
        case whole
        case decimal
        /// Minus is allowed: extra weight, where it means assistance.
        case signed
    }

    let value: Double?
    var kind: Kind = .decimal
    var largest = TypedNumber.maxKg
    var prompt = "–"
    /// Turning true puts the cursor into the field.
    var wantsFocus = false
    let onChange: (Double?) -> Void

    @State private var text = ""
    @FocusState private var isFocused: Bool

    private var shown: String {
        value.map(TrainingFormat.number) ?? ""
    }

    private var keyboard: UIKeyboardType {
        switch kind {
        case .whole: .numberPad
        case .decimal: .decimalPad
        case .signed: .numbersAndPunctuation
        }
    }

    private func read(_ text: String) -> TypedNumber {
        TypedNumber(text, isSigned: kind == .signed, largest: largest)
    }

    var body: some View {
        TextField("", text: $text, prompt: ledgerPrompt(prompt))
            .keyboardType(keyboard)
            .submitLabel(.done)
            .focused($isFocused)
            .onAppear { text = shown }
            .onChange(of: shown) { _, shown in
                // Rewriting the field mid-typing would fight the cursor.
                if !isFocused || !holds(value) { text = shown }
            }
            .onChange(of: text) { _, typed in
                guard isFocused, !holds(value) else { return }
                switch read(typed) {
                case .empty: onChange(nil)
                case let .value(number): onChange(number)
                case .invalid: break
                }
            }
            .onChange(of: isFocused) { _, isFocused in
                if isFocused { selectAll() } else { text = shown }
            }
            .onChange(of: wantsFocus, initial: true) { _, wantsFocus in
                if wantsFocus { isFocused = true }
            }
    }

    /// The text still says `value`, so the change came from typing it.
    private func holds(_ value: Double?) -> Bool {
        switch read(text) {
        case .empty: value == nil
        case let .value(number): number == value
        case .invalid: false
        }
    }

    /// One turn later than the tap, which would put the cursor over the selection.
    private func selectAll() {
        Task {
            UIApplication.shared.sendAction(#selector(UIResponder.selectAll(_:)), to: nil, from: nil, for: nil)
        }
    }
}

/// One figure of a set: minus, the number set large (tap to type), plus.
struct TrainingStepper: View {
    let label: String
    let value: Double?
    let step: Double
    var unit: String?
    var hint: String?
    var kind: TrainingNumberField.Kind = .whole
    var largest = TypedNumber.maxKg
    var isMissing = false
    let onStep: (Double) -> Void
    let onType: (Double?) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text(label)
                    .foregroundStyle(Ledger.secondary)
                    .accessibilityHidden(true)
                Spacer(minLength: 0)
                if let hint {
                    Text(hint)
                        .foregroundStyle(isMissing ? Ledger.destructive : Ledger.secondary)
                }
            }
            .ledgerType(.label)
            HStack(spacing: 12) {
                TrainingStepButton(
                    systemImage: "minus",
                    label: "\(label) −",
                    isEnabled: kind == .signed || (value ?? 0) > 0
                ) { onStep(-step) }
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    TrainingNumberField(
                        value: value, kind: kind, largest: largest, wantsFocus: isMissing, onChange: onType
                    )
                    .ledgerType(.figure)
                    .foregroundStyle(Ledger.ink)
                    .multilineTextAlignment(.center)
                    .frame(minWidth: 72)
                    .fixedSize()
                    .accessibilityLabel([label, unit].compactMap { $0 }.joined(separator: ", "))
                    if let unit {
                        Text(unit)
                            .ledgerType(.label)
                            .foregroundStyle(Ledger.secondary)
                            .accessibilityHidden(true)
                    }
                }
                .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                .frame(maxWidth: .infinity)
                TrainingStepButton(systemImage: "plus", label: "\(label) +") { onStep(step) }
            }
        }
        .padding(.top, 12)
        .padding(.bottom, 14)
        .ledgerDivider()
    }
}

private struct TrainingStepButton: View {
    let systemImage: String
    let label: String
    var isEnabled = true
    let action: () -> Void

    @ScaledMetric(relativeTo: .body) private var glyph: CGFloat = 20

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: Ledger.Radius.large, style: .continuous)
        Button(action: action) {
            Image(systemName: systemImage)
                .font(.system(size: glyph, weight: .semibold))
                .foregroundStyle(isEnabled ? Ledger.ink : Ledger.tertiary)
                .frame(width: Ledger.Metric.largeControlHeight, height: Ledger.Metric.largeControlHeight)
                .overlay {
                    shape.strokeBorder(isEnabled ? Ledger.ink : Ledger.hairline, lineWidth: Ledger.Metric.rule)
                }
                .contentShape(shape)
        }
        .buttonStyle(.ledgerPress)
        .buttonRepeatBehavior(.enabled)
        .disabled(!isEnabled)
        .accessibilityLabel(label)
    }
}

/// One thin tick per set: done ink, the current one accent, open hairline.
struct TrainingSetTicks: View {
    let sets: [TrainingSet]
    let currentId: String?

    var body: some View {
        HStack(spacing: 4) {
            ForEach(sets) { set in
                RoundedRectangle(cornerRadius: Ledger.Radius.segment, style: .continuous)
                    .fill(color(of: set))
                    .frame(maxWidth: set.isWarmup ? 24 : .infinity)
                    .frame(height: 4)
            }
        }
        .accessibilityHidden(true)
    }

    private func color(of set: TrainingSet) -> Color {
        if set.isDone { return Ledger.ink }
        return set.id == currentId ? Ledger.accent : Ledger.hairline
    }
}

/// "How many more reps were possible?" as six segments; a second tap takes the answer back.
struct TrainingEffortPicker: View {
    let value: Double?
    let scale: EffortScale
    /// Which set is meant, above the question.
    var context: String?
    let onPick: (Double?) -> Void

    private var question: String {
        scale == .rpe ? L10n.trainingRpeQuestion : L10n.trainingRepsLeftQuestion
    }

    /// Half steps, which another client may store, sit in the segment below them.
    private var picked: Double? {
        value.map { $0.rounded(.down) }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                if let context {
                    Text(context)
                        .foregroundStyle(Ledger.ink)
                }
                Text(question)
                    .foregroundStyle(Ledger.secondary)
            }
            .ledgerType(.label)
            .fixedSize(horizontal: false, vertical: true)
            LedgerSegmentedRange(
                selection: Binding(
                    get: { picked },
                    set: { choice in onPick(choice == picked ? nil : choice) }
                ),
                options: WorkoutEffort.choices.map(Optional.some),
                label: { label($0) },
                accessibilityLabel: question,
                isAnswer: true,
                spokenLabel: { spokenLabel($0) }
            )
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func label(_ choice: Double?) -> String {
        guard let choice else { return "" }
        return WorkoutEffort.label(choice == picked ? value ?? choice : choice, scale: scale)
    }

    private func spokenLabel(_ choice: Double?) -> String {
        scale == .left && choice == WorkoutEffort.choices.last ? L10n.trainingRepsLeftFive : label(choice)
    }
}

/// The running rest over the main button: a bar that empties, the time left, less, more, skip.
struct TrainingRestStrip: View {
    let rest: WorkoutRest
    let onExtend: (Int) -> Void
    let onSkip: () -> Void

    var body: some View {
        let start = WorkoutInstant.date(rest.startedAt)
        let end = WorkoutInstant.date(rest.endsAt)
        VStack(spacing: 4) {
            TimelineView(.periodic(from: start, by: 0.5)) { _ in
                let left = max(0, end.timeIntervalSince(AppClock.now))
                VStack(alignment: .leading, spacing: 8) {
                    LedgerBar(value: left / max(1, end.timeIntervalSince(start)), tint: Ledger.ink)
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(L10n.trainingRest)
                            .ledgerType(.label)
                            .foregroundStyle(Ledger.secondary)
                        Text(TrainingFormat.clock(Int(left.rounded(.up))))
                            .ledgerType(.value)
                            .foregroundStyle(Ledger.ink)
                    }
                    .accessibilityElement(children: .combine)
                }
            }
            HStack(spacing: 8) {
                action("−15 s", spoken: L10n.trainingRestLess) { onExtend(-15) }
                action("+30 s", spoken: L10n.trainingRestMore) { onExtend(30) }
                Spacer(minLength: 0)
                Button(L10n.trainingSkipRest, action: onSkip)
                    .buttonStyle(.ledgerTertiary)
            }
        }
    }

    private func action(_ text: String, spoken: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(text)
                .ledgerType(.rowValueLarge)
                .foregroundStyle(Ledger.ink)
                .padding(.trailing, 12)
                .frame(minHeight: Ledger.Metric.touchTarget)
                .contentShape(Rectangle())
        }
        .buttonStyle(.ledgerPress)
        .accessibilityLabel(spoken)
    }
}
