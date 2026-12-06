import SwiftUI
import WidgetKit

/// Medium "Macros" widget: calories left as the headline, then protein, carbs,
/// fat and fiber as Today's macro columns with thin bars (the Android macro
/// widget's look). The kind string predates the Ledger design and stays.
struct MacroSummaryWidget: Widget {
    var body: some WidgetConfiguration {
        let strings = WidgetStrings(localeCode: WidgetSnapshotStore.currentLocaleCode())
        return StaticConfiguration(kind: "MacroSummaryWidget", provider: SnapshotProvider()) { entry in
            MacroSummaryWidgetView(entry: entry)
        }
        .configurationDisplayName(strings.macroSummaryWidgetDisplayName)
        .description(strings.macroSummaryWidgetDescription)
        .supportedFamilies([.systemMedium])
        .bissbilanzPushUpdates()
    }
}

struct MacroSummaryWidgetView: View {
    let entry: SnapshotTimelineEntry

    @Environment(\.widgetRenderingMode) private var renderingMode

    var body: some View {
        MacroSummaryContent(snapshot: entry.snapshot, tone: WidgetTone(renderingMode))
            .widgetTypeLimit()
            .widgetURL(WidgetDeepLink.today)
            .bissbilanzWidgetBackground()
    }
}
