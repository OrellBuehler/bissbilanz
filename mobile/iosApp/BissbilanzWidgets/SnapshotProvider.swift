import WidgetKit

struct SnapshotTimelineEntry: TimelineEntry {
    let date: Date
    let snapshot: WidgetSnapshot
}

/// Single timeline provider shared by all Bissbilanz widgets. The app pushes
/// fresh snapshots (and reloads timelines) whenever data changes; before each
/// timeline the extension also asks the server for the day
/// (`WidgetServerRefresher`, waiting `timelineDeadline` at most), which is
/// what a WidgetKit push relies on. The timeline's own refresh
/// (`WidgetTimelinePolicy`) plus an explicit midnight entry keep the widget
/// correct when the app hasn't run for a while.
struct SnapshotProvider: TimelineProvider {
    func placeholder(in _: Context) -> SnapshotTimelineEntry {
        SnapshotTimelineEntry(date: Date(), snapshot: .placeholder)
    }

    func getSnapshot(in _: Context, completion: @escaping (SnapshotTimelineEntry) -> Void) {
        completion(SnapshotTimelineEntry(date: Date(), snapshot: WidgetSnapshotStore.currentSnapshot(at: Date())))
    }

    func getTimeline(in _: Context, completion: @escaping (Timeline<SnapshotTimelineEntry>) -> Void) {
        let delivery = TimelineDelivery(completion: completion)
        Task { @MainActor in
            await WidgetServerRefresher.shared.refreshIfNeeded(within: WidgetServerRefresher.timelineDeadline)
            delivery.completion(Self.timeline())
        }
    }

    private static func timeline() -> Timeline<SnapshotTimelineEntry> {
        let now = Date()
        var entries = [SnapshotTimelineEntry(date: now, snapshot: WidgetSnapshotStore.currentSnapshot(at: now))]
        // Roll the displayed day over at midnight even if no refresh runs.
        if let midnight = Calendar.current.nextDate(
            after: now,
            matching: DateComponents(hour: 0, minute: 0, second: 5),
            matchingPolicy: .nextTime
        ) {
            entries.append(SnapshotTimelineEntry(date: midnight, snapshot: WidgetSnapshotStore.currentSnapshot(at: midnight)))
        }
        let interval = WidgetTimelinePolicy.refreshInterval(serverPushes: WidgetPushTokenStore.serverPushes)
        return Timeline(entries: entries, policy: .after(now.addingTimeInterval(interval)))
    }
}

/// WidgetKit's completion handler is not `Sendable`; it is called once, from
/// the task that waited for the server refresh.
private struct TimelineDelivery<Entry: TimelineEntry>: @unchecked Sendable {
    let completion: (Timeline<Entry>) -> Void
}
