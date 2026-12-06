import Foundation

/// The WidgetKit push token, kept in the App Group by the widget extension's
/// push handler and registered with the server by the app: the extension's own
/// credential may only read the widget summary. Cleared when no push-enabled
/// widget is placed any more.
enum WidgetPushTokenStore {
    static let key = "widget_push_token_v1"
    static let serverPushesKey = "widget_push_server_enabled_v1"

    static func save(_ token: Data?) {
        guard let defaults = UserDefaults(suiteName: WidgetSnapshotStore.appGroupId) else { return }
        if let token {
            defaults.set(hex(token), forKey: key)
        } else {
            defaults.removeObject(forKey: key)
        }
    }

    static func load() -> String? {
        UserDefaults(suiteName: WidgetSnapshotStore.appGroupId)?.string(forKey: key)
    }

    /// Whether the server has this device's push token and an APNs key, as it
    /// answered the last registration. The widget timelines poll less often
    /// while it does (`WidgetTimelinePolicy`).
    static var serverPushes: Bool {
        UserDefaults(suiteName: WidgetSnapshotStore.appGroupId)?.bool(forKey: serverPushesKey) ?? false
    }

    static func setServerPushes(_ enabled: Bool) {
        UserDefaults(suiteName: WidgetSnapshotStore.appGroupId)?.set(enabled, forKey: serverPushesKey)
    }

    static func hex(_ token: Data) -> String {
        token.map { String(format: "%02x", $0) }.joined()
    }
}
