import SwiftUI
import WidgetKit

/// One-tap shortcut to the barcode scanner — home screen small widget and
/// lock screen circular launcher (iOS counterpart of the Android quick scan
/// widget).
struct QuickScanWidget: Widget {
    var body: some WidgetConfiguration {
        let strings = WidgetStrings(localeCode: WidgetSnapshotStore.currentLocaleCode())
        return StaticConfiguration(kind: "QuickScanWidget", provider: SnapshotProvider()) { entry in
            QuickScanWidgetView(entry: entry)
        }
        .configurationDisplayName(strings.quickScanWidgetDisplayName)
        .description(strings.quickScanWidgetDescription)
        .supportedFamilies([.systemSmall, .accessoryCircular])
    }
}

struct QuickScanWidgetView: View {
    let entry: SnapshotTimelineEntry

    @Environment(\.widgetFamily) private var family
    @Environment(\.widgetRenderingMode) private var renderingMode

    var body: some View {
        QuickScanContent(family: family, strings: entry.snapshot.strings, tone: WidgetTone(renderingMode))
            .widgetTypeLimit()
            .widgetURL(WidgetDeepLink.scanner)
            .bissbilanzWidgetBackground()
    }
}
