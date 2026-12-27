import Foundation

/// The wording of the shopping list, without any view.
enum ShoppingText {
    static let orderPrefix = "order:"
    /// What the server takes.
    static let maxNameLength = 200
    static let maxBrandLength = 90
    static let departments = [
        "produce", "bakery", "chilled", "frozen", "pantry", "drinks", "snacks", "household", "other",
    ]

    static func orderBrand(_ category: String) -> String? {
        guard category.hasPrefix(orderPrefix) else { return nil }
        let brand = category.dropFirst(orderPrefix.count).trimmingCharacters(in: .whitespacesAndNewlines)
        return brand.isEmpty ? nil : brand
    }

    static func sectionTitle(_ category: String) -> String {
        orderBrand(category).map { L10n.shoppingOrderFrom($0) } ?? L10n.shoppingCategory(category)
    }

    /// "2 × 450 g", "700 g", "1.2 kg", "3 ×"; empty without an amount.
    static func amount(_ item: ShoppingItem) -> String {
        guard let parts = try? MealPlanRules.shoppingAmount(
            amount: item.amount, unit: item.unit, count: item.count
        ) else { return "" }
        var text: [String] = []
        if let count = parts.count { text.append("\(MacroFormat.servings(count)) \u{00D7}") }
        if let value = parts.value, let unit = parts.unit { text.append("\(MacroFormat.servings(value)) \(unit)") }
        return text.joined(separator: " ")
    }

    /// What an item is for: the recipes and meals, the first three of them.
    static func caption(_ item: ShoppingItem) -> String {
        guard item.fromPlan else { return L10n.shoppingAddedByYou }
        var parts: [String] = []
        for use in item.uses {
            let part = use.name ?? "\(MealPlanText.weekday(use.date)) \(L10n.mealPlanMealName(use.mealType))"
            if !parts.contains(part) { parts.append(part) }
        }
        let shown = parts.prefix(3).joined(separator: ", ")
        return parts.count > 3 ? "\(shown) \u{2026}" : shown
    }

    /// The days the open items of the plan are for.
    static func range(of items: [ShoppingItem]) -> String? {
        let dates = items.filter { $0.fromPlan && !$0.checked }.flatMap { $0.uses.map(\.date) }
        guard let first = dates.min(), let last = dates.max() else { return nil }
        return MealPlanText.range(from: first, to: last)
    }

    /// The open items as plain text, for the share sheet.
    static func shareText(_ sections: [ShoppingListSection]) -> String {
        var blocks = [L10n.shoppingTitle]
        for section in sections {
            let open = section.items.filter { !$0.checked }
            guard !open.isEmpty else { continue }
            var lines = [sectionTitle(section.category)]
            for item in open {
                let quantity = amount(item)
                lines.append(quantity.isEmpty ? "- \(item.name)" : "- \(item.name), \(quantity)")
            }
            blocks.append(lines.joined(separator: "\n"))
        }
        return blocks.joined(separator: "\n\n")
    }

    /// The period the create sheet opens with: from the week screen the rest of
    /// the shown week, from the list today to Sunday, at the weekend to the
    /// Sunday after.
    static func createRange(weekStart: String, fromList: Bool, today: String) -> (from: String, to: String) {
        if !fromList {
            let from = max(today, weekStart)
            return (from, max(from, MealPlanRepository.shifted(weekStart, by: 6)))
        }
        let monday = MealPlanRepository.weekStart(today)
        let weekend = today >= MealPlanRepository.shifted(monday, by: 5)
        return (today, MealPlanRepository.shifted(monday, by: weekend ? 13 : 6))
    }
}
