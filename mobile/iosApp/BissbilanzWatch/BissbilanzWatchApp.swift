import SwiftUI

@main
struct BissbilanzWatchApp: App {
    @Environment(\.scenePhase) private var scenePhase
    @State private var connectivity = WatchConnectivityManager.shared
    @State private var mealEstimator = WatchMealEstimator()

    init() {
        // At launch rather than from a view: watchOS launches the app in the
        // background for a complication transfer or a scheduled refresh, with
        // no view, and WatchConnectivity only hands over what woke it once the
        // session is active.
        WatchConnectivityManager.shared.activate()
    }

    var body: some Scene {
        WindowGroup {
            WatchRootView()
                .environment(connectivity)
                .environment(mealEstimator)
                .onChange(of: scenePhase) { _, phase in
                    // Covers a wrist raise onto an app that has been sitting in
                    // the background since before the phone's last write. The
                    // launch case is handled from the activation callback, where
                    // the session is guaranteed to be up; `requestState()`
                    // throttles the two against each other.
                    if phase == .active {
                        connectivity.refreshPendingLogs()
                        connectivity.requestState()
                    } else if phase == .background {
                        WatchBackgroundRefresh.schedule()
                    }
                }
        }
        // A complication transfer from the phone woke the app.
        .backgroundTask(.watchConnectivity) { _ in
            await WatchConnectivityManager.shared.awaitBackgroundDelivery()
            await WatchBackgroundRefresh.schedule()
        }
        .backgroundTask(.appRefresh(WatchBackgroundRefresh.identifier)) { _ in
            await WatchConnectivityManager.shared.awaitBackgroundDelivery()
            await WatchBackgroundRefresh.schedule()
        }
    }
}
