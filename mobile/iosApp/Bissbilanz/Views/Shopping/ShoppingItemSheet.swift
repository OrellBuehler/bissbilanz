import SwiftUI

/// Name, amount and department of one item.
struct ShoppingItemSheet: View {
    @Environment(ShoppingRepository.self) private var repository
    @Environment(\.dismiss) private var dismiss

    let item: ShoppingItem

    private static let countUnit = "\u{00D7}"
    private static let orderChoice = "order"

    @State private var name: String
    @State private var amount: String
    @State private var unit: String
    @State private var department: String
    @State private var brand: String

    private let initialAmount: String
    private let initialUnit: String

    init(item: ShoppingItem) {
        self.item = item
        let isCount = item.amount == nil && item.count != nil
        let value = isCount ? item.count : item.amount
        let amount = value.map { MacroFormat.servings($0) } ?? ""
        let unit = isCount ? Self.countUnit : item.unit ?? Self.countUnit
        let brand = ShoppingText.orderBrand(item.category)
        initialAmount = amount
        initialUnit = unit
        _name = State(initialValue: item.name)
        _amount = State(initialValue: amount)
        _unit = State(initialValue: unit)
        _department = State(initialValue: brand != nil
            ? Self.orderChoice
            : ShoppingText.departments.contains(item.category) ? item.category : "other")
        _brand = State(initialValue: brand ?? "")
    }

    private var units: [String] {
        let known = [Self.countUnit, "g", "ml"]
        return known.contains(unit) ? known : known + [unit]
    }

    /// The stored category of the choice; nil while an order has no brand.
    private var category: String? {
        guard department == Self.orderChoice else { return department }
        let trimmed = brand.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return trimmed.isEmpty ? nil : ShoppingText.orderPrefix + String(trimmed.prefix(ShoppingText.maxBrandLength))
    }

    private var canSave: Bool {
        !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && category != nil
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    LedgerSheetTopBar(onClose: { dismiss() }) {
                        Button(L10n.done) { save() }
                            .buttonStyle(.ledgerTertiary)
                            .disabled(!canSave)
                    }
                    .padding(.top, 8)
                    LedgerTitle(L10n.shoppingEditTitle)
                    LedgerLabeledField(L10n.name) {
                        TextField(L10n.name, text: $name, prompt: ledgerPrompt(L10n.name))
                    }
                    VStack(alignment: .leading, spacing: 0) {
                        LedgerFieldRow(L10n.shoppingAmountLabel) {
                            TextField(L10n.shoppingAmountLabel, text: $amount)
                                .keyboardType(.decimalPad)
                        }
                        LedgerChoiceRow(L10n.shoppingUnit, selection: $unit, options: units) {
                            $0 == Self.countUnit ? L10n.shoppingCountUnit : $0
                        }
                        LedgerChoiceRow(
                            L10n.shoppingDepartment,
                            selection: $department,
                            options: ShoppingText.departments + [Self.orderChoice]
                        ) {
                            $0 == Self.orderChoice ? L10n.shoppingOrderFromChoice : L10n.shoppingCategory($0)
                        }
                    }
                    if department == Self.orderChoice {
                        LedgerLabeledField(L10n.shoppingBrand) {
                            TextField(L10n.shoppingBrand, text: $brand, prompt: ledgerPrompt(L10n.shoppingBrand))
                                .autocorrectionDisabled()
                        }
                    }
                }
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.bottom, 24)
            }
            .keyboardDismissable()
            .ledgerScreenBackground()
            .toolbar(.hidden, for: .navigationBar)
        }
        .presentationDetents([.medium, .large])
    }

    private func save() {
        guard canSave, let category else { return }
        let newName = String(
            name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(ShoppingText.maxNameLength)
        )
        var update = ShoppingItemUpdate()
        var pref = ShoppingPrefSet(key: "name:\(item.key)")
        if newName != item.name {
            update.name = newName
            if item.fromPlan { pref.name = .some(newName) }
        }
        if category != item.category {
            update.category = category
            pref.category = .some(category)
        }
        if amount != initialAmount || unit != initialUnit {
            let value = Double.parseUserInput(amount).flatMap { $0 > 0 ? $0 : nil }
            let isCount = unit == Self.countUnit
            update.amount = .some(isCount ? nil : value)
            update.unit = .some(isCount || value == nil ? nil : unit)
            update.count = .some(isCount ? value : nil)
        }
        do {
            try repository.update(id: item.id, update)
        } catch {
            ErrorReporter.capture(error, context: ["operation": "ShoppingItemSheet.save"])
        }
        if pref.name != nil || pref.category != nil {
            repository.setPref(pref)
        }
        dismiss()
    }
}
