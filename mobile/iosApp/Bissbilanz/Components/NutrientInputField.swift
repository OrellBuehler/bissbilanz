import SwiftUI

/// One labelled nutrient input of a ledger form: the name on the left, an
/// outlined mono field with the unit after it on the right, a hairline below.
/// Shared by quick entry, the entry editor, the food editor and the AI meal
/// review so every nutrient input looks the same. Stacks at accessibility text
/// sizes.
struct NutrientInputField: View {
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @ScaledMetric(relativeTo: .subheadline) private var fieldWidth: CGFloat = 124

    let label: String
    @Binding var text: String
    let unit: String
    /// The hairline under the row. Off where a container draws its own
    /// separators (a `Form`) or wraps the row with more controls.
    var showsDivider: Bool

    init(label: String, text: Binding<String>, unit: String, showsDivider: Bool = true) {
        self.label = label
        _text = text
        self.unit = unit
        self.showsDivider = showsDivider
    }

    var body: some View {
        let stacked = dynamicTypeSize.isAccessibilitySize
        let layout = stacked
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 6))
            : AnyLayout(HStackLayout(alignment: .center, spacing: 12))
        layout {
            Text(label)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.ink)
                .lineLimit(2)
                .frame(maxWidth: .infinity, alignment: .leading)
            NutrientValueField(label: label, text: $text, unit: unit)
                .frame(width: stacked ? nil : fieldWidth)
        }
        .padding(.vertical, 6)
        .frame(minHeight: Ledger.Metric.fieldHeight)
        .ledgerDivider(showsDivider)
    }
}

/// The outlined numeric input of a nutrient row: mono figures right-aligned,
/// the unit after them in the secondary colour.
struct NutrientValueField: View {
    let label: String
    @Binding var text: String
    let unit: String

    var body: some View {
        LedgerFieldChrome {
            HStack(spacing: 6) {
                TextField("0", text: $text, prompt: Text("0").foregroundStyle(Ledger.tertiary))
                    .keyboardType(.decimalPad)
                    .multilineTextAlignment(.trailing)
                    .ledgerType(.rowValueLarge)
                    .accessibilityLabel("\(label) (\(unit))")
                Text(unit)
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
                    .fixedSize()
                    .accessibilityHidden(true)
            }
        }
        .controlSize(.small)
    }
}

/// An added nutrient of a form: its input row with a remove button after it.
/// Replaces the swipe-to-delete a `Form` row had, so removal stays visible.
struct RemovableNutrientField: View {
    let label: String
    @Binding var text: String
    let unit: String
    let onRemove: () -> Void

    var body: some View {
        HStack(spacing: 2) {
            NutrientInputField(label: label, text: $text, unit: unit, showsDivider: false)
            LedgerIconButton(
                systemImage: "minus.circle",
                accessibilityLabel: L10n.ledgerRemoveNutrient(label),
                tint: Ledger.destructive,
                action: onRemove
            )
            .padding(.trailing, -10)
        }
        .ledgerDivider()
    }
}

/// The categorized "Add Nutrient" menu over `NutrientCatalog`, restricted to
/// the nutrients the user enabled in Settings and to those not already added.
struct AddNutrientMenu: View {
    @Binding var values: [String: String]
    /// Nutrient keys enabled in Settings. `nil` (preferences not loaded yet or
    /// none configured) offers every nutrient.
    let visibleNutrientKeys: Set<String>?

    var body: some View {
        Menu {
            ForEach(NutrientCatalog.addable(excluding: values, visibleKeys: visibleNutrientKeys)) { category in
                Menu(category.title) {
                    ForEach(category.nutrients) { spec in
                        Button(spec.label) { values[spec.key] = "" }
                    }
                }
            }
        } label: {
            LedgerAddLabel(title: L10n.addNutrient)
        }
        .buttonStyle(.ledgerPress)
    }
}

/// Calories, protein, carbs, fat and fiber as nutrient inputs under one
/// header — the per-serving values of a quick entry.
struct MacroInputSection: View {
    let title: String
    var footer: String?
    @Binding var calories: String
    @Binding var protein: String
    @Binding var carbs: String
    @Binding var fat: String
    @Binding var fiber: String

    var body: some View {
        LedgerFormSection(title, footer: footer) {
            NutrientInputField(label: L10n.calories, text: $calories, unit: "kcal")
            NutrientInputField(label: L10n.protein, text: $protein, unit: "g")
            NutrientInputField(label: L10n.carbs, text: $carbs, unit: "g")
            NutrientInputField(label: L10n.fat, text: $fat, unit: "g")
            NutrientInputField(label: L10n.fiber, text: $fiber, unit: "g")
        }
    }
}

/// The extended nutrients added to a quick entry, each with its remove
/// button, and the menu that adds another.
struct AdditionalNutrientSection: View {
    @Binding var values: [String: String]
    let visibleNutrientKeys: Set<String>?

    var body: some View {
        LedgerFormSection(L10n.additionalNutrients) {
            ForEach(NutrientCatalog.added(from: values)) { spec in
                RemovableNutrientField(label: spec.label, text: binding(for: spec.key), unit: spec.unit) {
                    values[spec.key] = nil
                }
            }
            AddNutrientMenu(values: $values, visibleNutrientKeys: visibleNutrientKeys)
        }
    }

    private func binding(for key: String) -> Binding<String> {
        Binding(
            get: { values[key] ?? "" },
            set: { values[key] = $0 }
        )
    }
}
