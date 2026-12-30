import Foundation

// Strings of the chat's approvals, worded as on the web (`chat_web_approvals*`)
// and on Android. Same `localized` helper as Localization.swift, re-declared
// privately.
extension L10n {
    static var chatApprovals: String {
        localized("chat_approvals", en: "Approvals", de: "Freigaben")
    }

    static var chatApprovalsSetting: String {
        localized("chat_approvals_setting", en: "Chat approvals", de: "Freigaben im Chat")
    }

    static var chatApprovalsIntro: String {
        localized(
            "chat_approvals_intro",
            en: "The assistant asks you before it deletes something or makes a larger change. What you turn on "
                + "here it does right away, in every chat.",
            de: "Der Assistent fragt dich, bevor er etwas löscht oder Grösseres ändert. Was du hier einschaltest, "
                + "macht er sofort, in jedem Chat."
        )
    }

    static var chatApprovalsByKind: String {
        localized("chat_approvals_by_kind", en: "Approve only", de: "Nur freigeben")
    }

    static func chatApprovalsStatus(_ preferences: Preferences) -> String {
        if ChatApproval.all.isOn(in: preferences) {
            return localized("chat_approvals_status_all", en: "Approves everything", de: "Alles freigegeben")
        }
        let total = ChatApproval.kinds.count
        let count = ChatApproval.kinds.filter { $0.isOn(in: preferences) }.count
        if count == 0 {
            return localized("chat_approvals_status_ask", en: "Asks first", de: "Fragt nach")
        }
        return localized("chat_approvals_status_some", en: "\(count) of \(total) on", de: "\(count) von \(total) an")
    }

    static func chatApprovalLabel(_ approval: ChatApproval) -> String {
        switch approval {
        case .all:
            localized("chat_approvals_all", en: "Approve everything", de: "Alles freigeben")
        case .diaryDeletes:
            localized("chat_approvals_diary_deletes", en: "Delete diary records", de: "Aus dem Tagebuch löschen")
        case .libraryDeletes:
            localized(
                "chat_approvals_library_deletes",
                en: "Delete foods and recipes",
                de: "Lebensmittel und Rezepte löschen"
            )
        case .libraryChanges:
            localized(
                "chat_approvals_library_changes",
                en: "Change foods and recipes",
                de: "Lebensmittel und Rezepte ändern"
            )
        case .bulkChanges:
            localized("chat_approvals_bulk_changes", en: "Make many changes at once", de: "Vieles auf einmal ändern")
        case .preferences:
            localized("chat_approvals_preferences", en: "Change settings", de: "Einstellungen ändern")
        }
    }

    static func chatApprovalHint(_ approval: ChatApproval) -> String {
        switch approval {
        case .all:
            localized(
                "chat_approvals_all_hint",
                en: "The assistant then never asks. Most of what it deletes or changes cannot be undone.",
                de: "Der Assistent fragt dann nie. Das meiste, was er löscht oder ändert, lässt sich nicht "
                    + "rückgängig machen."
            )
        case .diaryDeletes:
            localized(
                "chat_approvals_diary_deletes_hint",
                en: "Meals, weight, sleep, fasts, day details and supplements taken.",
                de: "Mahlzeiten, Gewicht, Schlaf, Fasten, Tagesdetails und genommene Supplemente."
            )
        case .libraryDeletes:
            localized(
                "chat_approvals_library_deletes_hint",
                en: "Also supplements, reminders and custom meals, and merging two foods. Together with their diary "
                    + "entries only if the switch above is on too.",
                de: "Auch Supplemente, Erinnerungen und eigene Mahlzeiten sowie das Zusammenführen von "
                    + "Lebensmitteln. Samt ihren Tagebucheinträgen nur, wenn auch der Schalter darüber an ist."
            )
        case .libraryChanges:
            localized(
                "chat_approvals_library_changes_hint",
                en: "Nutrition, ingredients, steps, photos and labels, also of supplements. Days already logged can "
                    + "change with them.",
                de: "Nährwerte, Zutaten, Schritte, Fotos und Labels, auch bei Supplementen. Bereits erfasste Tage "
                    + "können sich dadurch ändern."
            )
        case .bulkChanges:
            localized(
                "chat_approvals_bulk_changes_hint",
                en: "Copying a day, and more than 10 changes in one answer.",
                de: "Einen Tag kopieren und mehr als 10 Änderungen in einer Antwort."
            )
        case .preferences:
            localized(
                "chat_approvals_preferences_hint",
                en: "Replacing the time windows for meals, and removing visible nutrients, pinned insights or your "
                    + "own reference values.",
                de: "Zeitfenster für Mahlzeiten ersetzen und sichtbare Nährstoffe, angeheftete Einblicke oder "
                    + "eigene Referenzwerte entfernen."
            )
        }
    }

    private static func localized(_ key: String, en: String, de: String) -> String {
        switch currentLocale {
        case .en: en
        case .de: de
        }
    }
}
