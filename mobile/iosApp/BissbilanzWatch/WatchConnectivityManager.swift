import Foundation
import os
import WatchConnectivity
import WidgetKit

/// Extra `transferUserInfo` key counting how often a queued log was re-sent
/// after the system reported the transfer failed. The phone decodes by its own
/// keys and ignores this one.
private let transferAttemptKey = "transferAttempt"

/// How many times a failed queued log is re-sent before it counts as lost.
/// Bounded because some failures are permanent (the iPhone app removed), and
/// re-sending those forever would only spin.
private let maxTransferAttempts = 3

/// Watch side of the iPhone ↔ Apple Watch link (Phase 1, dependent companion).
///
/// - **State (phone → watch):** received as the application context, and as a
///   complication transfer (user info) when the figures on the face changed,
///   persisted into the watch's own App Group (`WatchStore`) so the complication
///   sees it too, and published for the live UI. The watch can also *ask* for it
///   (`requestState()`), since the phone otherwise only pushes when it happens
///   to write and a watch that missed the last push would sit on stale data.
/// - **Background launches:** a complication transfer or the app's scheduled
///   refresh (`WatchBackgroundRefresh`) launches the app without any view, so
///   the session is activated from `BissbilanzWatchApp.init`, and the
///   background task waits in `awaitBackgroundDelivery()` until what woke the
///   app has reached the store. It used to be activated from a view, which
///   never runs in the background, so the complication only ever moved while
///   the app was open.
/// - **Log (watch → phone):** `sendMessage` when the phone is reachable (the
///   reply carries refreshed totals for instant ring updates); otherwise the
///   request is queued with `transferUserInfo` (guaranteed FIFO) and the UI
///   shows it as waiting until the transfer finishes.
///
/// Delegate callbacks arrive off the main thread, so they are `nonisolated` and
/// hop to the main actor before touching published state.
@MainActor
@Observable
final class WatchConnectivityManager: NSObject {
    /// The app's one manager of its one `WCSession`, shared rather than owned
    /// by the scene so a background launch, which has no view, reaches it too.
    static let shared = WatchConnectivityManager()

    enum LogOutcome {
        /// The phone confirmed the write (reply received).
        case confirmed
        /// The phone was unreachable; the request was queued for delivery.
        case queued
        /// Nothing was written: WatchConnectivity is unavailable, or the phone
        /// answered that its write failed.
        case failed
    }

    /// Latest known today-state. Seeded from the App Group so the UI has
    /// something to show before the first sync of the session arrives.
    private(set) var state: WatchState

    /// False until a state has ever arrived from the phone. Before that the
    /// empty screens mean "open the iPhone app", not "nothing logged".
    private(set) var hasReceivedState: Bool

    /// Shortest gap between two state requests. Foregrounding is user-driven
    /// and the reply is a full store read on the phone, so a burst of quick
    /// wrist raises must not turn into a burst of phone work.
    private static let stateRequestInterval: TimeInterval = 30

    /// When the last request was sent, for the throttle above.
    private var lastStateRequest: Date?

    /// True while a request is in flight, so the throttle can't be beaten by
    /// two requests landing in the same window.
    private var isRequestingState = false

    /// Logs queued for the iPhone and not delivered yet. A queued log is not a
    /// logged one: the glance won't move until it lands, so the UI says so.
    private(set) var pendingLogs = 0

    /// Queued logs the system gave up delivering after every retry. Shown
    /// until the user dismisses it, so a lost log is never silent.
    private(set) var failedLogs = 0

    /// Set by `activate()`, so the launch and the background tasks can both
    /// call it.
    private var activationRequested = false

    /// Set once activation has finished, successfully or not, so a background
    /// task stops waiting on a session that is not going to activate.
    private var activationFinished = false

    /// Longest a background launch waits for WatchConnectivity to hand over
    /// what woke it. The system cancels the task sooner when its time is up.
    private static let backgroundDeliveryTimeout: TimeInterval = 10

    private nonisolated static let logger = Logger(
        subsystem: "com.bissbilanz.ios.watchkitapp",
        category: "connectivity"
    )

    private var session: WCSession? {
        WCSession.isSupported() ? .default : nil
    }

    override private init() {
        #if DEBUG
        if WatchScreenshotSeed.isRequested {
            state = WatchScreenshotSeed.state
            hasReceivedState = true
            super.init()
            return
        }
        #endif
        let stored = WatchStore.load()
        state = stored ?? .empty(on: Date())
        hasReceivedState = stored != nil
        super.init()
    }

    func activate() {
        #if DEBUG
        if WatchScreenshotSeed.isRequested { return }
        #endif
        guard let session, !activationRequested else { return }
        activationRequested = true
        session.delegate = self
        session.activate()
    }

    /// Holds a background launch open until WatchConnectivity has handed over
    /// everything that was waiting for the app, so the store and the
    /// complication are written before watchOS suspends it again. Apple's rule
    /// for `WKWatchConnectivityRefreshBackgroundTask`: complete it only once the
    /// session is activated and `hasContentPending` is false. Bounded, so a
    /// session that never activates can't hold the task until it expires.
    func awaitBackgroundDelivery() async {
        activate()
        guard let session, activationRequested else { return }
        let deadline = Date().addingTimeInterval(Self.backgroundDeliveryTimeout)
        while !activationFinished || (session.activationState == .activated && session.hasContentPending) {
            guard Date() < deadline else {
                Self.logger.error("Background delivery still pending when the wait ended")
                return
            }
            try? await Task.sleep(for: .milliseconds(100))
            // The system cancels the task when its background time is up.
            guard !Task.isCancelled else { return }
        }
    }

    /// Recounts the logs still waiting in the system's transfer queue. State
    /// requests ride the same queue but are not the user's writes.
    func refreshPendingLogs() {
        guard let session, session.activationState == .activated else { return }
        pendingLogs = session.outstandingUserInfoTransfers.filter {
            $0.userInfo[WatchPayloadKey.stateRequest] == nil
        }.count
    }

    func dismissFailedLogs() {
        failedLogs = 0
    }

    /// Asks the phone for fresh state (mirrors Wear's `/bissbilanz/request-state`).
    /// Called on launch — from the activation callback, since `isReachable` is
    /// meaningless before the session is up — and on every foreground.
    ///
    /// Throttled and de-duplicated: the phone answers by reading its whole
    /// store, so this must stay cheap to call from a lifecycle hook.
    func requestState() {
        guard let session,
              session.activationState == .activated,
              !isRequestingState,
              Date().timeIntervalSince(lastStateRequest ?? .distantPast) >= Self.stateRequestInterval,
              let payload = WatchPayloadCodec.encode(WatchStateRequest(), key: WatchPayloadKey.stateRequest)
        else { return }

        guard session.isReachable else {
            // Only queued, not asked — `queueStateRequest` already de-dupes, and
            // burning the throttle window here would leave the watch on stale
            // state for 30 s after the phone came back into range.
            Self.queueStateRequest(payload, on: session)
            return
        }

        lastStateRequest = Date()
        isRequestingState = true
        session.sendMessage(
            payload,
            replyHandler: { reply in
                // Decode off the Task so only the Sendable result crosses into
                // the main actor (the reply dict isn't Sendable).
                let state = WatchPayloadCodec.decode(WatchState.self, from: reply, key: WatchPayloadKey.state)
                Task { @MainActor in
                    self.isRequestingState = false
                    if let state { self.apply(state) }
                }
            },
            errorHandler: { _ in
                // Same race the log paths handle: reachability flipped between
                // the check and the send. Fall back to the guaranteed queue so
                // the refresh still happens once the phone is back.
                Self.queueStateRequest(payload, on: session)
                Task { @MainActor in self.isRequestingState = false }
            }
        )
    }

    /// Queues a state request for delivery when the phone comes back, unless
    /// one is already waiting. `transferUserInfo` is a persistent FIFO, so a
    /// watch left out of range would otherwise stack one request per
    /// foreground and dump them all on the phone at once on reconnect — and
    /// they are interchangeable anyway, since each is answered with whatever
    /// state is current at delivery.
    private nonisolated static func queueStateRequest(_ payload: [String: Any], on session: WCSession) {
        let alreadyQueued = session.outstandingUserInfoTransfers.contains {
            $0.userInfo[WatchPayloadKey.stateRequest] != nil
        }
        guard !alreadyQueued else { return }
        session.transferUserInfo(payload)
    }

    /// Sends a log request to the phone. Returns once the phone replies
    /// (`.confirmed`) or the request has been queued for later delivery
    /// (`.queued`).
    func log(_ request: WatchLogRequest) async -> LogOutcome {
        guard let session,
              let payload = WatchPayloadCodec.encode(request, key: WatchPayloadKey.logRequest)
        else { return .failed }

        guard session.isReachable else {
            session.transferUserInfo(payload)
            refreshPendingLogs()
            return .queued
        }

        return await withCheckedContinuation { continuation in
            session.sendMessage(
                payload,
                replyHandler: { reply in
                    // The phone answered but says the write did not happen.
                    // Re-queuing would only run the same failing write again
                    // with no one to tell, so the user is told instead.
                    guard reply[WatchPayloadKey.error] == nil else {
                        continuation.resume(returning: .failed)
                        return
                    }
                    // Decode off the Task so only the Sendable result crosses
                    // into the main actor (the reply dict isn't Sendable).
                    let snapshot = WatchPayloadCodec.decode(
                        WidgetSnapshot.self, from: reply, key: WatchPayloadKey.snapshot
                    )
                    Task { @MainActor in
                        if let snapshot { self.applySnapshot(snapshot) }
                    }
                    continuation.resume(returning: .confirmed)
                },
                errorHandler: { _ in
                    // The reachability check raced with the phone backgrounding —
                    // fall back to the guaranteed queue so the log isn't lost.
                    session.transferUserInfo(payload)
                    Task { @MainActor in self.refreshPendingLogs() }
                    continuation.resume(returning: .queued)
                }
            )
        }
    }

    /// Sends a weight log to the phone. Mirrors `log(_:)`: confirmed when the
    /// phone replies (and the refreshed state is applied), queued otherwise.
    func logWeight(_ request: WatchWeightLogRequest) async -> LogOutcome {
        await relayLog(request, key: WatchPayloadKey.weightLogRequest)
    }

    /// Sends a sleep log to the phone. See `logWeight(_:)`.
    func logSleep(_ request: WatchSleepLogRequest) async -> LogOutcome {
        await relayLog(request, key: WatchPayloadKey.sleepLogRequest)
    }

    /// Shared relay for weight/sleep logs. The phone replies with a refreshed
    /// `WatchState` so the glance updates immediately; the unreachable path
    /// queues the request (guaranteed FIFO) and the next state push reconciles.
    private func relayLog(_ request: some Encodable, key: String) async -> LogOutcome {
        guard let session,
              let payload = WatchPayloadCodec.encode(request, key: key)
        else { return .failed }

        guard session.isReachable else {
            session.transferUserInfo(payload)
            refreshPendingLogs()
            return .queued
        }

        return await withCheckedContinuation { continuation in
            session.sendMessage(
                payload,
                replyHandler: { reply in
                    guard reply[WatchPayloadKey.error] == nil else {
                        continuation.resume(returning: .failed)
                        return
                    }
                    let state = WatchPayloadCodec.decode(WatchState.self, from: reply, key: WatchPayloadKey.state)
                    Task { @MainActor in
                        if let state { self.apply(state) }
                    }
                    continuation.resume(returning: .confirmed)
                },
                errorHandler: { _ in
                    session.transferUserInfo(payload)
                    Task { @MainActor in self.refreshPendingLogs() }
                    continuation.resume(returning: .queued)
                }
            )
        }
    }

    // MARK: - State application (main actor)

    private func apply(_ state: WatchState) {
        self.state = state
        hasReceivedState = true
        if WatchStore.save(state) {
            WidgetCenter.shared.reloadAllTimelines()
        }
    }

    /// Applies state the phone pushed, unless it is older than what the watch
    /// already shows (see `WatchState.supersedes`). Replies to the watch's own
    /// requests skip this: they are built at the moment of asking.
    private func applyPushed(_ state: WatchState) {
        guard state.supersedes(hasReceivedState ? self.state : nil) else { return }
        apply(state)
    }

    /// Decodes a pushed state, logging a payload that is there but unreadable:
    /// it means the phone sends a shape this build can't read, and the
    /// complication would silently stop moving.
    private nonisolated static func pushedState(in payload: [String: Any], via channel: String) -> WatchState? {
        guard let data = payload[WatchPayloadKey.state] as? Data else { return nil }
        do {
            return try JSONDecoder().decode(WatchState.self, from: data)
        } catch {
            let reason = error.localizedDescription
            logger.error("Unreadable state from the phone (\(channel, privacy: .public)): \(reason, privacy: .public)")
            return nil
        }
    }

    /// Replaces just the snapshot (e.g. from a log reply), keeping every other
    /// synced field. Goes through `replacingSnapshot` rather than a memberwise
    /// init so fields added to `WatchState` later aren't dropped here.
    private func applySnapshot(_ snapshot: WidgetSnapshot) {
        apply(state.replacingSnapshot(snapshot))
    }
}

extension WatchConnectivityManager: WCSessionDelegate {
    nonisolated func session(
        _ session: WCSession,
        activationDidCompleteWith activationState: WCSessionActivationState,
        error: Error?
    ) {
        if let error {
            Self.logger.error("Session activation failed: \(error.localizedDescription, privacy: .public)")
        }
        // The system retains the last application context across launches;
        // apply whatever is already waiting once the session is up.
        let state = Self.pushedState(in: session.receivedApplicationContext, via: "retained context")
        let didActivate = activationState == .activated
        Task { @MainActor in
            self.activationFinished = true
            if let state { self.applyPushed(state) }
            // That retained context is only as fresh as the phone's last write,
            // so ask for the current one now the session can carry the answer.
            guard didActivate else { return }
            self.refreshPendingLogs()
            self.requestState()
        }
    }

    /// A queued transfer finished. On success the log has reached the phone;
    /// on failure it is re-sent with the same request id (the phone drops a
    /// repeat), and after `maxTransferAttempts` it is counted as failed so the
    /// user learns the log never arrived.
    nonisolated func session(
        _ session: WCSession,
        didFinish userInfoTransfer: WCSessionUserInfoTransfer,
        error: Error?
    ) {
        let userInfo = userInfoTransfer.userInfo
        let failedLog = error != nil && userInfo[WatchPayloadKey.stateRequest] == nil
        let attempt = userInfo[transferAttemptKey] as? Int ?? 0
        let gaveUp = failedLog && attempt >= maxTransferAttempts
        if failedLog, !gaveUp {
            var retry = userInfo
            retry[transferAttemptKey] = attempt + 1
            session.transferUserInfo(retry)
        }
        Task { @MainActor in
            if gaveUp { self.failedLogs += 1 }
            self.refreshPendingLogs()
        }
    }

    nonisolated func session(_: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
        guard let state = Self.pushedState(in: applicationContext, via: "context") else { return }
        Task { @MainActor in self.applyPushed(state) }
    }

    /// The phone's complication transfer, or its queued fallback once the
    /// day's complication budget is spent. Unlike the application context, the
    /// complication transfer launches the app in the background to deliver it.
    nonisolated func session(_: WCSession, didReceiveUserInfo userInfo: [String: Any]) {
        guard let state = Self.pushedState(in: userInfo, via: "user info") else { return }
        Task { @MainActor in self.applyPushed(state) }
    }
}
