import SwiftUI

struct NutrientRow: View {
    let label: String
    let value: Double
    let unit: String
    var color: Color = Ledger.ink

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(label)
                .ledgerType(.bodyDense)
                .foregroundStyle(color)
            Spacer()
            Text(verbatim: "\(MacroFormat.nutrient(value)) \(unit)")
                .ledgerType(.rowValue)
                .foregroundStyle(Ledger.secondary)
        }
        .padding(.vertical, 2)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
        .accessibilityValue("\(MacroFormat.nutrient(value)) \(unit)")
    }
}

struct NutrientSection: View {
    let title: String
    let nutrients: [(String, Double, String)]

    var body: some View {
        if !nutrients.isEmpty {
            Section(title) {
                ForEach(nutrients, id: \.0) { key, value, unit in
                    NutrientRow(label: nutrientDisplayName(key), value: value, unit: unit)
                }
            }
        }
    }
}
