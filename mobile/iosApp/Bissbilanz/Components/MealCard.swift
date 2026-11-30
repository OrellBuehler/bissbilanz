import SwiftUI

/// One meal of a day as a Ledger group: the meal name as eyebrow with its mono
/// calorie total, an ink rule, then one 40-high row per entry (name, an
/// "1.5×" suffix when the portion is not one serving, mono calories).
///
/// Plain content (not a Button) so the caller can wrap it in a NavigationLink —
/// a nested Button would swallow the tap and the link would never fire.
struct MealCard: View {
    let mealType: String
    let entries: [Entry]

    private var mealCalories: Double {
        entries.reduce(0) { $0 + $1.totalCalories }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(L10n.mealName(mealType)) {
                LedgerSectionTotal(MacroFormat.kcal(mealCalories))
                    .contentTransition(.numericText(value: mealCalories))
            }
            ForEach(entries) { entry in
                MealCardRow(entry: entry)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
    }
}

private struct MealCardRow: View {
    let entry: Entry

    /// "1.5×" next to the name; nothing for a single serving.
    private var portion: String? {
        abs(entry.servings - 1) < 0.001 ? nil : "\(MacroFormat.servings(entry.servings))\u{00D7}"
    }

    var body: some View {
        LedgerRow(
            label: entry.displayName,
            suffix: portion,
            value: MacroFormat.kcal(entry.totalCalories)
        )
    }
}
