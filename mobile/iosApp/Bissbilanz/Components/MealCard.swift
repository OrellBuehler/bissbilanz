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

/// A ledger row with the time the entry was eaten in a mono column of its own
/// before the calories, so the times line up and the calories stay right
/// aligned; a row without a time keeps the empty column. At the accessibility
/// sizes the time goes under the name instead, which keeps its room.
private struct MealCardRow: View {
    let entry: Entry
    let showsDivider: Bool

    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @ScaledMetric(relativeTo: .subheadline) private var scale: CGFloat = 1

    /// "1.5×" next to the name; nothing for a single serving.
    private var portion: String? {
        abs(entry.servings - 1) < 0.001 ? nil : "\(MacroFormat.servings(entry.servings))\u{00D7}"
    }

    private var calories: String {
        MacroFormat.kcal(entry.totalCalories)
    }

    private var spokenLabel: String {
        let name = [entry.displayName, portion].compactMap { $0 }.joined(separator: " ")
        guard let time = entry.loggedTimeString else { return name }
        return "\(name), \(time)"
    }

    var body: some View {
        let time = entry.loggedClockTime()
        let timeUnderName = dynamicTypeSize.isAccessibilitySize
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(entry.displayName)
                        .ledgerType(.bodyDense)
                        .foregroundStyle(Ledger.ink)
                        .lineLimit(2)
                    if let portion {
                        Text(ChatNumberStyle.styled(portion, type: .label))
                            .ledgerType(.label)
                            .foregroundStyle(Ledger.secondary)
                            .lineLimit(1)
                            .fixedSize()
                    }
                }
                if timeUnderName, let time {
                    Text(time)
                        .ledgerType(.rowValue)
                        .foregroundStyle(Ledger.tertiary)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if !timeUnderName {
                MealRowFigure(text: time, widest: "00:00")
                    .foregroundStyle(Ledger.tertiary)
            }
            MealRowFigure(text: calories, widest: "0000")
                .foregroundStyle(Ledger.secondary)
        }
        .padding(.vertical, 8)
        .frame(minHeight: Ledger.Metric.rowHeight * scale)
        .ledgerDivider(showsDivider)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(spokenLabel)
        .accessibilityValue(calories)
    }
}

/// A mono figure right aligned in a column as wide as `widest`, so the figures
/// of every row line up; without `text` the column stays, empty.
private struct MealRowFigure: View {
    let text: String?
    let widest: String

    var body: some View {
        ZStack(alignment: .trailing) {
            Text(widest)
                .hidden()
            if let text {
                Text(text)
            }
        }
        .ledgerType(.rowValue)
        .lineLimit(1)
        .fixedSize()
    }
}
