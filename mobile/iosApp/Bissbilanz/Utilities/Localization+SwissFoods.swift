import Foundation

// Strings for the Swiss Food Composition Database in a food search, its detail
// page and the attribution, worded as on the web (`add_food_swiss_*`).
extension L10n {
    static var swissFoodsSection: String {
        localized("swiss_foods_section", en: "Swiss Food Composition Database", de: "Schweizer Nährwertdatenbank")
    }

    static var swissFoodsSearching: String {
        localized(
            "swiss_foods_searching",
            en: "Searching the Swiss Food Composition Database…",
            de: "Schweizer Nährwertdatenbank wird durchsucht…"
        )
    }

    static var swissFoodsUnavailable: String {
        localized(
            "swiss_foods_unavailable",
            en: "The Swiss Food Composition Database is not reachable right now.",
            de: "Die Schweizer Nährwertdatenbank ist gerade nicht erreichbar."
        )
    }

    /// The attribution before its link: "Values per 100 g from the Swiss Food
    /// Composition Database, FSVO:". A food whose serving is no longer 100 g
    /// drops the amount.
    static func swissFoodsSource(_ source: String, perHundredGrams: Bool) -> String {
        if perHundredGrams {
            return localized(
                "swiss_foods_source",
                en: "Values per 100 g from the \(source):",
                de: "Werte pro 100 g aus der \(source):"
            )
        }
        return localized(
            "swiss_foods_source_any_serving",
            en: "Values from the \(source):",
            de: "Werte aus der \(source):"
        )
    }

    static var swissFoodsAddFailed: String {
        localized(
            "swiss_foods_add_failed",
            en: "Could not add this food from the Swiss Food Composition Database.",
            de: "Lebensmittel konnte nicht aus der Schweizer Nährwertdatenbank hinzugefügt werden."
        )
    }

    /// The user deleted their copy of this food, and the delete has not
    /// reached the server yet.
    static var swissFoodsDeletePending: String {
        localized(
            "swiss_foods_delete_pending",
            en: "You just deleted this food. Try again once the change has synced.",
            de: "Du hast dieses Lebensmittel gerade gelöscht. Versuche es erneut, sobald die Änderung synchronisiert ist."
        )
    }

    private static func localized(_ key: String, en: String, de: String) -> String {
        switch currentLocale {
        case .en: en
        case .de: de
        }
    }
}
