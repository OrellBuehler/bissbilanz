import Foundation

/// A supplement's schedule as a recurrence rule: a subset of iCalendar's RRULE
/// (`FREQ=DAILY|WEEKLY|MONTHLY`, `INTERVAL`, `BYDAY` for weekly, `BYMONTHDAY` for monthly), counted
/// from the supplement's `scheduleStartDate`. Weekdays use the server's Sun=0..Sat=6 numbering and
/// are kept Monday first; month days are 1...31 with `lastDay` (-1) for the month's last day, last.
///
/// Mirrors `src/lib/utils/supplement-schedule.ts` on the web and the Kotlin `SupplementSchedule`;
/// `SharedFixtureTests.supplementSchedule` pins all of it against
/// `tests/fixtures/shared/supplement-schedule.json`. Pure Foundation so it compiles in the widget
/// extension too.
struct ScheduleRule: Equatable, Sendable {
    enum Frequency: String, CaseIterable, Sendable {
        case daily = "DAILY"
        case weekly = "WEEKLY"
        case monthly = "MONTHLY"
    }

    static let lastDay = -1
    static let maxLength = 120
    static let horizonDays = 400

    var frequency: Frequency
    var interval = 1
    var weekdays: [Int] = []
    var monthDays: [Int] = []

    private static let weekdayCodes = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"]

    static func maxInterval(_ frequency: Frequency) -> Int {
        switch frequency {
        case .daily: 365
        case .weekly: 52
        case .monthly: 12
        }
    }

    /// 0 for Monday ... 6 for Sunday: the order weekdays are listed and weeks are counted in.
    static func mondayIndex(of weekday: Int) -> Int {
        (weekday + 6) % 7
    }

    static func sortedWeekdays<S: Sequence>(_ days: S) -> [Int] where S.Element == Int {
        Array(Set(days)).sorted { mondayIndex(of: $0) < mondayIndex(of: $1) }
    }

    static func sortedMonthDays<S: Sequence>(_ days: S) -> [Int] where S.Element == Int {
        Array(Set(days)).sorted { monthDayRank($0) < monthDayRank($1) }
    }

    private static func monthDayRank(_ day: Int) -> Int {
        day == lastDay ? 32 : day
    }

    // MARK: - Reading and writing

    /// The rule a text describes, or nil when it is not one: reading is lenient (case, spaces, an
    /// `RRULE:` prefix, part order, repeated days), everything outside the subset is refused.
    static func parse(_ text: String?) -> ScheduleRule? {
        guard let text, text.utf16.count <= maxLength, var pairs = keyValues(of: text) else { return nil }
        guard let frequency = pairs.removeValue(forKey: "FREQ").flatMap({ Frequency(rawValue: $0) }) else {
            return nil
        }
        var rule = ScheduleRule(frequency: frequency)
        if let raw = pairs.removeValue(forKey: "INTERVAL") {
            guard let interval = wholeNumber(raw), (1 ... maxInterval(frequency)).contains(interval) else {
                return nil
            }
            rule.interval = interval
        }
        if let raw = pairs.removeValue(forKey: "BYDAY") {
            guard frequency == .weekly, let days = items(raw, weekdayNumber) else { return nil }
            rule.weekdays = sortedWeekdays(days)
        }
        if let raw = pairs.removeValue(forKey: "BYMONTHDAY") {
            guard frequency == .monthly, let days = items(raw, monthDayNumber) else { return nil }
            rule.monthDays = sortedMonthDays(days)
        }
        guard pairs.isEmpty else { return nil }
        switch frequency {
        case .daily: return rule
        case .weekly: return rule.weekdays.isEmpty ? nil : rule
        case .monthly: return rule.monthDays.isEmpty ? nil : rule
        }
    }

    /// The canonical text: `FREQ`, then `INTERVAL` when above 1, then `BYDAY` Monday first or
    /// `BYMONTHDAY` ascending with -1 last.
    func format() -> String {
        var parts = ["FREQ=\(frequency.rawValue)"]
        if interval > 1 { parts.append("INTERVAL=\(interval)") }
        switch frequency {
        case .daily:
            break
        case .weekly:
            let codes = Self.sortedWeekdays(weekdays)
                .filter { Self.weekdayCodes.indices.contains($0) }
                .map { Self.weekdayCodes[$0] }
            parts.append("BYDAY=\(codes.joined(separator: ","))")
        case .monthly:
            let days = Self.sortedMonthDays(monthDays).map { String($0) }
            parts.append("BYMONTHDAY=\(days.joined(separator: ","))")
        }
        return parts.joined(separator: ";")
    }

    /// `text` in canonical form, or nil when it is not a readable rule.
    static func normalize(_ text: String?) -> String? {
        parse(text)?.format()
    }

    private static func keyValues(of text: String) -> [String: String]? {
        var body = text.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        if body.hasPrefix("RRULE:") { body = String(body.dropFirst(6)) }
        guard !body.isEmpty else { return nil }
        var pairs: [String: String] = [:]
        for part in body.split(separator: ";", omittingEmptySubsequences: false) {
            guard let equals = part.firstIndex(of: "="), equals != part.startIndex else { return nil }
            let key = part[..<equals].trimmingCharacters(in: .whitespacesAndNewlines)
            let value = part[part.index(after: equals)...].trimmingCharacters(in: .whitespacesAndNewlines)
            guard !value.isEmpty, pairs[key] == nil else { return nil }
            pairs[key] = value
        }
        return pairs
    }

    private static func items(_ raw: String, _ convert: (String) -> Int?) -> [Int]? {
        var result: [Int] = []
        for item in raw.split(separator: ",", omittingEmptySubsequences: false) {
            guard let value = convert(item.trimmingCharacters(in: .whitespacesAndNewlines)) else { return nil }
            result.append(value)
        }
        return result
    }

    private static func weekdayNumber(_ code: String) -> Int? {
        weekdayCodes.firstIndex(of: code)
    }

    private static func monthDayNumber(_ text: String) -> Int? {
        guard let day = wholeNumber(text), day == lastDay || (1 ... 31).contains(day) else { return nil }
        return day
    }

    /// An optional minus and one to four ASCII digits, nothing else.
    private static func wholeNumber(_ text: String) -> Int? {
        let bytes = Array(text.utf8)
        let digits = bytes.first == 45 ? bytes.dropFirst() : bytes[...]
        guard (1 ... 4).contains(digits.count), digits.allSatisfy({ $0 >= 48 && $0 <= 57 }) else { return nil }
        return Int(text)
    }

    // MARK: - Legacy schedules

    /// The rule `scheduleType` and `scheduleDays` describe, or nil when they describe none (a
    /// weekly schedule without a usable day).
    static func fromLegacy(scheduleType: ScheduleType, scheduleDays: [Int]?) -> ScheduleRule? {
        switch scheduleType {
        case .daily:
            return ScheduleRule(frequency: .daily)
        case .everyOtherDay:
            return ScheduleRule(frequency: .daily, interval: 2)
        case .weekly, .specificDays:
            let days = (scheduleDays ?? []).filter { (0 ... 6).contains($0) }
            guard !days.isEmpty else { return nil }
            return ScheduleRule(frequency: .weekly, weekdays: sortedWeekdays(days))
        }
    }

    /// What `scheduleType` and `scheduleDays` are set to for builds that do not know the rule: the
    /// nearest schedule that is due at least as often.
    var legacySchedule: LegacySchedule {
        if frequency == .weekly {
            return LegacySchedule(scheduleType: .specificDays, scheduleDays: weekdays.sorted())
        }
        if frequency == .daily, interval == 2 {
            return LegacySchedule(scheduleType: .everyOtherDay, scheduleDays: nil)
        }
        return LegacySchedule(scheduleType: .daily, scheduleDays: nil)
    }

    // MARK: - Due days

    /// Whether `day` is due. A day is in the cycle when the days (daily), weeks (weekly, Monday to
    /// Sunday, so a start on any day anchors its whole week) or calendar months (monthly) since
    /// `start` are a multiple of the interval; the count runs backwards before the start, and an
    /// interval of 1, no start or an unreadable one is always in the cycle. A month without the day
    /// (the 31st in April) is skipped.
    func isDue(on day: ScheduleDay, startingOn start: ScheduleDay?) -> Bool {
        switch frequency {
        case .daily:
            return inCycle(start) { day.epochDay - $0.epochDay }
        case .weekly:
            return weekdays.contains(day.weekday) && inCycle(start) { day.weekIndex - $0.weekIndex }
        case .monthly:
            let isLast = day.day == day.daysInMonth
            guard monthDays.contains(day.day) || (isLast && monthDays.contains(Self.lastDay)) else {
                return false
            }
            return inCycle(start) { day.monthIndex - $0.monthIndex }
        }
    }

    private func inCycle(_ start: ScheduleDay?, elapsed: (ScheduleDay) -> Int) -> Bool {
        guard interval > 1, let start else { return true }
        return ScheduleDay.floorMod(elapsed(start), interval) == 0
    }
}

/// `scheduleType` and `scheduleDays` as an older build reads them.
struct LegacySchedule: Equatable, Sendable {
    let scheduleType: ScheduleType
    let scheduleDays: [Int]?
}

/// A calendar day as year, month and day, counted in the proleptic Gregorian calendar by integer
/// arithmetic, so daylight saving, the device's calendar and its time zone change nothing.
struct ScheduleDay: Equatable, Sendable {
    let year: Int
    let month: Int
    let day: Int
    /// Days since 1970-01-01.
    let epochDay: Int

    init?(year: Int, month: Int, day: Int) {
        guard (1 ... 12).contains(month), day >= 1, day <= Self.lengthOfMonth(year: year, month: month) else {
            return nil
        }
        self.year = year
        self.month = month
        self.day = day
        epochDay = Self.daysSinceEpoch(year: year, month: month, day: day)
    }

    init(epochDay: Int) {
        let civil = Self.civil(fromEpochDay: epochDay)
        year = civil.year
        month = civil.month
        day = civil.day
        self.epochDay = epochDay
    }

    /// A strict "YYYY-MM-DD"; anything else, and a day the calendar does not have, is nil.
    init?(iso: String) {
        let bytes = Array(iso.utf8)
        guard bytes.count == 10, bytes[4] == 45, bytes[7] == 45,
              let year = Self.digits(bytes[0 ..< 4]),
              let month = Self.digits(bytes[5 ..< 7]),
              let day = Self.digits(bytes[8 ..< 10])
        else { return nil }
        self.init(year: year, month: month, day: day)
    }

    /// The Gregorian day `date` falls on in `calendar`'s time zone, whatever calendar that is.
    init?(date: Date, calendar: Calendar) {
        var gregorian = Calendar(identifier: .gregorian)
        gregorian.timeZone = calendar.timeZone
        let parts = gregorian.dateComponents([.year, .month, .day], from: date)
        guard let year = parts.year, let month = parts.month, let day = parts.day else { return nil }
        self.init(year: year, month: month, day: day)
    }

    var iso: String {
        String(format: "%04d-%02d-%02d", year, month, day)
    }

    /// Sun=0..Sat=6; 1970-01-01 was a Thursday.
    var weekday: Int {
        Self.floorMod(epochDay + 4, 7)
    }

    /// The number of the Monday-to-Sunday week the day is in.
    var weekIndex: Int {
        Self.floorDiv(epochDay + 3, 7)
    }

    var monthIndex: Int {
        year * 12 + month
    }

    var daysInMonth: Int {
        Self.lengthOfMonth(year: year, month: month)
    }

    static func floorDiv(_ value: Int, _ divisor: Int) -> Int {
        let quotient = value / divisor
        return value % divisor != 0 && (value < 0) != (divisor < 0) ? quotient - 1 : quotient
    }

    static func floorMod(_ value: Int, _ divisor: Int) -> Int {
        ((value % divisor) + divisor) % divisor
    }

    private static func digits(_ bytes: ArraySlice<UInt8>) -> Int? {
        var value = 0
        for byte in bytes {
            guard byte >= 48, byte <= 57 else { return nil }
            value = value * 10 + Int(byte - 48)
        }
        return value
    }

    private static func lengthOfMonth(year: Int, month: Int) -> Int {
        switch month {
        case 2: isLeap(year) ? 29 : 28
        case 4, 6, 9, 11: 30
        default: 31
        }
    }

    private static func isLeap(_ year: Int) -> Bool {
        (year % 4 == 0 && year % 100 != 0) || year % 400 == 0
    }

    /// Days from 1970-01-01 to the day (Howard Hinnant's `days_from_civil`).
    private static func daysSinceEpoch(year: Int, month: Int, day: Int) -> Int {
        let shifted = month <= 2 ? year - 1 : year
        let era = (shifted >= 0 ? shifted : shifted - 399) / 400
        let yearOfEra = shifted - era * 400
        let dayOfYear = (153 * ((month + 9) % 12) + 2) / 5 + day - 1
        let dayOfEra = yearOfEra * 365 + yearOfEra / 4 - yearOfEra / 100 + dayOfYear
        return era * 146_097 + dayOfEra - 719_468
    }

    /// The inverse of `daysSinceEpoch` (Howard Hinnant's `civil_from_days`).
    private static func civil(fromEpochDay epochDay: Int) -> (year: Int, month: Int, day: Int) {
        let shifted = epochDay + 719_468
        let era = (shifted >= 0 ? shifted : shifted - 146_096) / 146_097
        let dayOfEra = shifted - era * 146_097
        let yearOfEra = (dayOfEra - dayOfEra / 1460 + dayOfEra / 36524 - dayOfEra / 146_096) / 365
        let dayOfYear = dayOfEra - (365 * yearOfEra + yearOfEra / 4 - yearOfEra / 100)
        let marchBased = (5 * dayOfYear + 2) / 153
        let day = dayOfYear - (153 * marchBased + 2) / 5 + 1
        let month = marchBased < 10 ? marchBased + 3 : marchBased - 9
        return (yearOfEra + era * 400 + (month <= 2 ? 1 : 0), month, day)
    }
}

/// Schedule maths for supplements — which days a supplement is due, when its reminder times fall
/// and when it is next due. Pure Foundation so it compiles in the widget extension too.
///
/// A supplement's schedule is its `ScheduleRule`: the `scheduleRule` text when it can be read,
/// otherwise the rule `scheduleType` and `scheduleDays` describe. Days are plain calendar days
/// ("YYYY-MM-DD", or the day an instant falls on in a calendar's time zone), never instants.
enum SupplementSchedule {
    /// The rule a supplement follows: `scheduleRule` when readable, else the legacy fields' rule.
    static func rule(scheduleRule: String?, scheduleType: ScheduleType, scheduleDays: [Int]?) -> ScheduleRule? {
        ScheduleRule.parse(scheduleRule)
            ?? ScheduleRule.fromLegacy(scheduleType: scheduleType, scheduleDays: scheduleDays)
    }

    static func rule(for supplement: Supplement) -> ScheduleRule? {
        rule(
            scheduleRule: supplement.scheduleRule,
            scheduleType: supplement.scheduleType,
            scheduleDays: supplement.scheduleDays
        )
    }

    /// Whether `rule` is due on `day` ("YYYY-MM-DD"). No rule or an unreadable day is never due.
    static func isScheduleDue(_ rule: ScheduleRule?, startDate: String?, day: String) -> Bool {
        guard let on = ScheduleDay(iso: day) else { return false }
        return isDue(rule, startDate: startDate, on: on)
    }

    /// The first day on or after `from` that `rule` is due, looking 400 days ahead; nil when there
    /// is none (a rule that never comes up, an unreadable day).
    static func nextScheduleDay(_ rule: ScheduleRule?, startDate: String?, from: String) -> String? {
        guard let rule, let first = ScheduleDay(iso: from) else { return nil }
        let start = startDate.flatMap { ScheduleDay(iso: $0) }
        for offset in 0 ... ScheduleRule.horizonDays {
            let day = ScheduleDay(epochDay: first.epochDay + offset)
            if rule.isDue(on: day, startingOn: start) { return day.iso }
        }
        return nil
    }

    /// Determine if a supplement is due on the calendar day `date` falls on in `calendar`'s time
    /// zone. An instant that has no Gregorian day counts as due, so it never hides a supplement.
    static func isDue(
        scheduleRule: String? = nil,
        scheduleType: ScheduleType,
        scheduleDays: [Int]?,
        scheduleStartDate: String?,
        on date: Date,
        calendar: Calendar = .current
    ) -> Bool {
        guard let day = ScheduleDay(date: date, calendar: calendar) else { return true }
        let resolved = rule(scheduleRule: scheduleRule, scheduleType: scheduleType, scheduleDays: scheduleDays)
        return isDue(resolved, startDate: scheduleStartDate, on: day)
    }

    static func isDue(_ supplement: Supplement, on date: Date, calendar: Calendar = .current) -> Bool {
        isDue(
            scheduleRule: supplement.scheduleRule,
            scheduleType: supplement.scheduleType,
            scheduleDays: supplement.scheduleDays,
            scheduleStartDate: supplement.scheduleStartDate,
            on: date,
            calendar: calendar
        )
    }

    /// Whether a supplement is due on a calendar day ("YYYY-MM-DD"). An unreadable day counts as
    /// due, so a bad value never hides a supplement. A day string names a calendar day whatever
    /// the device's calendar is, so `calendar` no longer changes the answer.
    static func isDue(_ supplement: Supplement, onDay day: String, calendar: Calendar = .current) -> Bool {
        guard let scheduleDay = ScheduleDay(iso: day) else { return true }
        return isDue(rule(for: supplement), startDate: supplement.scheduleStartDate, on: scheduleDay)
    }

    private static func isDue(_ rule: ScheduleRule?, startDate: String?, on day: ScheduleDay) -> Bool {
        guard let rule else { return false }
        return rule.isDue(on: day, startingOn: startDate.flatMap { ScheduleDay(iso: $0) })
    }

    /// Strictly parse an `HH:MM` wall-clock reminder time. Returns nil on anything else so a
    /// corrupted server value degrades to "no reminder" instead of crashing the scheduler.
    static func parseTime(_ hhmm: String) -> (hour: Int, minute: Int)? {
        let parts = hhmm.split(separator: ":", omittingEmptySubsequences: false)
        guard parts.count == 2, parts[0].count == 2, parts[1].count == 2,
              let hour = Int(parts[0]), let minute = Int(parts[1]),
              (0 ... 23).contains(hour), (0 ... 59).contains(minute)
        else { return nil }
        return (hour, minute)
    }

    /// Every due-day occurrence of `hhmm` strictly after `from` within the next `days` days,
    /// ascending. Inactive supplements and unparseable times yield nothing, and so does a window
    /// the schedule does not come up in (a monthly supplement in a short window).
    static func occurrences(
        for supplement: Supplement,
        hhmm: String,
        from: Date = Date(),
        days: Int,
        calendar: Calendar = .current
    ) -> [Date] {
        guard supplement.isActive, let time = parseTime(hhmm) else { return [] }
        var result: [Date] = []
        let today = calendar.startOfDay(for: from)
        for offset in 0 ..< days {
            guard let day = calendar.date(byAdding: .day, value: offset, to: today),
                  isDue(supplement, on: day, calendar: calendar),
                  let fireDate = calendar.date(
                      bySettingHour: time.hour, minute: time.minute, second: 0, of: day
                  ),
                  fireDate > from
            else { continue }
            result.append(fireDate)
        }
        return result
    }

    /// Every occurrence of every reminder time on `supplement`, ascending.
    static func allOccurrences(
        for supplement: Supplement,
        from: Date = Date(),
        days: Int,
        calendar: Calendar = .current
    ) -> [Date] {
        (supplement.reminderTimes ?? [])
            .flatMap { occurrences(for: supplement, hhmm: $0, from: from, days: days, calendar: calendar) }
            .sorted()
    }
}
