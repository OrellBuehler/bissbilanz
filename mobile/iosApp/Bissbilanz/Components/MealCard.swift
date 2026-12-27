import SwiftUI

/// One meal of a day as a Ledger group: the meal name as eyebrow with its mono
/// calorie total (and an accent "+" that logs to this meal), an ink rule, then
/// one 40-high row per entry (name, an "1.5×" suffix when the portion is not
/// one serving, the mono time it was eaten, mono calories).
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
    /// The calories of the meal's planned dishes still to log.
    var planned: Double?

    private var mealCalories: Double {
        entries.reduce(0) { $0 + $1.totalCalories }
    }

    var body: some View {
        LedgerSectionHeader(L10n.mealName(mealType)) {
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                if let planned {
                    Text(L10n.mealPlanPlanned(MacroFormat.kcal(planned)))
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.secondary)
                        .fixedSize()
                }
                if !entries.isEmpty || planned == nil {
                    LedgerSectionTotal(MacroFormat.kcal(mealCalories))
                        .contentTransition(.numericText(value: mealCalories))
                }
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

/// The entry rows of a meal ledger: name, portion, the time it was eaten and
/// the calories, the last two in columns that line up (`LedgerRow.figure`).
struct MealLedgerRows: View {
    let entries: [Entry]

    var body: some View {
        let widest = Self.caloriesWidest(entries)
        VStack(alignment: .leading, spacing: 0) {
            ForEach(entries) { entry in
                LedgerRow(
                    label: entry.displayName,
                    suffix: Self.portion(entry),
                    value: MacroFormat.kcal(entry.totalCalories),
                    showsDivider: entry.id != entries.last?.id,
                    figure: LedgerRowFigure(text: entry.loggedClockTime(), widest: "00:00"),
                    valueWidest: widest
                )
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
    }

    /// "1.5×" next to the name; nothing for a single serving.
    nonisolated static func portion(_ entry: Entry) -> String? {
        abs(entry.servings - 1) < 0.001 ? nil : "\(MacroFormat.servings(entry.servings))\u{00D7}"
    }

    /// The calorie column's width: four digits, so the times line up from meal
    /// to meal, or the meal's longest figure when one has more.
    nonisolated static func caloriesWidest(_ entries: [Entry]) -> String {
        let longest = entries.map { MacroFormat.kcal($0.totalCalories).count }.max() ?? 0
        return String(repeating: "0", count: max(4, longest))
    }
}
