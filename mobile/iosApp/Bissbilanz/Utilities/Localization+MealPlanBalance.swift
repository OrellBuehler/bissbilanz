import Foundation

// Strings of the plan's balance and of filling its gaps.
extension L10n {
    static var balanceTitle: String {
        localized("balance_title", en: "Balance", de: "Ausgewogenheit")
    }

    static func balanceScore(_ met: Int, of total: Int) -> String {
        localized("balance_score", en: "\(met) of \(total)", de: "\(met) von \(total)")
    }

    static func balanceEyebrow(week: Int, planned: Int) -> String {
        localized(
            "balance_eyebrow",
            en: "Week \(week) · \(planned) of 7 days planned",
            de: "KW \(week) · \(planned) von 7 Tagen geplant"
        )
    }

    static var balanceGoals: String {
        localized("balance_goals", en: "Your goals", de: "Deine Ziele")
    }

    static var balanceAverage: String {
        localized("balance_average", en: "Average per planned day", de: "Schnitt pro geplantem Tag")
    }

    static var balanceGuide: String {
        localized("balance_guide", en: "Swiss recommendations", de: "Schweizer Empfehlungen")
    }

    static func balanceGroup(_ group: String) -> String {
        switch group {
        case "produce": localized("balance_group_produce", en: "Vegetables and fruit", de: "Gemüse und Früchte")
        case "legumes": localized("balance_group_legumes", en: "Legumes", de: "Hülsenfrüchte")
        case "meat": localized("balance_group_meat", en: "Meat", de: "Fleisch")
        case "fish": localized("balance_group_fish", en: "Fish", de: "Fisch")
        case "nuts": localized("balance_group_nuts", en: "Nuts and seeds", de: "Nüsse und Samen")
        default: localized("balance_group_sweets", en: "Sweet and salty snacks", de: "Süsses und Salziges")
        }
    }

    static func balanceRule(_ group: String) -> String {
        switch group {
        case "produce": localized("balance_rule_produce", en: "5 portions a day", de: "5 Portionen pro Tag")
        case "legumes":
            localized("balance_rule_legumes", en: "at least once a week", de: "mindestens 1× pro Woche")
        case "meat":
            localized("balance_rule_meat", en: "at most 2 to 3 times a week", de: "höchstens 2 bis 3× pro Woche")
        case "fish": localized("balance_rule_fish", en: "once or twice a week", de: "1 bis 2× pro Woche")
        case "nuts":
            localized("balance_rule_nuts", en: "a small handful a day", de: "eine kleine Handvoll pro Tag")
        default:
            localized("balance_rule_sweets", en: "at most 1 portion a day", de: "höchstens 1 Portion pro Tag")
        }
    }

    static func balanceDays(_ value: String, of days: Int) -> String {
        localized("balance_days", en: "\(value) of \(days) days", de: "\(value) von \(days) Tagen")
    }

    static var balanceMet: String {
        localized("balance_met", en: "met", de: "erreicht")
    }

    static var balanceWithinLimit: String {
        localized("balance_within_limit", en: "within the limit", de: "im Rahmen")
    }

    static var balanceTooLittle: String {
        localized("balance_too_little", en: "too little", de: "zu wenig")
    }

    static var balanceTooMuch: String {
        localized("balance_too_much", en: "too much", de: "zu viel")
    }

    static var balanceNote: String {
        localized(
            "balance_note",
            en: "Counted from labels and ingredients, for planned days. "
                + "A ready meal with vegetables counts as one portion.",
            de: "Gezählt nach Labels und Zutaten, für geplante Tage. "
                + "Ein Fertiggericht mit Gemüse zählt als eine Portion."
        )
    }

    static func balanceUncounted(_ count: Int) -> String {
        if count == 1 {
            return localized(
                "balance_uncounted_one",
                en: "1 entry without a food is left out.",
                de: "1 Eintrag ohne Lebensmittel ist nicht dabei."
            )
        }
        return localized(
            "balance_uncounted",
            en: "\(count) entries without a food are left out.",
            de: "\(count) Einträge ohne Lebensmittel sind nicht dabei."
        )
    }

    static var balanceSource: String {
        localized(
            "balance_source",
            en: "Source: Swiss dietary recommendations 2024, FSVO and SSN",
            de: "Quelle: Schweizer Ernährungsempfehlungen 2024, BLV und SGE"
        )
    }

    static var balanceSourceURL: String {
        let path = "/home/lebensmittel-und-ernaehrung/ernaehrung/empfehlungen-informationen/"
            + "schweizer-ernaehrungsempfehlungen.html"
        return "https://www.blv.admin.ch/blv/\(currentLocale.rawValue)\(path)"
    }

    static var balanceEmpty: String {
        localized(
            "balance_empty",
            en: "Plan dishes from your foods and recipes first.",
            de: "Plane zuerst Gerichte aus deinen Lebensmitteln und Rezepten."
        )
    }

    static var fillTitle: String {
        localized("fill_title", en: "Fill the gaps", de: "Lücken füllen")
    }

    static func fillEyebrow(week: Int, gaps: Int) -> String {
        if gaps == 1 {
            return localized("fill_eyebrow_one", en: "Week \(week) · 1 gap", de: "KW \(week) · 1 Lücke")
        }
        return localized("fill_eyebrow", en: "Week \(week) · \(gaps) gaps", de: "KW \(week) · \(gaps) Lücken")
    }

    static var fillRules: String {
        localized("fill_rules", en: "Rules", de: "Regeln")
    }

    static var fillMeals: String {
        localized("fill_meals", en: "Meals", de: "Mahlzeiten")
    }

    static var fillNoMeals: String {
        localized("fill_no_meals", en: "None", de: "Keine")
    }

    static var fillOnlyRated: String {
        localized("fill_only_rated", en: "4 stars and up only", de: "Nur ab 4 Sternen")
    }

    static var fillSameDish: String {
        localized("fill_same_dish", en: "Same dish", de: "Gleiches Gericht")
    }

    static func fillAtMost(_ count: Int) -> String {
        switch count {
        case 1: localized("fill_at_most_once", en: "at most once a week", de: "höchstens 1× pro Woche")
        case 2: localized("fill_at_most_twice", en: "at most twice a week", de: "höchstens 2× pro Woche")
        default:
            localized("fill_at_most", en: "at most \(count) times a week", de: "höchstens \(count)× pro Woche")
        }
    }

    static var fillUseLeftovers: String {
        localized("fill_use_leftovers", en: "Plan leftovers of what is cooked", de: "Reste vom Kochen einplanen")
    }

    static var fillSuggestion: String {
        localized("fill_suggestion", en: "Suggestion", de: "Vorschlag")
    }

    static var fillAnother: String {
        localized("fill_another", en: "Another suggestion", de: "Anderer Vorschlag")
    }

    static var fillNoPick: String {
        localized("fill_no_pick", en: "nothing suitable found", de: "nichts Passendes gefunden")
    }

    static func fillReason(_ reason: String, leftoverDay: String?) -> String? {
        switch reason {
        case "leftover":
            leftoverDay.map { localized("fill_reason_leftover", en: "leftover from \($0)", de: "Rest von \($0)") }
        case "fish": localized("fill_reason_fish", en: "brings fish", de: "bringt Fisch")
        case "legumes": localized("fill_reason_legumes", en: "brings legumes", de: "bringt Hülsenfrüchte")
        case "produce": localized("fill_reason_produce", en: "brings vegetables", de: "bringt Gemüse")
        case "rated": localized("fill_reason_rated", en: "you rated it well", de: "von dir gut bewertet")
        case "usual": localized("fill_reason_usual", en: "you eat it often", de: "isst du öfter")
        case "untried": localized("fill_reason_untried", en: "not rated yet", de: "noch nicht bewertet")
        default: nil
        }
    }

    static var fillAfter: String {
        localized("fill_after", en: "After that", de: "Danach")
    }

    static var fillCaloriesPerDay: String {
        localized("fill_calories_per_day", en: "Calories per day", de: "Kalorien pro Tag")
    }

    static var fillProteinPerDay: String {
        localized("fill_protein_per_day", en: "Protein per day", de: "Protein pro Tag")
    }

    static var fillShuffle: String {
        localized("fill_shuffle", en: "Shuffle", de: "Neu mischen")
    }

    static var fillAcceptAll: String {
        localized("fill_accept_all", en: "Accept all", de: "Alle übernehmen")
    }

    static var fillNothing: String {
        localized(
            "fill_nothing",
            en: "Nothing to suggest yet. Log a few days or rate dishes with stars.",
            de: "Noch nichts zum Vorschlagen. Erfasse ein paar Tage oder bewerte Gerichte mit Sternen."
        )
    }

    static var fillAskAssistant: String {
        localized(
            "fill_ask_assistant",
            en: "New ideas? Ask the assistant.",
            de: "Neue Ideen? Frag den Assistenten."
        )
    }

    static func fillAssistantDraft(from: String, to: String) -> String {
        localized(
            "fill_assistant_draft",
            en: "Fill the gaps in my meal plan from \(from) to \(to) with new ideas.",
            de: "Fülle die Lücken in meinem Menüplan vom \(from) bis \(to) mit neuen Ideen."
        )
    }

    private static func localized(_ key: String, en: String, de: String) -> String {
        switch currentLocale {
        case .en: en
        case .de: de
        }
    }
}
