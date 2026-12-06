import SwiftUI
import WidgetKit

/// Latest body weight with a one-tap path to logging today's weight (iOS
/// counterpart of the Android quick weight widget).
struct QuickWeightWidget: Widget {
    var body: some WidgetConfiguration {
        let strings = WidgetStrings(localeCode: WidgetSnapshotStore.currentLocaleCode())
        return StaticConfiguration(kind: "QuickWeightWidget", provider: SnapshotProvider()) { entry in
            QuickWeightWidgetView(entry: entry)
        }
        .configurationDisplayName(strings.weight)
        .description(strings.quickWeightWidgetDescription)
        .supportedFamilies([.systemSmall])
        .bissbilanzPushUpdates()
    }
}

struct QuickWeightWidgetView: View {
    let entry: SnapshotTimelineEntry

    @Environment(\.widgetRenderingMode) private var renderingMode

    var body: some View {
        QuickWeightContent(snapshot: entry.snapshot, tone: WidgetTone(renderingMode))
            .widgetTypeLimit()
            .widgetURL(WidgetDeepLink.weight)
            .bissbilanzWidgetBackground()
    }
}
