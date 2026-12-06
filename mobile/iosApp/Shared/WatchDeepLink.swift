import Foundation

/// Where a tap on a complication opens the watch app (`WatchRootView`), as the
/// host of a `bissbilanz://` URL. Anything else opens Insights. In `Shared/` so
/// the phone's test target covers the routing.
enum WatchDeepLink: String, CaseIterable, Sendable {
    case insights
    case log
    /// The Log tab with the voice log open where the watch offers it, the
    /// quick-add list otherwise.
    case quickLog = "quick-log"
    case weight
    case sleep

    static let scheme = "bissbilanz"

    var url: URL? {
        URL(string: "\(Self.scheme)://\(rawValue)")
    }

    init(url: URL) {
        guard url.scheme == Self.scheme, let host = url.host, let link = Self(rawValue: host) else {
            self = .insights
            return
        }
        self = link
    }
}
