import Foundation

// Strings introduced by the Ledger redesign of Settings, the assistant chat and
// the sign-in and system screens. Kept in their own file to avoid merge
// conflicts in the shared Localization.swift; same `localized` helper,
// re-declared privately.
extension L10n {
    static var ledgerSettingsSync: String {
        localized("ledger_settings_sync", en: "Sync", de: "Synchronisation")
    }

    static var ledgerSettingsProfile: String {
        localized("ledger_settings_profile", en: "Profile", de: "Profil")
    }

    static var ledgerSettingsCardOrder: String {
        localized("ledger_settings_card_order", en: "Order and visibility", de: "Reihenfolge und Anzeige")
    }

    static var ledgerSettingsCardOrderHint: String {
        localized(
            "ledger_settings_card_order_hint",
            en: "Drag a card to move it. Switched-off cards stay hidden on Today.",
            de: "Zum Verschieben eine Karte ziehen. Ausgeschaltete Karten bleiben auf Heute verborgen."
        )
    }

    static var ledgerSettingsStartScreen: String {
        localized("ledger_settings_start_screen", en: "Start screen", de: "Startbildschirm")
    }

    static var ledgerSettingsMealTypes: String {
        localized("ledger_settings_meal_types", en: "Meal types", de: "Mahlzeiten")
    }

    static var ledgerSettingsNotifications: String {
        localized("ledger_settings_notifications", en: "Notifications", de: "Mitteilungen")
    }

    static var ledgerSettingsLogging: String {
        localized("ledger_settings_logging", en: "Logging", de: "Erfassen")
    }

    static var ledgerSettingsActivityCredit: String {
        localized(
            "ledger_settings_activity_credit",
            en: "Activity calories credited",
            de: "Angerechnete Aktivitätskalorien"
        )
    }

    static var ledgerSettingsReminder: String {
        localized("ledger_settings_reminder", en: "Reminder", de: "Erinnerung")
    }

    static func ledgerWeeksShort(_ weeks: Int) -> String {
        localized("ledger_weeks_short", en: "\(weeks)w", de: "\(weeks) Wo.")
    }

    static var ledgerChatSuggestions: String {
        localized("ledger_chat_suggestions", en: "Try asking", de: "Zum Beispiel")
    }

    static var ledgerAssistantSteps: String {
        localized("ledger_assistant_steps", en: "Steps", de: "Schritte")
    }

    private static func localized(_ key: String, en: String, de: String) -> String {
        switch currentLocale {
        case .en: en
        case .de: de
        }
    }
}
