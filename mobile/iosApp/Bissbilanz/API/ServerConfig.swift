import Foundation

/// Which server the app talks to. Nothing is stored for the official server:
/// the base URL is then exactly `BissbilanzAPI.defaultBaseURL`, which is what
/// keeps an existing install (keychain tokens, the widgets' credential)
/// untouched. A self-hosted server's address is kept in the App Group, where
/// the extensions can read it too.
enum ServerConfig {
    static let key = "server_base_url"

    static var appGroupDefaults: UserDefaults {
        UserDefaults(suiteName: WidgetSnapshotStore.appGroupId) ?? .standard
    }

    static func baseURL(in defaults: UserDefaults = appGroupDefaults) -> String {
        guard let stored = defaults.string(forKey: key), !stored.isEmpty,
              case let .success(normalized) = ServerUrl.normalize(stored)
        else {
            return BissbilanzAPI.defaultBaseURL
        }
        return normalized
    }

    static func isCustom(in defaults: UserDefaults = appGroupDefaults) -> Bool {
        baseURL(in: defaults) != BissbilanzAPI.defaultBaseURL
    }

    /// `nil`, or the official address, goes back to the default and stores nothing.
    static func set(_ baseURL: String?, in defaults: UserDefaults = appGroupDefaults) {
        guard let baseURL, !baseURL.isEmpty, baseURL != BissbilanzAPI.defaultBaseURL else {
            defaults.removeObject(forKey: key)
            return
        }
        defaults.set(baseURL, forKey: key)
    }
}
