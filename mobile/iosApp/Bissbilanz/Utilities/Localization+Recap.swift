import Foundation

// Strings of the yearly review around the embedded page, worded as the web's
// `recap_*` messages. The story itself is translated by the page.
extension L10n {
    static var recapLoading: String {
        localized("recap_loading", en: "Adding up your year …", de: "Dein Jahr wird zusammengezählt …")
    }

    static var recapMissingTitle: String {
        localized("recap_missing_title", en: "No review for this year", de: "Keine Jahresbilanz für dieses Jahr")
    }

    static func recapMissingBody(days: Int) -> String {
        localized(
            "recap_missing_body",
            en: "A review needs at least \(days) logged days and opens on 31 December.",
            de: "Eine Jahresbilanz braucht mindestens \(days) erfasste Tage und öffnet am 31. Dezember."
        )
    }

    static var recapFailedTitle: String {
        localized("recap_failed_title", en: "The review did not load", de: "Die Jahresbilanz wurde nicht geladen")
    }

    static var recapFailedBody: String {
        localized(
            "recap_failed_body",
            en: "Check your connection and try again.",
            de: "Prüfe deine Verbindung und versuche es nochmals."
        )
    }

    static var recapRetry: String {
        localized("recap_retry", en: "Try again", de: "Nochmals versuchen")
    }

    static func recapBannerTitle(year: Int) -> String {
        localized("recap_banner_title", en: "Your \(year) is closed", de: "Dein \(year) ist abgeschlossen")
    }

    static var recapBannerBody: String {
        localized(
            "recap_banner_body",
            en: "See your year in review: what you ate, when, and what it added up to.",
            de: "Sieh dir deine Jahresbilanz an: was du gegessen hast, wann, und was dabei zusammenkam."
        )
    }

    static var recapBannerAction: String {
        localized("recap_banner_action", en: "Watch it", de: "Ansehen")
    }

    static var recapBannerDismiss: String {
        localized("recap_banner_dismiss", en: "Not now", de: "Nicht jetzt")
    }

    static var recapSectionTitle: String {
        localized("recap_section_title", en: "Year in review", de: "Jahresbilanz")
    }

    static var recapSectionPreview: String {
        localized("recap_section_preview", en: "Preview", de: "Vorschau")
    }

    private static func localized(_ key: String, en: String, de: String) -> String {
        switch currentLocale {
        case .en: en
        case .de: de
        }
    }
}
