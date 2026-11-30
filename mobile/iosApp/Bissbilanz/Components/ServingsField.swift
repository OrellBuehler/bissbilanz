import SwiftUI

/// Serving multiplier control: a decimal field for exact amounts next to a
/// stepper for quick nudges. The stepper on its own moved in quarters, so
/// portions like 0.2x or a third of a pack were not expressible.
struct ServingsField: View {
    @Binding var servings: Double

    /// Wide enough for any real portion, narrow enough that a mistyped
    /// multiplier can't produce an absurd entry.
    private static let range = 0.01 ... 100.0

    @State private var text = ""
    @FocusState private var isFocused: Bool

    var body: some View {
        HStack(spacing: 12) {
            Text(L10n.servings)
            Spacer(minLength: 8)
            HStack(spacing: 0) {
                stepButton("minus", label: L10n.ledgerLess) { step(by: -Self.step) }
                TextField("1", text: $text)
                    .keyboardType(.decimalPad)
                    .multilineTextAlignment(.center)
                    .ledgerType(.stepper)
                    .focused($isFocused)
                    .frame(minWidth: 48, maxWidth: 72)
                    .accessibilityLabel(L10n.servings)
                Text("\u{00D7}")
                    .ledgerType(.stepper)
                    .foregroundStyle(Ledger.secondary)
                    .accessibilityHidden(true)
                stepButton("plus", label: L10n.ledgerMore) { step(by: Self.step) }
            }
            .frame(height: Ledger.Metric.controlHeight)
            .overlay {
                RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous)
                    .strokeBorder(Ledger.ink, lineWidth: Ledger.Metric.rule)
            }
        }
        .onAppear { text = MacroFormat.servings(servings) }
        .onChange(of: text) { _, newValue in
            guard let parsed = Self.parse(newValue) else { return }
            servings = min(max(parsed, Self.range.lowerBound), Self.range.upperBound)
        }
        .onChange(of: servings) { _, newValue in
            // Only rewrite the field when something else moved the value —
            // rewriting it mid-typing would fight the cursor.
            guard Self.parse(text) != newValue else { return }
            text = MacroFormat.servings(newValue)
        }
        .onChange(of: isFocused) { _, focused in
            // Settle the field once editing ends, so a half-typed or empty
            // value doesn't sit there over a multiplier that is actually in
            // effect.
            if !focused { text = MacroFormat.servings(servings) }
        }
    }

    /// The old stepper's quarter-serving nudge.
    private static let step = 0.25

    private func step(by delta: Double) {
        servings = min(max(servings + delta, Self.range.lowerBound), Self.range.upperBound)
    }

    private func stepButton(_ systemImage: String, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: systemImage)
                .font(.ledger(.body, weight: .semibold))
                .foregroundStyle(Ledger.ink)
                .frame(width: Ledger.Metric.touchTarget, height: Ledger.Metric.controlHeight)
                .contentShape(Rectangle())
        }
        .buttonStyle(.ledgerPress)
        .accessibilityLabel(label)
        .accessibilityValue(MacroFormat.servings(servings))
    }

    /// Accepts a comma as the decimal separator — a German keyboard's decimal
    /// pad offers one, and `Double.init` won't take it.
    private static func parse(_ text: String) -> Double? {
        Double(text.replacingOccurrences(of: ",", with: "."))
    }
}
