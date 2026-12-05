import SwiftUI
import WidgetKit

/// The calorie complication across the accessory families (the views live in
/// `BissbilanzWatchShared/WatchComplicationViews.swift`, so the watch app's
/// debug gallery can draw them). Tapping it opens the watch app's log screen
/// via `widgetURL` (`Button(intent:)` / `onOpenURL` are unreliable inside
/// watch complications). The kind string predates the Ledger design and stays,
/// so complications already on a face keep working.
struct CalorieRingComplication: Widget {
    var body: some WidgetConfiguration {
        let strings = WatchStrings(localeCode: WatchStore.load()?.snapshot.localeCode ?? "en")
        return StaticConfiguration(kind: "CalorieRingComplication", provider: WatchComplicationProvider()) { entry in
            CalorieRingComplicationView(entry: entry)
                .widgetURL(URL(string: "bissbilanz://log"))
                .containerBackground(for: .widget) { Color.clear }
        }
        .configurationDisplayName(strings.calories)
        .description(
            strings.localeCode == "de"
                ? "Heute übrige Kalorien und das Tagesziel."
                : "Calories left today against your daily goal."
        )
        .supportedFamilies([.accessoryCircular, .accessoryInline, .accessoryRectangular, .accessoryCorner])
    }
}

struct CalorieRingComplicationView: View {
    let entry: WatchComplicationEntry

    @Environment(\.widgetFamily) private var family

    var body: some View {
        CalorieComplicationContent(snapshot: entry.snapshot, family: family, isStale: entry.isStale)
            .dynamicTypeSize(...DynamicTypeSize.xLarge)
    }
}
