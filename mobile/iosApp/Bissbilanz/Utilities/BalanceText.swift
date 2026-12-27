import Foundation

/// The wording of the balance rows, without any view.
enum BalanceText {
    static func value(_ row: PlanBalanceRow, days: Int) -> String {
        let number = MacroFormat.nutrient(row.value)
        return switch row.group {
        case "produce", "sweets": number
        case "nuts": L10n.balanceDays(number, of: days)
        default: "\(number)\u{00D7}"
        }
    }

    static func verdict(_ row: PlanBalanceRow) -> String {
        switch row.verdict {
        case "met": row.group == "meat" || row.group == "sweets" ? L10n.balanceWithinLimit : L10n.balanceMet
        case "below": L10n.balanceTooLittle
        default: L10n.balanceTooMuch
        }
    }

    /// The rows of `after` whose value or verdict differs from `before`.
    static func changes(from before: PlanBalanceResult, to after: PlanBalanceResult) -> [PlanBalanceRow] {
        after.groups.filter { row in
            guard let old = before.groups.first(where: { $0.group == row.group }) else { return true }
            return value(old, days: before.days) != value(row, days: after.days) || old.verdict != row.verdict
        }
    }

    /// "28 December"
    static func longDay(_ isoDate: String) -> String {
        guard let date = DateFormatting.date(from: isoDate) else { return isoDate }
        return date.formatted(.dateTime.day().month(.wide).locale(LedgerDateFormat.locale))
    }
}
