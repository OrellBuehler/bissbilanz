import SwiftUI
import WidgetKit

/// Today's protein against its goal (the views live in
/// `BissbilanzWatchShared/WatchMacroComplicationViews.swift`, so the watch
/// app's debug gallery can draw them). Tapping it opens the watch app's Today
/// page. Its kind string is what a face stores, so it never changes.
struct ProteinComplication: Widget {
    var body: some WidgetConfiguration {
        let strings = WatchStrings(localeCode: WatchStore.load()?.snapshot.localeCode ?? "en")
        return StaticConfiguration(kind: "ProteinComplication", provider: WatchComplicationProvider()) { entry in
            ProteinComplicationView(entry: entry)
                .widgetURL(WatchDeepLink.insights.url)
                .containerBackground(for: .widget) { Color.clear }
        }
        .configurationDisplayName(strings.protein)
        .description(strings.proteinComplicationDescription)
        .supportedFamilies([.accessoryCircular, .accessoryCorner, .accessoryInline, .accessoryRectangular])
    }
}

struct ProteinComplicationView: View {
    let entry: WatchComplicationEntry

    @Environment(\.widgetFamily) private var family

    var body: some View {
        ProteinComplicationContent(entry: entry.content, family: family)
            .dynamicTypeSize(...DynamicTypeSize.xLarge)
    }
}
