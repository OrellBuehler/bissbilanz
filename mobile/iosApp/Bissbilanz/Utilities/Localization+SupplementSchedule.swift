import Foundation

// Strings of a supplement's schedule: the label every screen that names a schedule prints
// (worded as the web's and Android's) and the schedule editor.
extension L10n {
    /// "Daily", "Every other week: Mon, Thu", "Monthly on day 1, last day". A function of the rule
    /// and a language, so the wording is testable without switching the app's language.
    static func supplementScheduleLabel(_ rule: ScheduleRule, locale: AppLocale = L10n.currentLocale) -> String {
        switch rule.frequency {
        case .daily: dailyScheduleLabel(rule.interval, locale)
        case .weekly: weeklyScheduleLabel(rule, locale)
        case .monthly: monthlyScheduleLabel(rule, locale)
        }
    }

    private static func dailyScheduleLabel(_ interval: Int, _ locale: AppLocale) -> String {
        switch (interval, locale) {
        case (1, .en): "Daily"
        case (1, .de): "Täglich"
        case (2, .en): "Every other day"
        case (2, .de): "Jeden zweiten Tag"
        case (_, .en): "Every \(interval) days"
        case (_, .de): "Alle \(interval) Tage"
        }
    }

    private static func weeklyScheduleLabel(_ rule: ScheduleRule, _ locale: AppLocale) -> String {
        let names = supplementWeekdayNames(in: locale)
        let days = ScheduleRule.sortedWeekdays(rule.weekdays)
            .filter { names.indices.contains($0) }
            .map { names[$0] }
            .joined(separator: ", ")
        switch (rule.interval, locale) {
        case (1, _): return days
        case (2, .en): return "Every other week: \(days)"
        case (2, .de): return "Jede zweite Woche: \(days)"
        case (_, .en): return "Every \(rule.interval) weeks: \(days)"
        case (_, .de): return "Alle \(rule.interval) Wochen: \(days)"
        }
    }

    private static func monthlyScheduleLabel(_ rule: ScheduleRule, _ locale: AppLocale) -> String {
        let days = ScheduleRule.sortedMonthDays(rule.monthDays)
        let numbers = days.filter { $0 != ScheduleRule.lastDay }
        let hasLastDay = days.contains(ScheduleRule.lastDay)
        let prefix = monthlyScheduleStart(rule.interval, locale)
        switch locale {
        case .en:
            if numbers.isEmpty { return hasLastDay ? "\(prefix) on the last day" : prefix }
            var items = numbers.map { String($0) }
            if hasLastDay { items.append("last day") }
            return "\(prefix) on day \(items.joined(separator: ", "))"
        case .de:
            if numbers.isEmpty { return hasLastDay ? "\(prefix) am letzten Tag" : prefix }
            var items = numbers.map { String($0) + "." }
            if hasLastDay { items.append("letzten Tag") }
            return "\(prefix) am \(items.joined(separator: ", "))"
        }
    }

    private static func monthlyScheduleStart(_ interval: Int, _ locale: AppLocale) -> String {
        switch (interval, locale) {
        case (1, .en): "Monthly"
        case (1, .de): "Monatlich"
        case (2, .en): "Every other month"
        case (2, .de): "Jeden zweiten Monat"
        case (_, .en): "Every \(interval) months"
        case (_, .de): "Alle \(interval) Monate"
        }
    }

    /// The schedule label, then when the supplement is next due: one line under the editor's fields.
    static func supplementScheduleSummary(label: String, nextDay: String?, today: String) -> String {
        let next = nextDay.map { supplementScheduleNext(supplementScheduleDayText($0, today: today)) }
            ?? supplementScheduleNoNext
        return "\(label) \u{00B7} \(next)"
    }

    /// "today", "tomorrow" or the date of a "yyyy-MM-dd" day, for the end of a sentence.
    static func supplementScheduleDayText(_ isoDay: String, today: String) -> String {
        if isoDay == today { return L10n.today.lowercased() }
        let tomorrow = ScheduleDay(iso: today).map { ScheduleDay(epochDay: $0.epochDay + 1).iso }
        if isoDay == tomorrow { return L10n.tomorrow.lowercased() }
        return LedgerDateFormat.day(isoDay: isoDay)
    }

    static var supplementScheduleRepeats: String {
        localized("supplement_schedule_repeats", en: "Repeats", de: "Wiederholung")
    }

    static func supplementScheduleFrequency(_ frequency: ScheduleRule.Frequency) -> String {
        switch frequency {
        case .daily: localized("supplement_schedule_frequency_daily", en: "Days", de: "Tage")
        case .weekly: localized("supplement_schedule_frequency_weekly", en: "Weeks", de: "Wochen")
        case .monthly: localized("supplement_schedule_frequency_monthly", en: "Months", de: "Monate")
        }
    }

    static var supplementScheduleInterval: String {
        localized("supplement_schedule_interval", en: "Repeat interval", de: "Wiederholungsabstand")
    }

    /// The unit beside the interval's number: "1 day", "2 weeks", "3 months".
    static func supplementScheduleUnit(_ count: Int, _ frequency: ScheduleRule.Frequency) -> String {
        let isOne = count == 1
        switch frequency {
        case .daily:
            return isOne
                ? localized("supplement_schedule_unit_day", en: "day", de: "Tag")
                : localized("supplement_schedule_unit_days", en: "days", de: "Tage")
        case .weekly:
            return isOne
                ? localized("supplement_schedule_unit_week", en: "week", de: "Woche")
                : localized("supplement_schedule_unit_weeks", en: "weeks", de: "Wochen")
        case .monthly:
            return isOne
                ? localized("supplement_schedule_unit_month", en: "month", de: "Monat")
                : localized("supplement_schedule_unit_months", en: "months", de: "Monate")
        }
    }

    static var supplementScheduleMonthDays: String {
        localized("supplement_schedule_month_days", en: "Days of the month", de: "Tage des Monats")
    }

    static var supplementScheduleLastDay: String {
        localized("supplement_schedule_last_day", en: "Last day", de: "Letzter Tag")
    }

    static var supplementScheduleShortMonths: String {
        localized(
            "supplement_schedule_short_months",
            en: "Months without this day are skipped.",
            de: "Monate ohne diesen Tag werden übersprungen."
        )
    }

    static var supplementScheduleStarting: String {
        localized("supplement_schedule_starting", en: "Starting", de: "Ab")
    }

    static var supplementScheduleStartHint: String {
        localized(
            "supplement_schedule_start_hint",
            en: "Counting starts from this date.",
            de: "Die Zählung beginnt ab diesem Datum."
        )
    }

    private static func supplementScheduleNext(_ day: String) -> String {
        localized("supplement_schedule_next", en: "Next dose: \(day)", de: "Nächste Einnahme: \(day)")
    }

    private static var supplementScheduleNoNext: String {
        localized(
            "supplement_schedule_no_next",
            en: "Not due in the next 400 days",
            de: "In den nächsten 400 Tagen nicht fällig"
        )
    }

    private static func localized(_ key: String, en: String, de: String) -> String {
        switch currentLocale {
        case .en: en
        case .de: de
        }
    }
}
