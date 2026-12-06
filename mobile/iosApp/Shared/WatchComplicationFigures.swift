import Foundation

// The figures the protein, macro and weight complications print, from an entry
// of `WatchComplicationTimeline`. Free of SwiftUI and WidgetKit, and in
// `Shared/`, so the phone's test target covers them; the words around them come
// from `WatchStrings`. Before the phone has sent anything, and without a
// weight, a figure is the placeholder dash, never a zero.

/// Numbers as the watch prints them.
enum WatchFigureFormat {
    /// In place of a figure the phone has not sent.
    static let placeholder = "–"

    /// Whole numbers, never grouped ("1640"), as the phone prints them.
    static func integer(_ value: Double) -> String {
        guard value.isFinite else { return "0" }
        return "\(Int(value.rounded()))"
    }

    /// A weight to one decimal with the separator of the watch's language:
    /// "76.9" / "76,9".
    static func kg(_ value: Double, localeCode: String) -> String {
        let text = String(format: "%.1f", locale: Locale(identifier: "en_US_POSIX"), value)
        return localeCode == "de" ? text.replacingOccurrences(of: ".", with: ",") : text
    }

    /// A weight change with its sign, as rounded for print: "−0.3" / "+0,4",
    /// "0.0" for less than 0.05 either way.
    static func signedKg(_ value: Double, localeCode: String) -> String {
        let rounded = (value * 10).rounded() / 10
        let sign = rounded > 0 ? "+" : (rounded < 0 ? "−" : "")
        return sign + kg(abs(rounded), localeCode: localeCode)
    }

    /// Whole days from one "yyyy-MM-dd" day to another, nil for a malformed
    /// one. Both are calendar days, so no time zone moves them.
    static func days(from start: String, to end: String) -> Int? {
        guard let from = dayStart(start), let to = dayStart(end) else { return nil }
        return gregorianUTC.dateComponents([.day], from: from, to: to).day
    }

    /// A "yyyy-MM-dd" day as day and short month in `locale`: "3 Dec" /
    /// "3. Dez.".
    static func shortDay(_ day: String, locale: Locale) -> String? {
        guard let date = dayStart(day) else { return nil }
        let style = Date.FormatStyle(locale: locale, calendar: gregorianUTC, timeZone: .gmt)
            .day()
            .month(.abbreviated)
        return date.formatted(style)
    }

    private static var gregorianUTC: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .gmt
        return calendar
    }

    private static func dayStart(_ day: String) -> Date? {
        let parts = day.split(separator: "-", omittingEmptySubsequences: false).compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        let components = DateComponents(year: parts[0], month: parts[1], day: parts[2])
        guard components.isValidDate(in: gregorianUTC) else { return nil }
        return gregorianUTC.date(from: components)
    }
}

/// One of today's macros against its goal.
struct WatchMacroFigure: Equatable, Sendable {
    enum Macro: CaseIterable, Sendable {
        case protein
        case carbs
        case fat
        case fiber
    }

    let macro: Macro
    /// Eaten today in grams; nil before the phone has sent anything.
    let eaten: Double?
    let goal: Double

    init(_ macro: Macro, of entry: WatchComplicationTimeline.Entry) {
        self.init(macro, snapshot: entry.snapshot, hasState: entry.hasState)
    }

    init(_ macro: Macro, snapshot: WidgetSnapshot, hasState: Bool) {
        let totals: (eaten: Double, goal: Double) = switch macro {
        case .protein: (snapshot.protein, snapshot.proteinGoal)
        case .carbs: (snapshot.carbs, snapshot.carbGoal)
        case .fat: (snapshot.fat, snapshot.fatGoal)
        case .fiber: (snapshot.fiber, snapshot.fiberGoal)
        }
        self.macro = macro
        eaten = hasState ? totals.eaten : nil
        goal = totals.goal
    }

    /// Protein, carbs, fat and fiber, in the order the app shows them.
    static func all(of entry: WatchComplicationTimeline.Entry) -> [WatchMacroFigure] {
        Macro.allCases.map { WatchMacroFigure($0, of: entry) }
    }

    /// A goal of zero is no goal: the figure stands alone and the bar stays
    /// empty.
    var hasGoal: Bool {
        eaten != nil && goal > 0
    }

    /// How much of the goal is eaten, 0 to 1.
    var progress: Double {
        guard let eaten, goal > 0, eaten.isFinite else { return 0 }
        return min(max(eaten / goal, 0), 1)
    }

    /// "118", or the dash before any state.
    var value: String {
        eaten.map(WatchFigureFormat.integer) ?? WatchFigureFormat.placeholder
    }

    /// What follows the value: "/150 g" against a goal, "g" without one,
    /// nothing before any state.
    var suffix: String? {
        guard eaten != nil else { return nil }
        return hasGoal ? "/\(WatchFigureFormat.integer(goal)) g" : "g"
    }

    /// The figure on one line: "118/150 g", "118 g", or "–".
    var amount: String {
        guard let suffix else { return value }
        return hasGoal ? value + suffix : "\(value) \(suffix)"
    }
}

/// The latest weight, the day it was logged as seen from the entry's day, and
/// its change over seven days. The apps record weight in kilograms only.
struct WatchWeightFigure: Equatable, Sendable {
    enum Day: Equatable, Sendable {
        case today
        case yesterday
        /// Further back: the day as the phone wrote it ("yyyy-MM-dd").
        case earlier(String)
    }

    let kg: Double?
    let day: Day?
    let deltaKg: Double?

    init(_ entry: WatchComplicationTimeline.Entry) {
        self.init(entry.weight, today: entry.snapshot.date)
    }

    init(_ weight: WatchWeightInfo?, today: String) {
        if let weight, let latest = weight.latestKg {
            kg = latest
            deltaKg = weight.delta7dKg
            day = weight.latestDate.flatMap { Self.day($0, today: today) }
        } else {
            kg = nil
            deltaKg = nil
            day = nil
        }
    }

    var hasWeight: Bool {
        kg != nil
    }

    /// "76.9" / "76,9", or the dash without a weight.
    func value(localeCode: String) -> String {
        kg.map { WatchFigureFormat.kg($0, localeCode: localeCode) } ?? WatchFigureFormat.placeholder
    }

    /// "−0.4 kg", nil without a change to show.
    func delta(localeCode: String) -> String? {
        deltaKg.map { "\(WatchFigureFormat.signedKg($0, localeCode: localeCode)) kg" }
    }

    /// The inline slot's line: "76.9 kg · −0.4", "76.9 kg", or "– kg".
    func inline(localeCode: String) -> String {
        let weight = "\(value(localeCode: localeCode)) kg"
        guard let deltaKg else { return weight }
        return "\(weight) · \(WatchFigureFormat.signedKg(deltaKg, localeCode: localeCode))"
    }

    /// A weight dated after the entry's day (the phone a time zone ahead)
    /// counts as today's.
    private static func day(_ day: String, today: String) -> Day? {
        guard let days = WatchFigureFormat.days(from: day, to: today) else { return nil }
        switch days {
        case ...0: return .today
        case 1: return .yesterday
        default: return .earlier(day)
        }
    }
}
