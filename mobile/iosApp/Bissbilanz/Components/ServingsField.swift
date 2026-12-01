import SwiftUI

/// The serving multiplier as a `LedgerStepper` whose value is also a field:
/// minus and plus nudge by half a serving, and an exact amount (0.2×, a
/// third of a pack) can be typed. Sits beside the save or log button in a
/// bottom bar, like the amount stepper of Food detail.
struct ServingsField: View {
    @Binding var servings: Double
    /// 44 inline, 52 in a bottom bar.
    var height: CGFloat = Ledger.Metric.largeControlHeight

    /// Wide enough for any real portion, narrow enough that a mistyped
    /// multiplier can't produce an absurd entry.
    private static let range = 0.01 ... 100.0
    private static let step = 0.5

    var body: some View {
        LedgerStepper(
            value: "\(MacroFormat.servings(servings)) \u{00D7}",
            accessibilityLabel: L10n.servings,
            accessibilityValue: MacroFormat.servings(servings),
            canDecrement: servings > Self.step,
            canIncrement: servings < Self.range.upperBound,
            height: height,
            onDecrement: { step(by: -Self.step) },
            onIncrement: { step(by: Self.step) },
            entry: LedgerStepperEntry(number: MacroFormat.servings(servings), suffix: "\u{00D7}") { amount in
                servings = min(max(amount, Self.range.lowerBound), Self.range.upperBound)
            }
        )
    }

    /// Steps land on whole half servings, so a typed 1.2 moves to 1.5 or 1.
    private func step(by delta: Double) {
        let next = ((servings + delta) / Self.step).rounded() * Self.step
        servings = min(max(next, Self.step), Self.range.upperBound)
    }
}
