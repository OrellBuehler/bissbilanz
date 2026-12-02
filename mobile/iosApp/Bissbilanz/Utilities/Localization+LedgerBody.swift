import Foundation

// Strings of the Ledger versions of the body-tracking screens (weight, sleep,
// fasting, supplements, calendar, pending sync) and of the insights overview,
// weight and sleep sections. Kept in its own file to avoid merge conflicts in
// the shared Localization.swift; wording follows Android's
// `strings_ledger_diary.xml`, `strings_ledger_insights.xml` and
// `strings_ledger_g4.xml` so both apps read the same.
extension L10n {
    // MARK: - Insights: shared

    static var ledgerKgUnit: String {
        localized("ledger_kg_unit", en: "kg", de: "kg")
    }

    static var ledgerInsightKcalPerDayUnit: String {
        localized("ledger_insight_kcal_per_day_unit", en: "kcal/day", de: "kcal/Tag")
    }

    static var ledgerInsightKcalAvgDaily: String {
        localized("ledger_insight_kcal_avg_daily", en: "kcal avg daily", de: "kcal Ø täglich")
    }

    static var ledgerInsightOfDays: String {
        localized("ledger_insight_of_days", en: "of days", de: "der Tage")
    }

    static func ledgerInsightDays(_ count: Int) -> String {
        count == 1
            ? localized("ledger_insight_days_one", en: "1 day", de: "1 Tag")
            : localized("ledger_insight_days", en: "\(count) days", de: "\(count) Tage")
    }

    static func ledgerInsightHours(_ value: String) -> String {
        localized("ledger_insight_hours", en: "\(value) h", de: "\(value) h")
    }

    static func ledgerInsightNights(_ count: Int) -> String {
        count == 1
            ? localized("ledger_insight_nights_one", en: "1 night", de: "1 Nacht")
            : localized("ledger_insight_nights", en: "\(count) nights", de: "\(count) Nächte")
    }

    // MARK: - Insights: omega card

    /// The adequate intake a fatty acid is read against ("AI 1.6 g").
    static func insightsOmegaReference(_ amount: String) -> String {
        localized("insights_omega_reference", en: "AI \(amount)", de: "AI \(amount)")
    }

    static var insightsOmegaNote: String {
        localized(
            "insights_omega_note",
            en: "FAO/WHO, EFSA and the Nordic Nutrition Recommendations set no target for this ratio. "
                + "What counts is getting enough of each. Eating less omega-6 is not supported by the evidence: "
                + "a higher intake of linoleic acid, the main omega-6 in food, is linked to a lower risk of heart disease.",
            de: "FAO/WHO, EFSA und die Nordic Nutrition Recommendations legen keinen Zielwert für dieses Verhältnis fest. "
                + "Entscheidend ist, von beidem genug zu bekommen. Die Studienlage spricht nicht dafür, weniger Omega-6 zu essen: "
                + "Eine höhere Zufuhr von Linolsäure, der wichtigsten Omega-6-Fettsäure in der Nahrung, geht mit einem geringeren Risiko für Herzkrankheiten einher."
        )
    }

    static var insightsOmegaLimitation: String {
        localized(
            "insights_omega_limitation",
            en: "The app counts total omega-3, so it cannot tell plant omega-3 (ALA) from the marine forms (EPA, DHA).",
            de: "Die App zählt Omega-3 insgesamt und kann daher pflanzliches Omega-3 (ALA) nicht von den marinen Formen "
                + "(EPA, DHA) unterscheiden."
        )
    }

    static var insightsOmegaSources: String {
        localized(
            "insights_omega_sources",
            en: "Sources: FAO/WHO 2010 (FAO Food and Nutrition Paper 91), EFSA 2010 (EFSA Journal 8(3):1461), "
                + "Nordic Nutrition Recommendations 2023, AHA Science Advisory 2009 (Circulation 119:902). "
                + "Adequate intakes (AI): US Dietary Reference Intakes 2005.",
            de: "Quellen: FAO/WHO 2010 (FAO Food and Nutrition Paper 91), EFSA 2010 (EFSA Journal 8(3):1461), "
                + "Nordic Nutrition Recommendations 2023, AHA Science Advisory 2009 (Circulation 119:902). "
                + "Angemessene Zufuhr (AI): US Dietary Reference Intakes 2005."
        )
    }

    static var insightsAdequacyLikelyAdequate: String {
        localized("insights_adequacy_likely_adequate", en: "Likely adequate", de: "Wahrscheinlich ausreichend")
    }

    static var insightsAdequacyNoConclusion: String {
        localized(
            "insights_adequacy_no_conclusion",
            en: "Below AI \u{2014} no conclusion",
            de: "Unter AI \u{2014} keine Aussage möglich"
        )
    }

    static var insightsAdequacyDependsOnSex: String {
        localized("insights_adequacy_depends_on_sex", en: "Depends on sex", de: "Abhängig vom Geschlecht")
    }

    static var insightsAdequacySetSex: String {
        localized(
            "insights_adequacy_set_sex",
            en: "Set your biological sex in Settings for sex-specific references.",
            de: "Lege dein biologisches Geschlecht in den Einstellungen fest für geschlechtsspezifische Referenzen."
        )
    }

    // MARK: - Insights: correlations

    static var ledgerInsightCorrelationStrong: String {
        localized("ledger_insight_correlation_strong", en: "Strong", de: "Stark")
    }

    static var ledgerInsightCorrelationModerate: String {
        localized("ledger_insight_correlation_moderate", en: "Moderate", de: "Mittel")
    }

    static var ledgerInsightCorrelationWeak: String {
        localized("ledger_insight_correlation_weak", en: "Weak", de: "Schwach")
    }

    static func ledgerInsightCorrelationScale(_ r: String) -> String {
        localized(
            "ledger_insight_correlation_scale",
            en: "Correlation \(r) on a scale from minus 1 to plus 1",
            de: "Korrelation \(r) auf einer Skala von minus 1 bis plus 1"
        )
    }

    static func ledgerInsightCorrelationWithWeight(_ nutrient: String) -> String {
        localized("ledger_insight_correlation_with_weight", en: "\(nutrient) and weight", de: "\(nutrient) und Gewicht")
    }

    static func ledgerInsightCorrelationWithSleep(_ nutrient: String) -> String {
        localized(
            "ledger_insight_correlation_with_sleep",
            en: "\(nutrient) and sleep quality",
            de: "\(nutrient) und Schlafqualität"
        )
    }

    // MARK: - Insights: nutrition

    static var ledgerInsightTefShare: String {
        localized(
            "ledger_insight_tef_share",
            en: "Share of calories burned in digestion",
            de: "Anteil der Kalorien, die bei der Verdauung verbrannt werden"
        )
    }

    static var ledgerInsightDistributionEven: String {
        localized("ledger_insight_distribution_even", en: "Even", de: "Gleichmäßig")
    }

    static var ledgerInsightDistributionMixed: String {
        localized("ledger_insight_distribution_mixed", en: "Mixed", de: "Gemischt")
    }

    static var ledgerInsightDistributionUneven: String {
        localized("ledger_insight_distribution_uneven", en: "Uneven", de: "Ungleichmäßig")
    }

    static var ledgerInsightAvgPerMeal: String {
        localized("ledger_insight_avg_per_meal", en: "Average per meal", de: "Ø pro Mahlzeit")
    }

    static var ledgerInsightMealsBelowThreshold: String {
        localized("ledger_insight_meals_below_threshold", en: "Meals below threshold", de: "Mahlzeiten unter Schwellenwert")
    }

    static var ledgerInsightBefore2pm: String {
        localized("ledger_insight_before_2pm", en: "Before 2pm", de: "Vor 14 Uhr")
    }

    static var ledgerInsightAfter2pm: String {
        localized("ledger_insight_after_2pm", en: "After 2pm", de: "Nach 14 Uhr")
    }

    static func ledgerInsightFrontLoadingSplit(_ before: Int, _ after: Int) -> String {
        localized(
            "ledger_insight_front_loading_split",
            en: "\(before) percent of calories before 2pm, \(after) percent after",
            de: "\(before) Prozent der Kalorien vor 14 Uhr, \(after) Prozent danach"
        )
    }

    static var ledgerInsightFrontLoadedDays: String {
        localized("ledger_insight_front_loaded_days", en: "Front-loaded days", de: "Vorverlagerte Tage")
    }

    static var ledgerInsightStdDeviation: String {
        localized("ledger_insight_std_deviation", en: "Standard deviation", de: "Standardabweichung")
    }

    static var ledgerInsightHighDays: String {
        localized("ledger_insight_high_days", en: "High days", de: "Hohe Tage")
    }

    static var ledgerInsightLowDays: String {
        localized("ledger_insight_low_days", en: "Low days", de: "Niedrige Tage")
    }

    static var ledgerInsightKcalOnWeekends: String {
        localized("ledger_insight_kcal_on_weekends", en: "kcal on weekends", de: "kcal am Wochenende")
    }

    // MARK: - Insights: weight

    static var ledgerInsightPlateauCause: String {
        localized("ledger_insight_plateau_cause", en: "Likely cause", de: "Ursache")
    }

    static var ledgerInsightSodiumNextDay: String {
        localized(
            "ledger_insight_sodium_next_day",
            en: "Next-day weight after high sodium",
            de: "Gewicht am Folgetag nach viel Natrium"
        )
    }

    static func ledgerInsightDayLag(_ days: Int) -> String {
        days == 1
            ? localized("ledger_insight_day_lag_one", en: "day lag", de: "Tag Verzögerung")
            : localized("ledger_insight_day_lag", en: "day lag", de: "Tage Verzögerung")
    }

    static var ledgerInsightEatingWindowFigure: String {
        localized("ledger_insight_eating_window_figure", en: "h avg eating window", de: "h Ø Essfenster")
    }

    static func ledgerInsightMealHours(_ peakHour: Int) -> String {
        localized(
            "ledger_insight_meal_hours",
            en: "Meals by hour of the day, most around \(peakHour):00",
            de: "Mahlzeiten nach Tageszeit, die meisten um \(peakHour) Uhr"
        )
    }

    static var ledgerInsightAdequacyFigure: String {
        localized("ledger_insight_adequacy_figure", en: "nutrients at 80% or more", de: "Nährstoffe bei 80% oder mehr")
    }

    // MARK: - Insights: sleep

    static func ledgerInsightSleepQualityScale(_ quality: String) -> String {
        localized(
            "ledger_insight_sleep_quality_scale",
            en: "Sleep quality \(quality) on a scale from 0 to 10",
            de: "Schlafqualität \(quality) auf einer Skala von 0 bis 10"
        )
    }

    static var ledgerInsightCaffeineCutoff: String {
        localized("ledger_insight_caffeine_cutoff", en: "caffeine cut-off", de: "Koffein-Grenze")
    }

    // MARK: - Insights: overview

    static var ledgerInsightTrends: String {
        localized("ledger_insight_trends", en: "Trends", de: "Trends")
    }

    static var ledgerInsightOfGoal: String {
        localized("ledger_insight_of_goal", en: "of goal", de: "des Ziels")
    }

    static func ledgerInsightGoalChecksMet(_ met: Int, _ total: Int) -> String {
        localized(
            "ledger_insight_goal_checks_met",
            en: "\(met) of \(total) daily goals met",
            de: "\(met) von \(total) Tageszielen erreicht"
        )
    }

    static func ledgerInsightDaysMet(_ met: Int, _ total: Int) -> String {
        localized("ledger_insight_days_met", en: "\(met)/\(total) days", de: "\(met)/\(total) Tage")
    }

    static var ledgerInsightUnder: String {
        localized("ledger_insight_under", en: "Under", de: "Unter")
    }

    static var ledgerInsightOver: String {
        localized("ledger_insight_over", en: "Over", de: "Über")
    }

    static var ledgerInsightShareOfTotal: String {
        localized("ledger_insight_share_of_total", en: "Share of total", de: "Anteil an der Gesamtmenge")
    }

    static func ledgerInsightSourceAmount(_ count: Int, _ grams: String) -> String {
        localized("ledger_insight_source_amount", en: "\(count)\u{00D7} \u{00B7} \(grams) g", de: "\(count)\u{00D7} \u{00B7} \(grams) g")
    }

    // MARK: - Body: weight

    static var ledgerBodyTarget: String {
        localized("ledger_body_target", en: "Target", de: "Ziel")
    }

    static var ledgerBodyTargetDate: String {
        localized("ledger_body_target_date", en: "Target date", de: "Zieldatum")
    }

    static var ledgerBodyOff: String {
        localized("ledger_body_off", en: "Off", de: "Aus")
    }

    // MARK: - Body: sleep

    static var ledgerBodyHoursUnit: String {
        localized("ledger_body_hours_unit", en: "h", de: "h")
    }

    static var ledgerBodyAvgQuality: String {
        localized("ledger_body_avg_quality", en: "Avg quality", de: "Ø Qualität")
    }

    static func ledgerBodyQualityValue(_ quality: String) -> String {
        localized("ledger_body_quality_value", en: "Quality \(quality)/10", de: "Qualität \(quality)/10")
    }

    static var ledgerBodyDurationTrend: String {
        localized("ledger_body_duration_trend", en: "Duration trend", de: "Schlafdauer")
    }

    static var ledgerBodyQualityTrend: String {
        localized("ledger_body_quality_trend", en: "Quality trend", de: "Schlafqualität")
    }

    // MARK: - Body: fasting

    static var ledgerBodyCustomShort: String {
        localized("ledger_body_custom_short", en: "Custom", de: "Eigene")
    }

    static var ledgerBodyThisFast: String {
        localized("ledger_body_this_fast", en: "This fast", de: "Dieses Fasten")
    }

    static func ledgerBodyToGo(_ duration: String) -> String {
        localized("ledger_body_to_go", en: "\(duration) to go", de: "noch \(duration)")
    }

    static var ledgerBodyDuration: String {
        localized("ledger_body_duration", en: "Duration", de: "Dauer")
    }

    // MARK: - Body: supplements

    static var ledgerBodyTakenToday: String {
        localized("ledger_body_taken_today", en: "taken today", de: "heute eingenommen")
    }

    static var ledgerBodyTodaysChecklist: String {
        localized("ledger_body_todays_checklist", en: "Today's checklist", de: "Checkliste für heute")
    }

    static func ledgerBodyIngredientCount(_ count: Int) -> String {
        localized("ledger_body_ingredient_count", en: "\(count) ingredients", de: "\(count) Zutaten")
    }

    static func ledgerBodyIngredientsCount(_ count: Int) -> String {
        localized("ledger_body_ingredients_count", en: "Ingredients (\(count))", de: "Zutaten (\(count))")
    }

    static func ledgerBodyIngredientNumber(_ number: Int) -> String {
        localized("ledger_body_ingredient_number", en: "Ingredient \(number)", de: "Zutat \(number)")
    }

    static func ledgerBodyReminderNumber(_ number: Int) -> String {
        localized("ledger_body_reminder_number", en: "Reminder \(number)", de: "Erinnerung \(number)")
    }

    static func ledgerBodyTakenCount(_ count: Int) -> String {
        localized("ledger_body_taken_count", en: "\(count) taken", de: "\(count) eingenommen")
    }

    private static func localized(_ key: String, en: String, de: String) -> String {
        switch currentLocale {
        case .en: en
        case .de: de
        }
    }
}
