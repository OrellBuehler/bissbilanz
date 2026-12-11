import Foundation

/// The server whose data a "Move to another server" without deleting the
/// account downloaded to this device. Signing in to that same server again
/// would find every row already there, so the sign-in choice warns about it.
/// Forgotten once a sign-in has settled the local data (uploaded or discarded).
enum MovedFromServer {
    static let key = "moved_from_server"

    static func remember(_ host: String, in defaults: UserDefaults = .standard) {
        defaults.set(host, forKey: key)
    }

    static func host(in defaults: UserDefaults = .standard) -> String? {
        defaults.string(forKey: key)
    }

    static func forget(in defaults: UserDefaults = .standard) {
        defaults.removeObject(forKey: key)
    }

    static func matches(baseURL: String, in defaults: UserDefaults = .standard) -> Bool {
        guard let host = host(in: defaults) else { return false }
        return host == ServerUrl.displayName(baseURL)
    }
}
