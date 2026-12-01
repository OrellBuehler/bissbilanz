import Foundation

// Strings the Ledger redesign of the logging and food screens added (log
// form, entry editor, day log, AI meal review, Enhance Foods). Kept in their
// own file like the other `Localization+…` extensions.
extension L10n {
    static var ledgerEntryGroup: String {
        localized("ledger_entry_group", en: "Entry", de: "Eintrag")
    }

    static func ledgerRemoveNutrient(_ name: String) -> String {
        localized("ledger_remove_nutrient", en: "Remove \(name)", de: "\(name) entfernen")
    }

    static var ledgerStatusGroup: String {
        localized("ledger_status_group", en: "Status", de: "Status")
    }

    static func ledgerKcalLeftAmount(_ kcal: String) -> String {
        localized("ledger_kcal_left_amount", en: "\(kcal) kcal left", de: "\(kcal) kcal übrig")
    }

    static func ledgerKcalOverAmount(_ kcal: String) -> String {
        localized("ledger_kcal_over_amount", en: "\(kcal) kcal over", de: "\(kcal) kcal zu viel")
    }

    static var ledgerSearchEntries: String {
        localized("ledger_search_entries", en: "Search this day", de: "Diesen Tag durchsuchen")
    }

    static func ledgerItemNumber(_ number: Int) -> String {
        localized("ledger_item_number", en: "Item \(number)", de: "Position \(number)")
    }

    private static func localized(_ key: String, en: String, de: String) -> String {
        switch currentLocale {
        case .en: en
        case .de: de
        }
    }
}
