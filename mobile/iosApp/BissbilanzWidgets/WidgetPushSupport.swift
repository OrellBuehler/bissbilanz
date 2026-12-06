import SwiftUI
import WidgetKit

/// Receives the WidgetKit push token (iOS 26 and later) and keeps it in the App
/// Group, where the app picks it up and registers it with the server
/// (`WidgetPushRegistrar`). WidgetKit also calls this when the placed widgets
/// change; with none left the token is dropped, so the server stops pushing.
@available(iOS 26.0, *)
struct BissbilanzWidgetPushHandler: WidgetPushHandler {
    func pushTokenDidChange(_ pushInfo: WidgetPushInfo, widgets: [WidgetInfo]) {
        WidgetPushTokenStore.save(widgets.isEmpty ? nil : pushInfo.token)
    }
}

extension WidgetConfiguration {
    /// Lets the server reload this widget with a WidgetKit push after a change
    /// made elsewhere. A push reloads every widget configured with it, and its
    /// timeline then fetches the day from the server
    /// (`WidgetServerRefresher`). Below iOS 26 the widget is unchanged.
    @MainActor
    func bissbilanzPushUpdates() -> some WidgetConfiguration {
        if #available(iOS 26.0, *) {
            return pushHandler(BissbilanzWidgetPushHandler.self)
        } else {
            return self
        }
    }
}
