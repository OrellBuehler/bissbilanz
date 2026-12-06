import AppIntents
import SwiftUI
import WidgetKit

/// The metric a `CaloriesWidget`/`ProteinWidget` instance tracks, chosen via
/// "Edit Widget". Both widget kinds share this one configuration surface
/// instead of five near-identical widgets — which `kind` string (and so
/// which existing home screen placements pick it up) and which metric is the
/// default stay decided per `Widget`/configuration-intent pair, see
/// `CaloriesWidget`/`ProteinWidget`.
enum MacroKindAppEnum: String, AppEnum, CaseIterable {
    case calories
    case protein
    case carbs
    case fat
    case fiber

    /// App Intents metadata is extracted statically, so these stay English
    /// literals (see `MealTypeAppEnum`); the widget face itself renders in
    /// the user's language via `WidgetStrings`.
    static var typeDisplayRepresentation: TypeDisplayRepresentation {
        TypeDisplayRepresentation(name: "Metric")
    }

    static var caseDisplayRepresentations: [MacroKindAppEnum: DisplayRepresentation] {
        [
            .calories: DisplayRepresentation(title: "Calories"),
            .protein: DisplayRepresentation(title: "Protein"),
            .carbs: DisplayRepresentation(title: "Carbs"),
            .fat: DisplayRepresentation(title: "Fat"),
            .fiber: DisplayRepresentation(title: "Fiber"),
        ]
    }

    /// The plain metric the shared widget views draw.
    var metric: WidgetMetric {
        switch self {
        case .calories: .calories
        case .protein: .protein
        case .carbs: .carbs
        case .fat: .fat
        case .fiber: .fiber
        }
    }
}

/// Common shape of `CaloriesWidgetConfigurationIntent`/`ProteinWidgetConfigurationIntent`:
/// each is its own type (so each keeps its own default `macro`, applied to
/// widgets placed under its `kind` before this parameter existed — see
/// WWDC23 "Explore enhancements to App Intents"), sharing a timeline
/// provider and view via this protocol.
protocol MacroWidgetConfigurationIntent: WidgetConfigurationIntent {
    var macro: MacroKindAppEnum { get }
}

struct MacroSnapshotEntry: TimelineEntry {
    let date: Date
    let snapshot: WidgetSnapshot
    let macro: MacroKindAppEnum
}

/// Timeline provider shared by every macro widget kind — generic over the
/// configuration intent type so each kind keeps its own default while
/// sharing one implementation. Mirrors `SnapshotProvider`'s midnight
/// rollover for the non-configurable widgets.
struct MacroSnapshotProvider<Intent: MacroWidgetConfigurationIntent>: AppIntentTimelineProvider {
    func placeholder(in _: Context) -> MacroSnapshotEntry {
        MacroSnapshotEntry(date: Date(), snapshot: .placeholder, macro: Intent().macro)
    }

    func snapshot(for configuration: Intent, in _: Context) async -> MacroSnapshotEntry {
        MacroSnapshotEntry(date: Date(), snapshot: WidgetSnapshotStore.currentSnapshot(at: Date()), macro: configuration.macro)
    }

    func timeline(for configuration: Intent, in _: Context) async -> Timeline<MacroSnapshotEntry> {
        await WidgetServerRefresher.shared.refreshIfNeeded(within: WidgetServerRefresher.timelineDeadline)
        let now = Date()
        var entries = [
            MacroSnapshotEntry(date: now, snapshot: WidgetSnapshotStore.currentSnapshot(at: now), macro: configuration.macro),
        ]
        // Roll the displayed day over at midnight even if no refresh runs.
        if let midnight = Calendar.current.nextDate(
            after: now,
            matching: DateComponents(hour: 0, minute: 0, second: 5),
            matchingPolicy: .nextTime
        ) {
            entries.append(MacroSnapshotEntry(
                date: midnight,
                snapshot: WidgetSnapshotStore.currentSnapshot(at: midnight),
                macro: configuration.macro
            ))
        }
        let interval = WidgetTimelinePolicy.refreshInterval(serverPushes: WidgetPushTokenStore.serverPushes)
        return Timeline(entries: entries, policy: .after(now.addingTimeInterval(interval)))
    }
}

/// Single-metric view shared by `CaloriesWidget`/`ProteinWidget`, drawn by
/// `MacroWidgetContent` for `entry.macro`.
struct MacroWidgetView: View {
    let entry: MacroSnapshotEntry

    @Environment(\.widgetFamily) private var family
    @Environment(\.widgetRenderingMode) private var renderingMode

    var body: some View {
        MacroWidgetContent(
            snapshot: entry.snapshot,
            metric: entry.macro.metric,
            family: family,
            tone: WidgetTone(renderingMode)
        )
        .widgetTypeLimit()
        .widgetURL(WidgetDeepLink.today)
        .bissbilanzWidgetBackground()
    }
}
