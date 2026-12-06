import SwiftUI
import WidgetKit

/// Today's protein, carbs, fat and fiber against their goals (the views live
/// in `BissbilanzWatchShared/WatchMacroComplicationViews.swift`). Tapping it
/// opens the watch app's Today page. Its kind string is what a face stores,
/// so it never changes.
struct MacrosComplication: Widget {
    var body: some WidgetConfiguration {
        let strings = WatchStrings(localeCode: WatchStore.load()?.snapshot.localeCode ?? "en")
        return StaticConfiguration(kind: "MacrosComplication", provider: WatchComplicationProvider()) { entry in
            MacrosComplicationView(entry: entry)
                .widgetURL(WatchDeepLink.insights.url)
                .containerBackground(for: .widget) { Color.clear }
        }
        .configurationDisplayName(strings.macros)
        .description(strings.macrosComplicationDescription)
        .supportedFamilies([.accessoryRectangular, .accessoryInline])
    }
}

struct MacrosComplicationView: View {
    let entry: WatchComplicationEntry

    @Environment(\.widgetFamily) private var family

    var body: some View {
        MacrosComplicationContent(entry: entry.content, family: family)
            .dynamicTypeSize(...DynamicTypeSize.xLarge)
    }
}
