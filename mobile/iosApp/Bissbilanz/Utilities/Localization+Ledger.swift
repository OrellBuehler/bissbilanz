import Foundation

// Strings introduced by the Ledger redesign: the calories-left headline, the
// tab bar, the in-place log row and the food detail's bottom bar. Kept in its
// own file to avoid merge conflicts in the shared Localization.swift; same
// `localized` helper, re-declared privately.
extension L10n {
    static var ledgerKcalLeft: String {
        localized("ledger_kcal_left", en: "kcal left", de: "kcal übrig")
    }

    static var ledgerKcalOver: String {
        localized("ledger_kcal_over", en: "kcal over", de: "kcal zu viel")
    }

    static func ledgerEaten(_ kcal: String) -> String {
        localized("ledger_eaten", en: "\(kcal) eaten", de: "\(kcal) gegessen")
    }

    static func ledgerGoal(_ kcal: String) -> String {
        localized("ledger_goal", en: "\(kcal) goal", de: "Ziel \(kcal)")
    }

    static var ledgerLogTo: String {
        localized("ledger_log_to", en: "Log to", de: "Eintragen in")
    }

    static func ledgerLogToMeal(_ meal: String) -> String {
        localized("ledger_log_to_meal", en: "Log to \(meal)", de: "\(meal) eintragen")
    }

    static func ledgerAddAmount(_ amount: String) -> String {
        localized("ledger_add_amount", en: "Add \(amount)", de: "\(amount) hinzufügen")
    }

    static func ledgerLeavesToday(_ kcal: String) -> String {
        localized("ledger_leaves_today", en: "leaves \(kcal) kcal today", de: "heute bleiben \(kcal) kcal")
    }

    static func ledgerLeavesThatDay(_ kcal: String) -> String {
        localized("ledger_leaves_that_day", en: "leaves \(kcal) kcal that day", de: "an dem Tag bleiben \(kcal) kcal")
    }

    static var ledgerAllFoods: String {
        localized("ledger_all_foods", en: "All foods", de: "Alle")
    }

    static func ledgerPerAmount(_ amount: String) -> String {
        localized("ledger_per_amount", en: "per \(amount)", de: "pro \(amount)")
    }

    static var ledgerLogWithDetails: String {
        localized("ledger_log_with_details", en: "Log with details", de: "Mit Details eintragen")
    }

    static var ledgerLess: String {
        localized("ledger_less", en: "Less", de: "Weniger")
    }

    static var ledgerMore: String {
        localized("ledger_more", en: "More", de: "Mehr")
    }

    static var ledgerAmount: String {
        localized("ledger_amount", en: "Amount", de: "Menge")
    }

    static var ledgerDetailsGroup: String {
        localized("ledger_details_group", en: "Details", de: "Details")
    }

    static func ledgerCalorieSplit(protein: Int, carbs: Int, fat: Int) -> String {
        localized(
            "ledger_calorie_split",
            en: "Calories by macro: protein \(protein) percent, carbs \(carbs) percent, fat \(fat) percent",
            de: "Kalorien nach Makro: Eiweiß \(protein) Prozent, Kohlenhydrate \(carbs) Prozent, Fett \(fat) Prozent"
        )
    }

    static var ledgerOmegaIdealLimit: String {
        localized("ledger_omega_ideal_limit", en: "4:1 ideal limit", de: "4:1 Idealgrenze")
    }

    static var ledgerNovaUnprocessed: String {
        localized("ledger_nova_unprocessed", en: "Unprocessed", de: "Unverarbeitet")
    }

    static var ledgerNovaProcessed: String {
        localized("ledger_nova_processed", en: "Processed", de: "Verarbeitet")
    }

    static var ledgerNovaUltra: String {
        localized("ledger_nova_ultra", en: "Ultra", de: "Hoch")
    }

    static func ledgerTabBadge(_ count: Int) -> String {
        localized("ledger_tab_badge", en: "\(count) need attention", de: "\(count) brauchen Aufmerksamkeit")
    }

    static var ledgerAntiInflammatory: String {
        localized("ledger_anti_inflammatory", en: "anti", de: "anti")
    }

    static var ledgerProInflammatory: String {
        localized("ledger_pro_inflammatory", en: "pro", de: "pro")
    }

    static var ledgerClearSearch: String {
        localized("ledger_clear_search", en: "Clear search", de: "Suche löschen")
    }

    private static func localized(_ key: String, en: String, de: String) -> String {
        switch currentLocale {
        case .en: en
        case .de: de
        }
    }
}
