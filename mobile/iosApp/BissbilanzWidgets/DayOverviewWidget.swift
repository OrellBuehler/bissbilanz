import SwiftUI
import WidgetKit

/// Large widget: Today on the Home Screen — calories left, the macro columns,
/// calories per meal and a "Log food" shortcut into the app.
struct DayOverviewWidget: Widget {
    var body: some WidgetConfiguration {
        let strings = WidgetStrings(localeCode: WidgetSnapshotStore.currentLocaleCode())
        return StaticConfiguration(kind: "DayOverviewWidget", provider: SnapshotProvider()) { entry in
            DayOverviewWidgetView(entry: entry)
        }
        .configurationDisplayName(strings.dayOverviewWidgetDisplayName)
        .description(strings.dayOverviewWidgetDescription)
        .supportedFamilies(Self.supportedFamilies)
        .bissbilanzPushUpdates()
    }

    /// `.systemExtraLargePortrait` is new in iOS/iPadOS 27 (WWDC26 "WidgetKit
    /// foundations", session 277) — verified against its own Apple
    /// Developer Documentation reference page, which lists iOS/iPadOS/macOS
    /// 27.0 as its introduction (it previously existed on visionOS only,
    /// since visionOS 26). It's the same family iPad's Home Screen/Today View
    /// already offers as `.systemExtraLarge` turned portrait; the system
    /// itself only actually presents it in the widget gallery on device
    /// idioms that have room for it (iPad, as this app is Universal — see
    /// `INFOPLIST_KEY_UISupportedInterfaceOrientations_iPad` in project.yml),
    /// exactly like the pre-existing `.systemExtraLarge` case, so listing it
    /// unconditionally here is safe even where it turns out not to apply.
    /// First declared by the Xcode 27 SDK, hence the compiler gate alongside
    /// the `@available` runtime check — see `Bissbilanz/Intents/SiriIOS27.swift`
    /// for the same pattern.
    private static var supportedFamilies: [WidgetFamily] {
        var families: [WidgetFamily] = [.systemLarge]
        #if compiler(>=6.4)
        if #available(iOS 27, *) {
            families.append(.systemExtraLargePortrait)
        }
        #endif
        return families
    }
}

struct DayOverviewWidgetView: View {
    let entry: SnapshotTimelineEntry

    @Environment(\.widgetFamily) private var family
    @Environment(\.widgetRenderingMode) private var renderingMode

    private var isExpanded: Bool {
        #if compiler(>=6.4)
        if #available(iOS 27, *) {
            return family == .systemExtraLargePortrait
        }
        #endif
        return false
    }

    var body: some View {
        DayOverviewContent(snapshot: entry.snapshot, tone: WidgetTone(renderingMode), expanded: isExpanded)
            .widgetTypeLimit()
            .widgetURL(WidgetDeepLink.today)
            .bissbilanzWidgetBackground()
    }
}
