import Foundation
import WatchConnectivity

/// What a state push spends on the watch face. The application context the
/// phone always updates is latest-wins: watchOS hands it to the watch app the
/// next time the app runs and may wake the app for it, at its own discretion.
/// A complication transfer is the phone's stronger request to wake it, but
/// WatchConnectivity grants 50 a day and only while one of the app's
/// complications is on the active face — and the phone publishes on every save
/// and every background pull. So a transfer goes out only when something the
/// face draws changed since the last one (`WidgetSnapshot.complicationSignature`).
/// Neither is a promise that the watch app runs; its own scheduled refresh
/// (`WatchBackgroundRefresh`) is what picks the state up when watchOS lets
/// both pass.
enum WatchComplicationTransfer: Equatable {
    /// The face's figures are unchanged, no complication is on the active
    /// face, or the day's transfers are spent. Nothing is recorded, so the
    /// first publish after the budget resets still sends.
    case skip
    /// The watch app is running and gets the application context at once;
    /// recorded as sent without spending a transfer.
    case record
    /// `transferCurrentComplicationUserInfo`.
    case complication

    static func plan(
        signature: String,
        lastSent: String?,
        isComplicationEnabled: Bool,
        isReachable: Bool,
        remainingTransfers: Int
    ) -> WatchComplicationTransfer {
        guard isComplicationEnabled, signature != lastSent else { return .skip }
        guard !isReachable else { return .record }
        return remainingTransfers > 0 ? .complication : .skip
    }
}

/// The parts of `WCSession` a complication transfer reads and spends, so
/// `WatchComplicationLedger` runs against a fake in tests.
protocol WatchComplicationChannel {
    var isComplicationEnabled: Bool { get }
    var isReachable: Bool { get }
    var remainingComplicationUserInfoTransfers: Int { get }
    func cancelOutstandingStateTransfers()
    func transferComplicationState(_ payload: [String: Any])
}

extension WCSession: WatchComplicationChannel {
    /// A state still queued is about to be replaced; delivered, it would only
    /// wake the watch for figures that are already old.
    func cancelOutstandingStateTransfers() {
        for transfer in outstandingUserInfoTransfers where transfer.userInfo[WatchPayloadKey.state] != nil {
            transfer.cancel()
        }
    }

    func transferComplicationState(_ payload: [String: Any]) {
        _ = transferCurrentComplicationUserInfo(payload)
    }
}

/// The signature of the last state that went to the complication. Persisted
/// because the background pull runs in a fresh process each time; held in
/// memory, every run would spend a transfer.
struct WatchComplicationLedger {
    static let signatureKey = "watch_complication_signature_v1"

    let defaults: UserDefaults

    @discardableResult
    func send(
        _ state: WatchState,
        payload: [String: Any],
        over channel: some WatchComplicationChannel
    ) -> WatchComplicationTransfer {
        let signature = state.snapshot.complicationSignature
        let plan = WatchComplicationTransfer.plan(
            signature: signature,
            lastSent: defaults.string(forKey: Self.signatureKey),
            isComplicationEnabled: channel.isComplicationEnabled,
            isReachable: channel.isReachable,
            remainingTransfers: channel.remainingComplicationUserInfoTransfers
        )
        switch plan {
        case .skip:
            return plan
        case .record:
            break
        case .complication:
            channel.cancelOutstandingStateTransfers()
            channel.transferComplicationState(payload)
        }
        defaults.set(signature, forKey: Self.signatureKey)
        return plan
    }

    /// Lets the next state through to the complication even if its figures
    /// match the last transfer: that transfer failed, or the watch side
    /// changed (another watch, the app reinstalled, the complication newly on
    /// the face) and may not have it. `failed` limits this to the transfer
    /// that was the latest, so an older one ending (failed, or cancelled for a
    /// newer one) doesn't resend. Answers whether it was the latest.
    @discardableResult
    func forget(failed: String? = nil) -> Bool {
        guard failed == nil || failed == defaults.string(forKey: Self.signatureKey) else { return false }
        defaults.removeObject(forKey: Self.signatureKey)
        return true
    }
}
