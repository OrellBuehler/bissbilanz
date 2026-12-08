import Foundation

/// What the watch's complications show from now until WidgetKit next asks,
/// worked out from the last state the phone sent (the watch's `WatchStore`).
/// Every complication kind runs on this one timeline. Free of WidgetKit, and
/// in `Shared/`, so the phone's test target covers the rules the watch face
/// runs on.
///
/// - The day rolls over on its own: the entry at the next local midnight shows
///   nothing eaten against the same goals, whether or not the phone has sent
///   the new day yet, and the weight's day moves on with it. The timeline ends
///   there, and WidgetKit asks for the next one (`.atEnd`).
/// - A state the phone sent more than `staleAfter` ago is marked stale, so the
///   face dims it instead of showing old figures as today's.
struct WatchComplicationTimeline {
    struct Entry: Sendable {
        let date: Date
        let snapshot: WidgetSnapshot
        /// The latest weight, nil when the phone has sent none.
        let weight: WatchWeightInfo?
        let isStale: Bool
        /// False until the phone has sent a state: the figures are then
        /// placeholders, not zeros.
        let hasState: Bool

        /// Sample data for the face's gallery and its redacted preview, never
        /// for a live timeline (see `WidgetSnapshot.empty(on:)`).
        static func placeholder(at date: Date) -> Entry {
            let state = WatchState.placeholder
            return Entry(
                date: date,
                snapshot: state.snapshot,
                weight: state.complicationWeight,
                isStale: false,
                hasState: true
            )
        }
    }

    /// Past this, the phone has not reached the watch for a day: its iPhone
    /// app has not run (force-quit, Background App Refresh off) or the two have
    /// been apart. The phone sends at least once a day while it runs, since the
    /// day is part of what it compares before spending a complication transfer.
    static let staleAfter: TimeInterval = 24 * 60 * 60

    let entries: [Entry]

    init(stored: WatchState?, now: Date, calendar: Calendar = .current) {
        let midnight = Self.nextMidnight(after: now, calendar: calendar)
        var dates = [now]
        if let stored {
            let staleAt = Self.staleMoment(of: stored.snapshot)
            if staleAt > now, staleAt < midnight {
                dates.append(staleAt)
            }
        }
        dates.append(midnight)
        entries = dates.map { Self.entry(for: stored, at: $0, calendar: calendar) }
    }

    /// Live data only — no stored state means the real empty state, never the
    /// gallery's sample data (see `WidgetSnapshot.empty(on:)`).
    static func entry(for stored: WatchState?, at date: Date, calendar: Calendar = .current) -> Entry {
        let dayString = Self.day(of: date, calendar: calendar)
        guard let stored else {
            return Entry(
                date: date,
                snapshot: .empty(on: date, day: dayString),
                weight: nil,
                isStale: false,
                hasState: false
            )
        }
        return Entry(
            date: date,
            snapshot: stored.snapshot.resetIfStale(onDay: dayString),
            weight: stored.complicationWeight,
            isStale: isStale(stored.snapshot, at: date),
            hasState: true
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
        from old: WatchState?,
        to new: WatchState,
        now: Date,
        calendar: Calendar = .current
    ) -> Bool {
        guard let old else { return true }
        guard old.complicationSignature == new.complicationSignature else { return true }
        guard old.snapshot.generatedAt != new.snapshot.generatedAt else { return false }
        return staleMoment(of: old.snapshot) < nextMidnight(after: now, calendar: calendar)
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
    /// The figures the calorie, protein and macro complications draw, printed
    /// by the faces' own `WatchFigureFormat.integer` (so a value crossing a .5
    /// tie moves the signature exactly when it moves the face), the
    /// calories-left figure and whether it reads "over" (`CaloriesLeft`, as
    /// the face takes them), plus the day and
    /// language. The goals are the phone's activity-adjusted ones, so a workout
    /// that raises the budget changes the signature too. The day is in it so a
    /// new day always gets one transfer, which also keeps the face from marking
    /// an unchanged goal as stale (`WatchComplicationTimeline.staleAfter`).
    /// Favorites, meals and the build time are left out: they change on syncs
    /// the face cannot show.
    var complicationSignature: String {
        let kcal = caloriesLeft
        let left = WatchFigureFormat.integer(Double(abs(kcal.left)))
        let figures = [calories, calorieGoal, protein, proteinGoal, carbs, carbGoal, fat, fatGoal, fiber, fiberGoal]
            .map(WatchFigureFormat.integer)
        return ([date, localeCode, left, kcal.isOver ? "over" : "left"] + figures).joined(separator: "|")
    }
}

extension WatchState {
    /// The weight the weight complication shows: the glance the phone builds
    /// for the Weight tab or, from a phone build that sends none, the latest
    /// weight on the snapshot (without a 7-day change). Nil when neither holds
    /// a weight, and the face shows its placeholder.
    var complicationWeight: WatchWeightInfo? {
        if let weight, weight.latestKg != nil {
            return weight
        }
        guard let kg = snapshot.latestWeightKg else { return nil }
        return WatchWeightInfo(latestKg: kg, latestDate: snapshot.latestWeightDate, delta7dKg: nil)
    }

    /// Everything the watch face draws: the snapshot's figures
    /// (`WidgetSnapshot.complicationSignature`) and the weight complication's,
    /// printed by the same `WatchFigureFormat` helpers the face uses. The phone
    /// compares it before spending a complication transfer, the watch before
    /// spending a reload.
    var complicationSignature: String {
        let weight = complicationWeight
        let localeCode = snapshot.localeCode
        let figures = [
            weight?.latestKg.map { WatchFigureFormat.kg($0, localeCode: localeCode) },
            weight?.delta7dKg.map { WatchFigureFormat.signedKg($0, localeCode: localeCode) },
        ].map { $0 ?? "-" }
        return ([snapshot.complicationSignature, weight?.latestDate ?? "-"] + figures).joined(separator: "|")
    }
}
