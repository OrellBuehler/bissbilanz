import SwiftUI

@main
struct BissbilanzWatchApp: App {
    @Environment(\.scenePhase) private var scenePhase
    @State private var connectivity = WatchConnectivityManager.shared
    @State private var mealEstimator = WatchMealEstimator()

    init() {
        // At launch rather than from a view: watchOS launches the app in the
        // background for its scheduled refresh, and may for what the phone
        // sent, with no view, and WatchConnectivity only hands over what is
        // waiting once the session is active.
        WatchConnectivityManager.shared.activate()
    }

    var body: some Scene {
        WindowGroup {
            WatchRootView()
                .environment(connectivity)
                .environment(mealEstimator)
                .onChange(of: scenePhase, initial: true) { _, phase in
                    connectivity.isAppActive = phase == .active
                    // Armed on every change: watchOS keeps one pending refresh
                    // and drops it when it falls due with the app in front.
                    WatchBackgroundRefresh.schedule()
                    // Covers a wrist raise onto an app that has been sitting in
                    // the background since before the phone's last write. The
                    // launch case is handled from the activation callback, where
                    // the session is guaranteed to be up; `requestState()`
                    // throttles the two against each other.
                    guard phase == .active else { return }
                    connectivity.refreshPendingLogs()
                    connectivity.requestState()
                }
        }
        // Both re-arm the refresh first, so the chain survives a task that
        // runs out of time.
        .backgroundTask(.watchConnectivity) { _ in
            await WatchBackgroundRefresh.schedule()
            await WatchConnectivityManager.shared.awaitBackgroundDelivery()
        }
        .backgroundTask(.appRefresh(WatchBackgroundRefresh.identifier)) { _ in
            await WatchBackgroundRefresh.schedule()
            await WatchConnectivityManager.shared.awaitBackgroundDelivery()
        }
    }
}
