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
        localized("ledger_log_to", en: "Log to", de: "Erfassen für")
    }

    static func ledgerLogToMeal(_ meal: String) -> String {
        localized("ledger_log_to_meal", en: "Log to \(meal)", de: "\(meal) erfassen")
    }

    static func ledgerAddAmount(_ amount: String) -> String {
        localized("ledger_add_amount", en: "Add \(amount)", de: "\(amount) hinzufügen")
    }

    static func ledgerLeavesToday(_ kcal: String) -> String {
        localized("ledger_leaves_today", en: "leaves \(kcal) kcal today", de: "heute noch \(kcal) kcal")
    }

    static func ledgerLeavesThatDay(_ kcal: String) -> String {
        localized("ledger_leaves_that_day", en: "leaves \(kcal) kcal that day", de: "an dem Tag noch \(kcal) kcal")
    }

    static var ledgerAllFoods: String {
        localized("ledger_all_foods", en: "All foods", de: "Alle Lebensmittel")
    }

    static func ledgerPerAmount(_ amount: String) -> String {
        localized("ledger_per_amount", en: "per \(amount)", de: "pro \(amount)")
    }

    static var ledgerLogWithDetails: String {
        localized("ledger_log_with_details", en: "Log with details\u{2026}", de: "Mit Details erfassen\u{2026}")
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

    static var ledgerNovaUnprocessed: String {
        localized("ledger_nova_unprocessed", en: "Unprocessed", de: "Unverarbeitet")
    }

    static var ledgerNovaProcessed: String {
        localized("ledger_nova_processed", en: "Processed", de: "Verarbeitet")
    }

    static func ledgerTabBadge(_ count: Int) -> String {
        localized("ledger_tab_badge", en: "\(count) need attention", de: "\(count) brauchen Aufmerksamkeit")
    }

    static var ledgerClearSearch: String {
        localized("ledger_clear_search", en: "Clear search", de: "Suche löschen")
    }

    static func ledgerAddToMeal(_ meal: String) -> String {
        localized("ledger_add_to_meal", en: "Add to \(meal)", de: "Zu \(meal) hinzufügen")
    }

    static func ledgerRangeShort(_ days: Int) -> String {
        localized("ledger_range_short", en: "\(days)d", de: "\(days)T")
    }

    static func ledgerWeightProjectionBasis(_ days: Int) -> String {
        localized("ledger_weight_projection_basis", en: "based on \(days)d", de: "Basis \(days)T")
    }

    static func ledgerNovaEntries(_ count: Int, tagged: Int) -> String {
        localized("ledger_nova_entries", en: "\(count) entries, \(tagged)% tagged", de: "\(count) Einträge, \(tagged)% zugeordnet")
    }

    static func ledgerScoreOf100(_ score: Int) -> String {
        localized("ledger_score_of_100", en: "\(score) of 100", de: "\(score) von 100")
    }

    static var ledgerTabSupplements: String {
        localized("ledger_tab_supplements", en: "Supplements", de: "Supplemente")
    }

    static var ledgerTabSuggestions: String {
        localized("ledger_tab_suggestions", en: "Suggestions", de: "Vorschläge")
    }

    static var ledgerFitsTitle: String {
        localized("ledger_fits_title", en: "Fits what's left", de: "Was noch passt")
    }

    static func ledgerFitsLeft(_ kcal: String) -> String {
        localized("ledger_fits_left", en: "\(kcal) kcal left", de: "\(kcal) kcal übrig")
    }

    static func ledgerFitsHelps(_ macro: BudgetMacro, grams: String) -> String {
        switch macro {
        case .protein: localized("ledger_fits_protein", en: "+\(grams) g protein", de: "+\(grams) g Protein")
        case .carbs: localized("ledger_fits_carbs", en: "+\(grams) g carbs", de: "+\(grams) g Kohlenhydrate")
        case .fat: localized("ledger_fits_fat", en: "+\(grams) g fat", de: "+\(grams) g Fett")
        case .fiber: localized("ledger_fits_fiber", en: "+\(grams) g fiber", de: "+\(grams) g Ballaststoffe")
        }
    }

    static func ledgerFitsAdd(_ amount: String, name: String) -> String {
        localized("ledger_fits_add", en: "Add \(name) (\(amount))", de: "\(name) hinzufügen (\(amount))")
    }

    private static func localized(_ key: String, en: String, de: String) -> String {
        switch currentLocale {
        case .en: en
        case .de: de
        }
    }
}
