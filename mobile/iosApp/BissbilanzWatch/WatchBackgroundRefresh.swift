import Foundation
import os
import WatchKit

/// The watch app's own background wake-up, about once an hour (watchOS allows
/// up to four an hour while one of the app's complications is on the active
/// face). The watch has no account and fetches nothing itself; the wake-up is
/// the fallback for state the phone sent without waking the app — every
/// application context, and the queued transfer once the day's complication
/// budget is spent. Activating the session in a background launch hands that
/// over (`WatchConnectivityManager.awaitBackgroundDelivery()`), and the store
/// and the complication follow.
@MainActor
enum WatchBackgroundRefresh {
    nonisolated static let identifier = "com.bissbilanz.watch.refresh"

    private static let interval: TimeInterval = 60 * 60

    private nonisolated static let logger = Logger(
        subsystem: "com.bissbilanz.ios.watchkitapp",
        category: "background-refresh"
    )

    /// Asks for the next wake-up, replacing the pending one (watchOS keeps a
    /// single one). watchOS drops a refresh that falls due while the app is in
    /// front, so this runs as the app leaves and after every background run.
    /// A failure is logged; the next of those calls asks again.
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
