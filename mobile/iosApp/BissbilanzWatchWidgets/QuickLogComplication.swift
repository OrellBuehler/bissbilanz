import SwiftUI
import WidgetKit

/// A shortcut into logging: tapping it opens the watch app on its Log page,
/// with the voice log open where the watch offers it (`WatchDeepLink.quickLog`,
/// handled by `WatchRootView`). It shows no data; the shared provider only
/// supplies the language. The views live in
/// `BissbilanzWatchShared/WatchWeightComplicationViews.swift`. Its kind string
/// is what a face stores, so it never changes.
struct QuickLogComplication: Widget {
    var body: some WidgetConfiguration {
        let strings = WatchStrings(localeCode: WatchStore.load()?.snapshot.localeCode ?? "en")
        return StaticConfiguration(kind: "QuickLogComplication", provider: WatchComplicationProvider()) { entry in
            QuickLogComplicationView(entry: entry)
                .widgetURL(WatchDeepLink.quickLog.url)
                .containerBackground(for: .widget) { Color.clear }
        }
        .configurationDisplayName(strings.logFood)
        .description(strings.quickLogComplicationDescription)
        .supportedFamilies([.accessoryCircular, .accessoryCorner])
    }
}

struct QuickLogComplicationView: View {
    let entry: WatchComplicationEntry

    @Environment(\.widgetFamily) private var family

    var body: some View {
        QuickLogComplicationContent(localeCode: entry.snapshot.localeCode, family: family)
            .dynamicTypeSize(...DynamicTypeSize.xLarge)
    }
}
