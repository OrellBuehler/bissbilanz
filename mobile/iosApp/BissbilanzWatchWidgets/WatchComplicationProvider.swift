import WidgetKit

struct WatchComplicationEntry: TimelineEntry {
    let date: Date
    let snapshot: WidgetSnapshot
    /// The phone's last state is over a day old; the face dims it.
    var isStale = false
}

/// Timeline provider for the watch complications. Renders from the watch's own
/// App Group store (fed by `WatchConnectivityManager`, which reloads the
/// timelines when a stored state changes what they draw, in the background
/// too). The entries come from `WatchComplicationTimeline`: a midnight entry
/// rolls the day over and a dimmed entry marks a state that has gone stale,
/// without waiting for a reload. The timeline ends at that midnight entry, and
/// WidgetKit asks for the next one then.
struct WatchComplicationProvider: TimelineProvider {
    func placeholder(in _: Context) -> WatchComplicationEntry {
        WatchComplicationEntry(date: Date(), snapshot: .placeholder)
    }

    func getSnapshot(in _: Context, completion: @escaping (WatchComplicationEntry) -> Void) {
        completion(Self.entry(WatchComplicationTimeline.entry(for: WatchStore.load()?.snapshot, at: Date())))
    }

    func getTimeline(in _: Context, completion: @escaping (Timeline<WatchComplicationEntry>) -> Void) {
        let timeline = WatchComplicationTimeline(stored: WatchStore.load()?.snapshot, now: Date())
        completion(Timeline(entries: timeline.entries.map(Self.entry), policy: .atEnd))
    }

    private static func entry(_ entry: WatchComplicationTimeline.Entry) -> WatchComplicationEntry {
        WatchComplicationEntry(date: entry.date, snapshot: entry.snapshot, isStale: entry.isStale)
    }
}
