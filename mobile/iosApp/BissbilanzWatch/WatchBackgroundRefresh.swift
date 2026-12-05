import Foundation
import os
import WatchKit

/// The watch app's own background wake-up, every 15 minutes at the earliest:
/// watchOS runs about four an hour for an app with a complication on the
/// active face (shared by all of the face's complications) and none without
/// one. It is the dependable way the complication catches up. What the phone
/// sends may wake the app on its own, but watchOS decides whether and when,
/// and holds the rest until the app next runs. The watch has no account and
/// fetches nothing itself; activating the session in the wake-up hands over
/// what the phone sent (`WatchConnectivityManager.awaitBackgroundDelivery()`),
/// and the store and the complication follow.
@MainActor
enum WatchBackgroundRefresh {
    nonisolated static let identifier = "com.bissbilanz.watch.refresh"

    private static let interval: TimeInterval = 15 * 60

    private nonisolated static let logger = Logger(
        subsystem: "com.bissbilanz.ios.watchkitapp",
        category: "background-refresh"
    )

    /// Asks for the next wake-up, replacing the pending one (watchOS keeps a
    /// single one). Runs on every scene change and first thing in every
    /// background run. A failure is logged; the next of those calls asks again.
    static func schedule() {
        let logger = Self.logger
        WKApplication.shared().scheduleBackgroundRefresh(
            withPreferredDate: Date().addingTimeInterval(interval),
            userInfo: identifier as NSString
        ) { @Sendable error in
            guard let error else { return }
            logger.error("Background refresh not scheduled: \(error.localizedDescription, privacy: .public)")
        }
    }
}
