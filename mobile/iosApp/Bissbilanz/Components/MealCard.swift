import SwiftUI

/// One meal of a day as a Ledger group: the meal name as eyebrow with its mono
/// calorie total (and an accent "+" that logs to this meal), an ink rule, then
/// one 40-high row per entry (name, an "1.5×" suffix when the portion is not
/// one serving, mono calories).
///
/// Plain content (not a Button) so the caller can wrap it in a NavigationLink —
/// a nested Button would swallow the tap and the link would never fire. With
/// `onAdd`, put only `MealLedgerRows` in the link and the header above it.
struct MealCard: View {
    let mealType: String
    let entries: [Entry]

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            MealLedgerHeader(mealType: mealType, entries: entries)
            MealLedgerRows(entries: entries)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
    }
}

/// The head of a meal ledger: name, mono total, optional accent "+".
struct MealLedgerHeader: View {
    let mealType: String
    let entries: [Entry]
    var onAdd: (() -> Void)?

    private var mealCalories: Double {
        entries.reduce(0) { $0 + $1.totalCalories }
    }

    var body: some View {
        LedgerSectionHeader(L10n.mealName(mealType)) {
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                LedgerSectionTotal(MacroFormat.kcal(mealCalories))
                    .contentTransition(.numericText(value: mealCalories))
                if let onAdd {
                    LedgerAddButton(
                        accessibilityLabel: L10n.ledgerAddToMeal(L10n.mealName(mealType)),
                        action: onAdd
                    )
                    .padding(.vertical, -14)
                    .padding(.trailing, -12)
                }
            }
        }
    }
}

/// The entry rows of a meal ledger.
struct MealLedgerRows: View {
    let entries: [Entry]

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(entries) { entry in
                MealCardRow(entry: entry, showsDivider: entry.id != entries.last?.id)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
    }
}

private struct MealCardRow: View {
    let entry: Entry
    let showsDivider: Bool

    /// "1.5×" next to the name; nothing for a single serving.
    private var portion: String? {
        abs(entry.servings - 1) < 0.001 ? nil : "\(MacroFormat.servings(entry.servings))\u{00D7}"
    }

    var body: some View {
        LedgerRow(
            label: entry.displayName,
            suffix: portion,
            value: MacroFormat.kcal(entry.totalCalories),
            showsDivider: showsDivider
        )
    }
}
