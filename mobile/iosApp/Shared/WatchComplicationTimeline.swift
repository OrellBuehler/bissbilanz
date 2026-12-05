import Foundation

/// What the watch's calorie complication shows from now until WidgetKit next
/// asks, worked out from the last state the phone sent (the watch's
/// `WatchStore`). Free of WidgetKit, and in `Shared/`, so the phone's test
/// target covers the rules the watch face runs on.
///
/// - The day rolls over on its own: the entry at the next local midnight shows
///   nothing eaten against the same goal, whether or not the phone has sent
///   the new day yet.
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

    /// Longest gap between two reloads. Every write to the store already
    /// reloads the timeline and the entries below cover midnight and the stale
    /// mark, so this is only a backstop for a reload WidgetKit put off; the
    /// 30 minutes it replaced spent most of the daily reload budget re-reading
    /// an unchanged store.
    static let reloadInterval: TimeInterval = 2 * 60 * 60

    let entries: [Entry]
    let reloadDate: Date

    init(stored: WidgetSnapshot?, now: Date) {
        let midnight = Calendar.current.nextDate(
            after: now,
            matching: DateComponents(hour: 0, minute: 0, second: 0),
            matchingPolicy: .nextTime
        )
        var dates = [now]
        if let stored {
            let staleAt = stored.generatedAt.addingTimeInterval(Self.staleAfter)
            if staleAt > now, staleAt < midnight ?? .distantFuture {
                dates.append(staleAt)
            }
        }
        if let midnight {
            dates.append(midnight)
        }
        entries = dates.map { Self.entry(for: stored, at: $0) }
        reloadDate = min(midnight ?? .distantFuture, now.addingTimeInterval(Self.reloadInterval))
    }

    /// Live data only — no stored state means the real empty state, never the
    /// gallery's sample data (see `WidgetSnapshot.empty(on:)`).
    static func entry(for stored: WidgetSnapshot?, at date: Date) -> Entry {
        guard let stored else {
            return Entry(date: date, snapshot: .empty(on: date), isStale: false)
        }
        return Entry(date: date, snapshot: stored.resetIfStale(on: date), isStale: isStale(stored, at: date))
    }

    static func isStale(_ snapshot: WidgetSnapshot, at date: Date) -> Bool {
        date.timeIntervalSince(snapshot.generatedAt) >= staleAfter
    }
}
