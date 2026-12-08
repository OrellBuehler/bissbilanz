import Foundation

enum DateFormatting {
    private static let isoFormatter: DateFormatter = {
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd"
        f.locale = Locale(identifier: "en_US_POSIX")
        return f
    }()

    private static let isoDateTimeFormatter: DateFormatter = {
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd'T'HH:mm:ss'Z'"
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(secondsFromGMT: 0)
        return f
    }()

    private static let isoDateTimeFractionalFormatter: DateFormatter = {
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'"
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(secondsFromGMT: 0)
        return f
    }()

    private static let timeFormatter: DateFormatter = {
        let f = DateFormatter()
        f.timeStyle = .short
        f.dateStyle = .none
        return f
    }()

    static func isoString(from date: Date) -> String {
        isoFormatter.string(from: date)
    }

    /// UTC ISO-8601 timestamp ("2026-06-12T05:30:00Z") — the wire format for
    /// `bedtime`/`wakeTime`.
    static func isoDateTimeString(from date: Date) -> String {
        isoDateTimeFormatter.string(from: date)
    }

    /// Parses ISO-8601 timestamps with or without fractional seconds (the
    /// server serializes with milliseconds, the app writes without).
    static func isoDateTime(from string: String) -> Date? {
        isoDateTimeFractionalFormatter.date(from: string) ?? isoDateTimeFormatter.date(from: string)
    }

    static func timeString(from date: Date) -> String {
        timeFormatter.string(from: date)
    }

    /// "07:30": the 24-hour time of `date` in `calendar`'s zone (the device's),
    /// whatever the region's own convention, so a column of times has one width.
    static func clockTime(from date: Date, calendar: Calendar = .current) -> String {
        let clock = calendar.dateComponents([.hour, .minute], from: date)
        return String(format: "%02d:%02d", clock.hour ?? 0, clock.minute ?? 0)
    }

    /// The "yyyy-MM-dd" day `date` falls on in `calendar`'s zone, counted in
    /// the Gregorian calendar whatever the device's own, as entry dates are.
    static func isoDay(of date: Date, calendar: Calendar = .current) -> String {
        var gregorian = Calendar(identifier: .gregorian)
        gregorian.timeZone = calendar.timeZone
        let day = gregorian.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", day.year ?? 0, day.month ?? 0, day.day ?? 0)
    }

    /// A picked time-of-day placed on a picked day, as the UTC ISO-8601 `eatenAt`
    /// wire value. Seconds are zeroed so a re-save doesn't nudge the timestamp.
    /// `nil` when the two can't be combined — the caller then leaves `eatenAt`
    /// alone rather than writing a wrong time.
    ///
    /// Assembled from components rather than with `date(bySettingHour:of:)`: that
    /// one searches *forward* from `day`, so an afternoon `day` (the picker falls
    /// back to the logged instant when an entry carries no date string) plus a
    /// morning `time` lands the meal on tomorrow.
    static func eatenAtString(time: Date, on day: Date, calendar: Calendar = .current) -> String? {
        let clock = calendar.dateComponents([.hour, .minute], from: time)
        var components = calendar.dateComponents([.year, .month, .day], from: day)
        components.hour = clock.hour ?? 0
        components.minute = clock.minute ?? 0
        components.second = 0
        guard let combined = calendar.date(from: components) else { return nil }
        return isoDateTimeString(from: combined)
    }

    /// `date` with its wall-clock hour and/or minute swapped, the day and the
    /// other clock field kept and seconds zeroed. Used by the time wheels so each
    /// wheel writes only its own field instead of round-tripping a whole `Date`.
    static func replacingClock(
        of date: Date, hour: Int? = nil, minute: Int? = nil, calendar: Calendar = .current
    ) -> Date {
        var components = calendar.dateComponents([.year, .month, .day, .hour, .minute], from: date)
        if let hour { components.hour = hour }
        if let minute { components.minute = minute }
        components.second = 0
        return calendar.date(from: components) ?? date
    }

    /// `date` moved onto the calendar day of `day`, keeping its wall-clock time.
    static func replacingDay(of date: Date, with day: Date, calendar: Calendar = .current) -> Date {
        let picked = calendar.dateComponents([.year, .month, .day], from: day)
        var components = calendar.dateComponents([.hour, .minute, .second], from: date)
        components.year = picked.year
        components.month = picked.month
        components.day = picked.day
        return calendar.date(from: components) ?? date
    }

    /// The instant `eatenAt` placed on `toDate` ("yyyy-MM-dd"), keeping its
    /// wall-clock time in `calendar`'s zone. Built from components rather than by
    /// adding whole days of seconds, so the time survives a DST change. `nil`
    /// stays `nil`; unparseable input comes back unchanged.
    static func eatenAt(_ eatenAt: String?, onDate toDate: String, calendar: Calendar = .current) -> String? {
        guard let eatenAt else { return nil }
        let parts = toDate.split(separator: "-").compactMap { Int($0) }
        guard let instant = isoDateTime(from: eatenAt), parts.count == 3 else { return eatenAt }
        let clock = calendar.dateComponents([.hour, .minute, .second], from: instant)
        var components = DateComponents()
        components.year = parts[0]
        components.month = parts[1]
        components.day = parts[2]
        components.hour = clock.hour ?? 0
        components.minute = clock.minute ?? 0
        components.second = clock.second ?? 0
        guard let combined = calendar.date(from: components) else { return eatenAt }
        return isoDateTimeString(from: combined)
    }

    static func date(from isoString: String) -> Date? {
        // ICU parsing is lenient about punctuation (e.g. "2026/03/12" matches
        // "yyyy-MM-dd"); round-trip to accept canonical ISO strings only.
        guard let date = isoFormatter.date(from: isoString),
              isoFormatter.string(from: date) == isoString
        else { return nil }
        return date
    }

    /// The language the app runs in, with the device's region: dates are
    /// written in the language of the text around them, not the region's (a
    /// German app on an English-region phone printed "December"). The app
    /// stores its language under "app_locale" (the Settings picker, or the
    /// `-app_locale` launch argument); before that, and in the widgets, it is
    /// the first of the device's languages the app ships, else English.
    static var displayLocale: Locale {
        let region = Locale.current.region?.identifier ?? "CH"
        return Locale(identifier: "\(appLanguage)_\(region)")
    }

    /// The app's language alone, for figures: a German app writes "17,5" like
    /// the Android app, whatever the region's own convention.
    static var numberLocale: Locale {
        Locale(identifier: appLanguage)
    }

    private static var appLanguage: String {
        let shipped = ["en", "de"]
        return UserDefaults.standard.string(forKey: "app_locale")
            ?? Locale.preferredLanguages.map { String($0.prefix(2)) }.first { shipped.contains($0) }
            ?? "en"
    }

    /// "1 Dec 2026" / "1. Dez. 2026".
    static func displayString(from date: Date) -> String {
        date.formatted(.dateTime.day().month(.abbreviated).year().locale(displayLocale))
    }

    /// "December 2026" / "Dezember 2026".
    static func monthYear(from date: Date) -> String {
        date.formatted(.dateTime.month(.wide).year().locale(displayLocale))
    }

    /// The span every client lets an entry be dated into, matching the server's
    /// own bound. Wide enough that no real log is refused, narrow enough that a
    /// few flicks of a date picker can't park a meal in the year 3000.
    static let entryDateRange: ClosedRange<Date> = {
        let start = date(from: "1900-01-01") ?? Date(timeIntervalSince1970: -2_208_988_800)
        let end = date(from: "2100-12-31") ?? Date(timeIntervalSince1970: 4_133_894_400)
        return start ... end
    }()

    static var today: String {
        isoString(from: AppClock.now)
    }

    /// The day `days` before `date`: entries dated after it fall within the
    /// last `days` days, counting the day of `date` itself.
    static func isoDay(daysBefore days: Int, from date: Date = AppClock.now) -> String {
        isoString(from: date.adding(days: -days))
    }

    /// `entries` dated after `cutoffDay` (all of them when nil), oldest first.
    /// Entry dates are canonical "yyyy-MM-dd" days, which order chronologically
    /// as plain strings, so nothing is parsed here: parsing both dates in every
    /// comparison over the whole history hung the weight chart for seconds
    /// (BISSBILANZ-4A).
    static func chronological<T>(_ entries: [T], after cutoffDay: String?, day: (T) -> String) -> [T] {
        let inRange = cutoffDay.map { cutoff in entries.filter { day($0) > cutoff } } ?? entries
        return inRange.sorted { day($0) < day($1) }
    }

    /// Whole days between two "yyyy-MM-dd" strings, ignoring direction.
    /// Unparseable input counts as infinitely far.
    static func dayDistance(_ a: String, _ b: String) -> Int {
        guard let dateA = date(from: a), let dateB = date(from: b) else { return .max }
        return abs(Calendar.current.dateComponents([.day], from: dateA, to: dateB).day ?? 0)
    }
}

extension Date {
    var isoDateString: String {
        DateFormatting.isoString(from: self)
    }

    func adding(days: Int) -> Date {
        Calendar.current.date(byAdding: .day, value: days, to: self) ?? self
    }

    func adding(months: Int) -> Date {
        Calendar.current.date(byAdding: .month, value: months, to: self) ?? self
    }

    var isToday: Bool {
        Calendar.current.isDate(self, inSameDayAs: AppClock.now)
    }

    var startOfMonth: Date {
        let components = Calendar.current.dateComponents([.year, .month], from: self)
        return Calendar.current.date(from: components) ?? self
    }

    var daysInMonth: Int {
        Calendar.current.range(of: .day, in: .month, for: self)?.count ?? 30
    }

    var weekdayOffset: Int {
        let weekday = Calendar.current.component(.weekday, from: startOfMonth)
        // Convert to Monday=0 based
        return (weekday + 5) % 7
    }
}
