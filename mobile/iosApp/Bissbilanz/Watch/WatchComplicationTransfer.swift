import Foundation

/// How a state push is spent on the watch face. The application context the
/// phone always updates does not wake the watch app, so on its own it reached
/// the complication only when the app was next opened. A complication
/// transfer does wake it in the background, but WatchConnectivity grants 50 a
/// day and only while one of the app's complications is on the active face —
/// and the phone publishes on every save and every background pull. So a
/// transfer goes out only when something the face draws changed since the
/// last one (`WidgetSnapshot.complicationSignature`).
enum WatchComplicationTransfer: Equatable {
    /// The face's figures are unchanged, or no complication is on the active
    /// face; the application context carries the state to the next launch.
    case skip
    /// `transferCurrentComplicationUserInfo`, which wakes the watch app.
    case complication
    /// The day's budget is spent: queued with `transferUserInfo`, which is what
    /// WatchConnectivity turns a complication transfer into at zero anyway,
    /// delivered on the watch app's next run (its hourly background refresh).
    case userInfo

    static func plan(
        signature: String,
        lastSent: String?,
        isComplicationEnabled: Bool,
        remainingTransfers: Int
    ) -> WatchComplicationTransfer {
        guard isComplicationEnabled, signature != lastSent else { return .skip }
        return remainingTransfers > 0 ? .complication : .userInfo
    }
}

extension WidgetSnapshot {
    /// The figures the calorie complication draws, as it rounds them, plus the
    /// day and language. The day is in it so a new day always gets one
    /// transfer, which also keeps the face from marking an unchanged goal as
    /// stale (`WatchComplicationTimeline.staleAfter`). Favorites, meals and the
    /// build time are left out: they change on syncs the face cannot show.
    var complicationSignature: String {
        let figures = [calories, calorieGoal, protein, carbs, fat].map { String(format: "%.0f", $0) }
        return ([date, localeCode] + figures).joined(separator: "|")
    }
}
