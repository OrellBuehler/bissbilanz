import Foundation

// Strings of the user's own ratings, worded as the web's `ledger_rating_*` messages
// and Android's `strings_ledger_ratings.xml`.
extension L10n {
    static var ratingTitle: String {
        localized("rating_title", en: "Rating", de: "Bewertung")
    }

    static func ratingStars(_ stars: Int) -> String {
        if stars == 1 {
            return localized("rating_stars_one", en: "1 star", de: "1 Stern")
        }
        return localized("rating_stars_other", en: "\(stars) stars", de: "\(stars) Sterne")
    }

    static func ratingOfFive(_ stars: Int) -> String {
        localized("rating_of_five", en: "\(stars) of 5", de: "\(stars) von 5")
    }

    static func ratingSpoken(_ stars: Int) -> String {
        localized("rating_spoken", en: "Rated \(stars) of 5", de: "Mit \(stars) von 5 bewertet")
    }

    static var ratingNote: String {
        localized("rating_note", en: "Note", de: "Notiz")
    }

    static var ratingNotePlaceholder: String {
        localized("rating_note_placeholder", en: "What was good, what wasn't?", de: "Was war gut, was nicht?")
    }

    static func ratingNoteQuote(_ note: String) -> String {
        localized("rating_note_quote", en: "“\(note)”", de: "„\(note)“")
    }

    static var ratingRemove: String {
        localized("rating_remove", en: "Remove", de: "Entfernen")
    }

    static var ratingRemoveSpoken: String {
        localized("rating_remove_spoken", en: "Remove rating", de: "Bewertung entfernen")
    }

    static var ratingUndo: String {
        localized("rating_undo", en: "Undo", de: "Rückgängig")
    }

    static var ratingSaveFailed: String {
        localized(
            "rating_save_failed",
            en: "Couldn't save the rating",
            de: "Die Bewertung konnte nicht gespeichert werden"
        )
    }

    static var ratingTab: String {
        localized("rating_tab", en: "Rated", de: "Bewertet")
    }

    static var ratingEmptyTitle: String {
        localized("rating_empty_title", en: "Nothing rated yet", de: "Noch nichts bewertet")
    }

    /// The Foods tab opens the log form, so this names the way from there.
    static var ratingEmpty: String {
        localized(
            "rating_empty",
            en: "Open a food's details and tap its stars. Everything you rate is listed here, best first.",
            de: "Öffne die Details eines Lebensmittels und tippe auf die Sterne. Alles Bewertete steht dann hier, das Beste zuerst."
        )
    }

    static func ratingNoMatch(_ query: String) -> String {
        localized("rating_no_match", en: "No rated food matches “\(query)”", de: "Nichts Bewertetes passt zu „\(query)“")
    }

    static var ratingSearchAll: String {
        localized("rating_search_all", en: "Search all foods", de: "Alle Lebensmittel durchsuchen")
    }

    static var ratingPromptTitle: String {
        localized("rating_prompt_title", en: "How was it?", de: "Wie war’s?")
    }

    static var ratingPromptSettingDescription: String {
        localized(
            "rating_prompt_setting_description",
            en: "Asks about yesterday's biggest meal without a rating. Always at the top.",
            de: "Fragt nach der größten Mahlzeit von gestern ohne Bewertung. Immer ganz oben."
        )
    }

    static func ratingPromptDismiss(_ name: String) -> String {
        localized("rating_prompt_dismiss", en: "Don't ask about \(name) again", de: "Nicht mehr nach \(name) fragen")
    }

    static func ratingSaved(_ name: String, stars: Int) -> String {
        localized("rating_saved", en: "\(name): \(stars) of 5 stars", de: "\(name): \(stars) von 5 Sternen")
    }

    static var ratingAddNote: String {
        localized("rating_add_note", en: "Add note", de: "Notiz hinzufügen")
    }

    private static func localized(_ key: String, en: String, de: String) -> String {
        switch currentLocale {
        case .en: en
        case .de: de
        }
    }
}
