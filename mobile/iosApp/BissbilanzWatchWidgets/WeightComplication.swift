import SwiftUI
import WidgetKit

/// The latest weight, the day it was logged and its 7-day change (the views
/// live in `BissbilanzWatchShared/WatchWeightComplicationViews.swift`).
/// Tapping it opens the watch app's Weight page. Its kind string is what a
/// face stores, so it never changes.
struct WeightComplication: Widget {
    var body: some WidgetConfiguration {
        let strings = WatchStrings(localeCode: WatchStore.load()?.snapshot.localeCode ?? "en")
        return StaticConfiguration(kind: "WeightComplication", provider: WatchComplicationProvider()) { entry in
            WeightComplicationView(entry: entry)
                .widgetURL(WatchDeepLink.weight.url)
                .containerBackground(for: .widget) { Color.clear }
        }
        .configurationDisplayName(strings.weight)
        .description(strings.weightComplicationDescription)
        .supportedFamilies([.accessoryCircular, .accessoryInline, .accessoryRectangular])
    }
}

struct WeightComplicationView: View {
    let entry: WatchComplicationEntry

    @Environment(\.widgetFamily) private var family

    var body: some View {
        WeightComplicationContent(entry: entry.content, family: family)
            .dynamicTypeSize(...DynamicTypeSize.xLarge)
    }
}
