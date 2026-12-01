import Foundation

// Insights: the period an insight is based on, and rough estimates below the
// normal threshold. Same wording as the web (messages/ledger-insights) and
// Android (strings_insight_ranges.xml). Kept in its own file to avoid merge
// conflicts in the shared Localization.swift; same `localized` helper,
// re-declared privately.
extension L10n {
    static func insightsBasedOnDays(_ count: Int) -> String {
        localized(
            "insights_based_on_days",
            en: "Based on the last \(count) days",
            de: "Basierend auf den letzten \(count) Tagen"
        )
    }

    static func insightsRoughDays(_ count: Int) -> String {
        localized(
            "insights_rough_days",
            en: "Rough estimate: \(count) days of data. More data makes this more accurate.",
            de: "Grobe Schätzung: Daten von \(count) Tagen. Mehr Daten machen sie genauer."
        )
    }

    static func insightsRoughWeeks(_ count: Int) -> String {
        localized(
            "insights_rough_weeks",
            en: "Rough estimate: \(count) weeks of data. More data makes this more accurate.",
            de: "Grobe Schätzung: Daten von \(count) Wochen. Mehr Daten machen sie genauer."
        )
    }

    static func insightsRoughWeekdayWeekend(weekdays: Int, weekend: Int) -> String {
        localized(
            "insights_rough_weekday_weekend",
            en: "Rough estimate: \(weekdays) weekdays and \(weekend) weekend days. More data makes this more accurate.",
            de: "Grobe Schätzung: \(weekdays) Wochentage und \(weekend) Wochenendtage. Mehr Daten machen sie genauer."
        )
    }

    static func insightsRoughTdee(weighIns: Int, days: Int) -> String {
        localized(
            "insights_rough_tdee",
            en: "Rough estimate: \(weighIns) weigh-ins and \(days) logged days. More data makes this more accurate.",
            de: "Grobe Schätzung: \(weighIns) Gewichtsmessungen und \(days) erfasste Tage. Mehr Daten machen sie genauer."
        )
    }

    static var insightsRoughForecast: String {
        localized(
            "insights_rough_forecast",
            en: "Rough estimate: the weight trend rests on few weigh-ins. More data makes this more accurate.",
            de: "Grobe Schätzung: Der Gewichtstrend beruht auf wenigen Gewichtsmessungen. Mehr Daten machen sie genauer."
        )
    }

    static func insightsTdeeNeedsWeighIns(_ count: Int) -> String {
        localized(
            "insights_tdee_needs_weighins",
            en: "\(count) more weigh-ins needed to estimate this",
            de: "Noch \(count) weitere Gewichtsmessungen nötig, um dies zu schätzen"
        )
    }

    static func insightsTdeeNeedsDays(_ count: Int) -> String {
        localized(
            "insights_tdee_needs_days",
            en: "\(count) more days of food logged needed to estimate this",
            de: "Noch \(count) weitere Tage mit erfassten Mahlzeiten nötig, um dies zu schätzen"
        )
    }

    static func insightsTdeeNeedsBoth(weighIns: Int, days: Int) -> String {
        localized(
            "insights_tdee_needs_both",
            en: "Needs \(weighIns) more weigh-ins and \(days) more days of food logged",
            de: "Benötigt noch \(weighIns) weitere Gewichtsmessungen und \(days) weitere Tage mit erfassten Mahlzeiten"
        )
    }

    static func insightsTdeeNeedsSpan(_ count: Int) -> String {
        localized(
            "insights_tdee_needs_span",
            en: "Needs weigh-ins spread over at least \(count) days",
            de: "Braucht Gewichtsmessungen über mindestens \(count) Tage verteilt"
        )
    }

    static func insightsNeedsFoodDays(_ count: Int) -> String {
        localized(
            "insights_needs_food_days",
            en: "Needs \(count) days with food logged.",
            de: "Braucht \(count) Tage mit erfassten Mahlzeiten."
        )
    }

    static func insightsNeedsTimedFoodDays(_ count: Int) -> String {
        localized(
            "insights_needs_timed_food_days",
            en: "Needs \(count) days with food entries that have a time of day.",
            de: "Braucht \(count) Tage mit Mahlzeiten inklusive Uhrzeit."
        )
    }

    static func insightsNeedsWeekdayWeekendDays(_ count: Int) -> String {
        localized(
            "insights_needs_weekday_weekend_days",
            en: "Needs \(count) logged weekdays and \(count) logged weekend days.",
            de: "Braucht \(count) erfasste Wochentage und \(count) erfasste Wochenendtage."
        )
    }

    static func insightsNeedsFoodWeeks(_ count: Int) -> String {
        localized(
            "insights_needs_food_weeks",
            en: "Needs \(count) weeks with food logged.",
            de: "Braucht \(count) Wochen mit erfassten Mahlzeiten."
        )
    }

    private static func localized(_ key: String, en: String, de: String) -> String {
        switch currentLocale {
        case .en: en
        case .de: de
        }
    }
}
