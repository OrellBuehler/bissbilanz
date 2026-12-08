import Foundation

// Strings of Today's big number (`todayHeroFigure`) and its setting, worded as
// the web's `ledger_kcal_*` and `ledger_settings_today_figure*` messages.
extension L10n {
    static var ledgerKcalEatenUnit: String {
        localized("ledger_kcal_eaten_unit", en: "kcal eaten", de: "kcal gegessen")
    }

    static var ledgerKcalBudget: String {
        localized("ledger_kcal_budget", en: "kcal budget", de: "kcal Budget")
    }

    static func ledgerKcalLeftCaption(_ kcal: String) -> String {
        localized("ledger_kcal_left_caption", en: "\(kcal) left", de: "\(kcal) übrig")
    }

    static func ledgerKcalOverCaption(_ kcal: String) -> String {
        localized("ledger_kcal_over_caption", en: "\(kcal) over", de: "\(kcal) zu viel")
    }

    static var ledgerKcalNoGoal: String {
        localized("ledger_kcal_no_goal", en: "No calorie goal set", de: "Kein Kalorienziel festgelegt")
    }

    static var ledgerSetGoal: String {
        localized("ledger_set_goal", en: "Set a goal", de: "Ziel festlegen")
    }

    static var ledgerCaloriesProgress: String {
        localized(
            "ledger_calories_progress",
            en: "Calories eaten against the goal",
            de: "Gegessene Kalorien im Verhältnis zum Ziel"
        )
    }

    static var ledgerSettingsTodayFigure: String {
        localized("ledger_settings_today_figure", en: "Big number on Today", de: "Große Zahl auf Heute")
    }

    static var ledgerSettingsTodayFigureDesc: String {
        localized(
            "ledger_settings_today_figure_desc",
            en: "What the large number at the top of Today shows. The other two figures appear below it.",
            de: "Was die große Zahl oben auf Heute zeigt. Die anderen beiden Werte stehen darunter."
        )
    }

    static var ledgerSettingsTodayFigureRemaining: String {
        localized("ledger_settings_today_figure_remaining", en: "Calories left", de: "Kalorien übrig")
    }

    static var ledgerSettingsTodayFigureEaten: String {
        localized("ledger_settings_today_figure_eaten", en: "Calories eaten", de: "Kalorien gegessen")
    }

    static var ledgerSettingsTodayFigureBudget: String {
        localized("ledger_settings_today_figure_budget", en: "Day's budget", de: "Tagesbudget")
    }

    private static func localized(_ key: String, en: String, de: String) -> String {
        switch currentLocale {
        case .en: en
        case .de: de
        }
    }
}
