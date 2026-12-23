import Foundation

/// What the supplement editor's schedule fields hold while the sheet is open, and how it maps to
/// and from a `ScheduleRule`. Weekdays use the server's Sun=0..Sat=6 numbering, month days are
/// 1...31 with `ScheduleRule.lastDay` (-1); each frequency keeps its own picks, so switching to
/// Weeks and back loses nothing.
struct SupplementScheduleDraft: Equatable {
    var frequency = ScheduleRule.Frequency.daily
    var interval = 1
    var weekdays: Set<Int> = []
    var monthDays: Set<Int> = []
    var startDay: String
    /// The day the sheet opened on: what an empty pick defaults to and the next due day counts from.
    let today: String

    init(today: String) {
        startDay = today
        self.today = today
    }

    /// A supplement's schedule. No rule means a weekly schedule without a day (the only legacy
    /// schedule that has none), so the draft starts on Weeks with nothing picked and asks for a day.
    init(rule: ScheduleRule?, startDate: String?, today: String) {
        self.init(today: today)
        if let startDate, let valid = ScheduleDay(iso: startDate) {
            startDay = valid.iso
        }
        guard let rule else {
            frequency = .weekly
            return
        }
        frequency = rule.frequency
        interval = rule.interval
        weekdays = Set(rule.weekdays)
        monthDays = Set(rule.monthDays)
    }

    init(supplement: Supplement, today: String) {
        self.init(
            rule: SupplementSchedule.rule(for: supplement),
            startDate: supplement.scheduleStartDate,
            today: today
        )
    }

    /// Switches the unit. The interval keeps to the new unit's maximum, and a unit with nothing
    /// picked starts on today's weekday or day of the month.
    mutating func setFrequency(_ newValue: ScheduleRule.Frequency) {
        frequency = newValue
        interval = min(interval, ScheduleRule.maxInterval(newValue))
        guard let day = ScheduleDay(iso: today) else { return }
        if newValue == .weekly, weekdays.isEmpty {
            weekdays = [day.weekday]
        }
        if newValue == .monthly, monthDays.isEmpty {
            monthDays = [day.day]
        }
    }

    mutating func setInterval(_ newValue: Int) {
        interval = min(max(newValue, 1), ScheduleRule.maxInterval(frequency))
    }

    /// An amount typed into the stepper: rounded, and kept within the unit's bounds.
    mutating func setInterval(typed amount: Double) {
        guard !amount.isNaN else { return }
        interval = Int(min(max(amount.rounded(), 1), Double(ScheduleRule.maxInterval(frequency))))
    }

    /// The rule the fields describe; nil while Weeks has no weekday or Months no day.
    var rule: ScheduleRule? {
        let count = min(max(interval, 1), ScheduleRule.maxInterval(frequency))
        switch frequency {
        case .daily:
            return ScheduleRule(frequency: .daily, interval: count)
        case .weekly:
            guard !weekdays.isEmpty else { return nil }
            let days = ScheduleRule.sortedWeekdays(weekdays)
            return ScheduleRule(frequency: .weekly, interval: count, weekdays: days)
        case .monthly:
            guard !monthDays.isEmpty else { return nil }
            let days = ScheduleRule.sortedMonthDays(monthDays)
            return ScheduleRule(frequency: .monthly, interval: count, monthDays: days)
        }
    }

    var isValid: Bool {
        rule != nil
    }

    /// Weeks or Months with nothing picked: the sheet cannot be saved.
    var isMissingDays: Bool {
        rule == nil
    }

    /// Every other day or week or month, and so on, needs a day to count from.
    var needsStartDate: Bool {
        interval > 1
    }

    /// The day the cycle is counted from, only when there is a cycle.
    var scheduleStartDate: String? {
        needsStartDate ? startDay : nil
    }

    /// 29, 30 or 31 is picked, so some months do not have the day.
    var hasShortMonthDay: Bool {
        frequency == .monthly && monthDays.contains { $0 >= 29 }
    }

    /// The first day on or after today the schedule is due.
    var nextDueDay: String? {
        SupplementSchedule.nextScheduleDay(rule, startDate: scheduleStartDate, from: today)
    }

    /// The canonical `scheduleRule` text to store.
    var ruleText: String? {
        rule?.format()
    }

    /// `scheduleType` and `scheduleDays` as builds that do not know the rule read them.
    var legacySchedule: LegacySchedule? {
        rule?.legacySchedule
    }
}
