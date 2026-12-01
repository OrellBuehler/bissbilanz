import SwiftUI

// The Ledger building blocks on the watch: always the dark tokens on true
// black, structure from hairlines instead of platters, solid ink for the
// primary action and an ink outline for the secondary one.

/// Upper-case, tracked caption: a page's section header.
struct WatchEyebrow: View {
    let text: String

    var body: some View {
        Text(text)
            .ledgerType(WatchType.eyebrow)
            .foregroundStyle(Ledger.secondary)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityAddTraits(.isHeader)
    }
}

/// The 1-point rule between rows.
struct WatchHairline: View {
    var body: some View {
        Rectangle()
            .fill(Ledger.hairline)
            .frame(height: Ledger.Metric.hairline)
    }
}

/// A read-only ledger row: label left, mono value right in the secondary
/// colour, hairline below.
struct WatchValueRow: View {
    let label: String
    let value: String
    var labelColor: Color = Ledger.ink

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(label)
                .ledgerType(WatchType.body)
                .foregroundStyle(labelColor)
                .lineLimit(1)
                .minimumScaleFactor(0.85)
                .frame(maxWidth: .infinity, alignment: .leading)
            Text(value)
                .ledgerType(WatchType.rowValue)
                .foregroundStyle(Ledger.secondary)
                .lineLimit(1)
                .fixedSize()
        }
        .padding(.vertical, 9)
        .overlay(alignment: .bottom) { WatchHairline() }
        .accessibilityElement(children: .combine)
    }
}

/// A quiet line in place of content (nothing logged, no data yet).
struct WatchEmptyMessage: View {
    let text: String

    var body: some View {
        Text(text)
            .ledgerType(WatchType.label)
            .foregroundStyle(Ledger.secondary)
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .padding(.horizontal, 8)
    }
}

/// Ledger's primary button on the watch: solid ink, on-ink text, radius 12.
/// `.secondary` draws the 1.5 ink outline instead.
struct WatchLedgerButtonStyle: ButtonStyle {
    var primary = true

    func makeBody(configuration: Configuration) -> some View {
        WatchLedgerButtonBody(configuration: configuration, primary: primary)
    }
}

private struct WatchLedgerButtonBody: View {
    let configuration: ButtonStyleConfiguration
    let primary: Bool

    @Environment(\.isEnabled) private var isEnabled

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: Ledger.Radius.large, style: .continuous)
        configuration.label
            .ledgerType(WatchType.button)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
            .foregroundStyle(primary ? (isEnabled ? Ledger.onInk : Ledger.secondary) : Ledger.ink)
            .padding(.horizontal, 12)
            .frame(maxWidth: .infinity, minHeight: Ledger.Metric.controlHeight)
            .background {
                if primary {
                    shape.fill(isEnabled ? Ledger.ink : Ledger.hairline)
                } else {
                    shape.strokeBorder(Ledger.ink, lineWidth: Ledger.Metric.rule)
                }
            }
            .contentShape(shape)
            .opacity(configuration.isPressed ? 0.7 : (isEnabled || primary ? 1 : 0.4))
    }
}

/// The Ledger stepper: an outlined box with minus and plus either side of a
/// mono value. The outline is ink while the Digital Crown steps this value
/// (`isActive`) and a hairline otherwise. The caller makes `value` the crown's
/// focus target.
struct WatchStepper<Value: View>: View {
    let isActive: Bool
    let strings: WatchStrings
    let onDecrement: () -> Void
    let onIncrement: () -> Void
    @ViewBuilder let value: Value

    var body: some View {
        HStack(spacing: 0) {
            WatchStepButton(systemImage: "minus", label: strings.decrease, action: onDecrement)
            value
                .frame(maxWidth: .infinity)
            WatchStepButton(systemImage: "plus", label: strings.increase, action: onIncrement)
        }
        .frame(height: 48)
        .overlay {
            RoundedRectangle(cornerRadius: Ledger.Radius.large, style: .continuous)
                .strokeBorder(
                    isActive ? Ledger.ink : Ledger.hairline,
                    lineWidth: isActive ? Ledger.Metric.rule : Ledger.Metric.hairline
                )
        }
        // The outline marks the value the crown steps; the system's grey
        // focus glow on top of it read as a smudge.
        .focusEffectDisabled()
    }
}

private struct WatchStepButton: View {
    let systemImage: String
    let label: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: systemImage)
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(Ledger.ink)
                .frame(width: 40, height: 48)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }
}

/// The value inside a stepper, in Geist Mono.
struct WatchStepperValue: View {
    let text: String

    var body: some View {
        Text(text)
            .ledgerType(WatchType.stepper)
            .foregroundStyle(Ledger.ink)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
    }
}

/// The four macros as label, mono value and (with a goal) a thin bar in the
/// macro colour.
struct WatchMacroColumns: View {
    struct Column: Identifiable {
        let id: String
        let label: String
        let value: Double
        let goal: Double?
        let tint: Color
    }

    let columns: [Column]
    let strings: WatchStrings
    var unit = ""

    var body: some View {
        HStack(alignment: .top, spacing: 6) {
            ForEach(columns) { column in
                VStack(spacing: 2) {
                    Text(column.label)
                        .ledgerType(WatchType.macroLabel)
                        .foregroundStyle(Ledger.secondary)
                    Text(strings.integer(column.value) + unit)
                        .ledgerType(WatchType.value)
                        .foregroundStyle(Ledger.ink)
                        .minimumScaleFactor(0.7)
                    if let goal = column.goal {
                        LedgerBar(value: goal > 0 ? column.value / goal : 0, tint: column.tint, height: 3)
                            .padding(.top, 2)
                    }
                }
                .lineLimit(1)
                .frame(maxWidth: .infinity)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(column.label)
                .accessibilityValue(
                    column.goal.map { "\(strings.integer(column.value)) / \(strings.integer($0))" }
                        ?? strings.integer(column.value) + unit
                )
            }
        }
    }

    /// Today's protein, carbs, fat and fiber against their goals.
    static func today(_ snapshot: WidgetSnapshot, strings: WatchStrings) -> [Column] {
        [
            Column(id: "protein", label: strings.proteinShort, value: snapshot.protein, goal: snapshot.proteinGoal, tint: Ledger.protein),
            Column(id: "carbs", label: strings.carbsShort, value: snapshot.carbs, goal: snapshot.carbGoal, tint: Ledger.carbs),
            Column(id: "fat", label: strings.fatShort, value: snapshot.fat, goal: snapshot.fatGoal, tint: Ledger.fat),
            Column(id: "fiber", label: strings.fiberShort, value: snapshot.fiber, goal: snapshot.fiberGoal, tint: Ledger.fiber),
        ]
    }
}

/// The meal a log goes to, as an outlined row that opens the meal list.
struct WatchMealPickerLink: View {
    @Binding var selection: String
    let mealTypes: [String]
    let strings: WatchStrings

    var body: some View {
        NavigationLink {
            WatchMealPicker(selection: $selection, mealTypes: mealTypes, strings: strings)
        } label: {
            VStack(alignment: .leading, spacing: 1) {
                Text(strings.meal)
                    .ledgerType(WatchType.label)
                    .foregroundStyle(Ledger.secondary)
                Text(strings.mealName(selection))
                    .ledgerType(WatchType.body)
                    .foregroundStyle(Ledger.ink)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            .frame(maxWidth: .infinity, minHeight: Ledger.Metric.controlHeight, alignment: .leading)
            .padding(.horizontal, 12)
            .padding(.vertical, 4)
            .overlay {
                RoundedRectangle(cornerRadius: Ledger.Radius.large, style: .continuous)
                    .strokeBorder(Ledger.ink, lineWidth: Ledger.Metric.rule)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(strings.meal)
        .accessibilityValue(strings.mealName(selection))
    }
}

/// The meal types as ledger rows; the chosen one carries a check.
private struct WatchMealPicker: View {
    @Binding var selection: String
    let mealTypes: [String]
    let strings: WatchStrings

    @Environment(\.dismiss) private var dismiss

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                ForEach(mealTypes, id: \.self) { meal in
                    Button {
                        selection = meal
                        dismiss()
                    } label: {
                        HStack {
                            Text(strings.mealName(meal))
                                .ledgerType(WatchType.body)
                                .foregroundStyle(Ledger.ink)
                                .lineLimit(1)
                            Spacer(minLength: 6)
                            if meal == selection {
                                Image(systemName: "checkmark")
                                    .font(.system(size: 14, weight: .semibold))
                                    .foregroundStyle(Ledger.accent)
                            }
                        }
                        .padding(.vertical, 11)
                        .contentShape(Rectangle())
                        .overlay(alignment: .bottom) { WatchHairline() }
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(meal == selection ? .isSelected : [])
                }
            }
            .padding(.horizontal, WatchType.pageInset)
        }
        .navigationTitle(strings.meal)
    }
}
