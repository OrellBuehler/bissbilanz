import Foundation

/// Dates as the Ledger screens print them, in the app's language rather than
/// the device's region (a German app printed "December" and "Dec").
enum LedgerDateFormat {
    /// The app's language with the device's region. Reads `L10n.currentLocale`,
    /// so a view that formats with it redraws when the language changes.
    static var locale: Locale {
        let region = Locale.current.region?.identifier ?? "CH"
        return Locale(identifier: "\(L10n.currentLocale.rawValue)_\(region)")
    }

    /// "Monday, 30 Nov" (the screen header eyebrows).
    static func weekdayDayMonth(_ date: Date) -> String {
        date.formatted(.dateTime.weekday(.wide).day().month(.abbreviated).locale(locale))
    }

    /// "24 – 30 Nov" for the days `from` through `to`.
    static func dayRange(from start: Date, to end: Date) -> String {
        guard start < end else { return weekdayDayMonth(end) }
        return (start ..< end).formatted(.interval.day().month(.abbreviated).locale(locale))
    }

    /// "30 Nov 2026" / "30. Nov. 2026": a day in a row, a chip or a caption.
    static func day(_ date: Date) -> String {
        date.formatted(.dateTime.day().month(.abbreviated).year().locale(locale))
    }

    /// The date of a "yyyy-MM-dd" day, or the string itself when it does not parse.
    static func day(isoDay: String) -> String {
        DateFormatting.date(from: isoDay).map { day($0) } ?? isoDay
    }

    /// "Today", "Yesterday" or the date of a "yyyy-MM-dd" day.
    static func relativeDay(isoDay: String) -> String {
        if isoDay == DateFormatting.today { return L10n.today }
        if isoDay == DateFormatting.isoDay(daysBefore: 1) { return L10n.yesterday }
        return day(isoDay: isoDay)
    }

    /// "December 2026" / "Dezember 2026".
    static func monthYear(_ month: Date) -> String {
        month.formatted(.dateTime.month(.wide).year().locale(locale))
    }

    /// Chart axis dates, "2 Nov" / "2. Nov.". Read it outside the chart
    /// builder and pass it to `AxisValueLabel(format:)`.
    static var axisDate: Date.FormatStyle {
        .dateTime.day().month(.abbreviated).locale(locale)
    }
}
