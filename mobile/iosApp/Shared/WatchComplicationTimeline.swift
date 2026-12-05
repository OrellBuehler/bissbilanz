import Foundation

/// What the watch's calorie complication shows from now until WidgetKit next
/// asks, worked out from the last state the phone sent (the watch's
/// `WatchStore`). Free of WidgetKit, and in `Shared/`, so the phone's test
/// target covers the rules the watch face runs on.
///
/// - The day rolls over on its own: the entry at the next local midnight shows
///   nothing eaten against the same goal, whether or not the phone has sent
///   the new day yet. The timeline ends there, and WidgetKit asks for the next
///   one (`.atEnd`).
/// - A state the phone sent more than `staleAfter` ago is marked stale, so the
///   face dims it instead of showing old figures as today's.
struct WatchComplicationTimeline {
    struct Entry {
        let date: Date
        let snapshot: WidgetSnapshot
        let isStale: Bool
    }

    /// Past this, the phone has not reached the watch for a day: its iPhone
    /// app has not run (force-quit, Background App Refresh off) or the two have
    /// been apart. The phone sends at least once a day while it runs, since the
    /// day is part of what it compares before spending a complication transfer.
    static let staleAfter: TimeInterval = 24 * 60 * 60

    let entries: [Entry]

    init(stored: WidgetSnapshot?, now: Date, calendar: Calendar = .current) {
        let midnight = Self.nextMidnight(after: now, calendar: calendar)
        var dates = [now]
        if let stored {
            let staleAt = Self.staleMoment(of: stored)
            if staleAt > now, staleAt < midnight {
                dates.append(staleAt)
            }
        }
        dates.append(midnight)
        entries = dates.map { Self.entry(for: stored, at: $0, calendar: calendar) }
    }

    /// Live data only — no stored state means the real empty state, never the
    /// gallery's sample data (see `WidgetSnapshot.empty(on:)`).
    static func entry(for stored: WidgetSnapshot?, at date: Date, calendar: Calendar = .current) -> Entry {
        let dayString = Self.day(of: date, calendar: calendar)
        guard let stored else {
            return Entry(date: date, snapshot: .empty(on: date, day: dayString), isStale: false)
        }
        return Entry(
            date: date,
            snapshot: stored.resetIfStale(onDay: dayString),
            isStale: isStale(stored, at: date)
        )
    }

    static func isStale(_ snapshot: WidgetSnapshot, at date: Date) -> Bool {
        date >= staleMoment(of: snapshot)
    }

    static func staleMoment(of snapshot: WidgetSnapshot) -> Date {
        snapshot.generatedAt.addingTimeInterval(staleAfter)
    }

    /// Whether storing `new` over `old` changes what the current timeline
    /// draws. WidgetKit budgets reloads (40 to 70 a day for a face the user
    /// looks at) and the watch receives the same state more than once, so a
    /// reload is spent only when the figures change, or when a fresher state
    /// must lift a dimming the current timeline holds: `old` goes stale before
    /// the timeline ends at the next midnight.
    static func needsReload(
        from old: WidgetSnapshot?,
        to new: WidgetSnapshot,
        now: Date,
        calendar: Calendar = .current
    ) -> Bool {
        guard let old else { return true }
        guard old.complicationSignature == new.complicationSignature else { return true }
        guard old.generatedAt != new.generatedAt else { return false }
        return staleMoment(of: old) < nextMidnight(after: now, calendar: calendar)
    }

    /// The start of the next day. Where a clock change skips midnight, that is
    /// the first moment the day has (01:00).
    static func nextMidnight(after date: Date, calendar: Calendar) -> Date {
        calendar.dateInterval(of: .day, for: date)?.end ?? date.addingTimeInterval(24 * 60 * 60)
    }

    /// The day as the phone writes it (`yyyy-MM-dd`, Gregorian) in the
    /// calendar's time zone.
    static func day(of date: Date, calendar: Calendar) -> String {
        var gregorian = Calendar(identifier: .gregorian)
        gregorian.timeZone = calendar.timeZone
        let parts = gregorian.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }
}

extension WidgetSnapshot {
    /// The figures the calorie complication draws, as it rounds them, plus the
    /// day and language. The day is in it so a new day always gets one
    /// transfer, which also keeps the face from marking an unchanged goal as
    /// stale (`WatchComplicationTimeline.staleAfter`). Favorites, meals and the
    /// build time are left out: they change on syncs the face cannot show.
    var complicationSignature: String {
        let figures = [calories, calorieGoal, protein, carbs, fat].map { String(format: "%.0f", $0) }
        return ([date, localeCode] + figures).joined(separator: "|")
    }
}
