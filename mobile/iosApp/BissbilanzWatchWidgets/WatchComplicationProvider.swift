import WidgetKit

struct WatchComplicationEntry: TimelineEntry {
    let content: WatchComplicationTimeline.Entry

    var date: Date {
        content.date
    }

    var snapshot: WidgetSnapshot {
        content.snapshot
    }

    /// The phone's last state is over a day old; the face dims it.
    var isStale: Bool {
        content.isStale
    }
}

/// Timeline provider for every watch complication. Renders from the watch's
/// own App Group store (fed by `WatchConnectivityManager`, which reloads the
/// timelines when a stored state changes what they draw, in the background
/// too). The entries come from `WatchComplicationTimeline`: a midnight entry
/// rolls the day over and a dimmed entry marks a state that has gone stale,
/// without waiting for a reload. The timeline ends at that midnight entry, and
/// WidgetKit asks for the next one then.
struct WatchComplicationProvider: TimelineProvider {
    func placeholder(in _: Context) -> WatchComplicationEntry {
        WatchComplicationEntry(content: .placeholder(at: Date()))
    }

    func getSnapshot(in _: Context, completion: @escaping (WatchComplicationEntry) -> Void) {
        completion(WatchComplicationEntry(content: WatchComplicationTimeline.entry(for: WatchStore.load(), at: Date())))
    }

    func getTimeline(in _: Context, completion: @escaping (Timeline<WatchComplicationEntry>) -> Void) {
        let timeline = WatchComplicationTimeline(stored: WatchStore.load(), now: Date())
        completion(Timeline(entries: timeline.entries.map { WatchComplicationEntry(content: $0) }, policy: .atEnd))
    }
}
