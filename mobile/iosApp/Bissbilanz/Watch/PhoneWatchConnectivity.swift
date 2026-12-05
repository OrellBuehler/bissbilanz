import Foundation
import WatchConnectivity

/// Phone side of the iPhone ↔ Apple Watch link (Phase 1, dependent companion).
///
/// - **State (phone → watch):** the latest `WatchState` is pushed via
///   `updateApplicationContext` — latest-wins, retained by the system and
///   handed to the watch app the next time it runs, which on its own does not
///   wake it. When the figures the complication draws changed, the same state
///   also goes out as a complication transfer, which does wake the watch app
///   in the background (see `WatchComplicationTransfer`). Hooked into
///   `WidgetSnapshotWriter`, the same place that feeds the home-screen
///   widgets, including the background pull (`BackgroundRefresher`).
/// - **Log (watch → phone):** the watch sends a `WatchLogRequest` via
///   `sendMessage` (with `transferUserInfo` as the guaranteed-FIFO fallback
///   when the phone isn't reachable). The phone performs the real write and,
///   for `sendMessage`, replies with the refreshed snapshot.
///
/// `WCSessionDelegate` callbacks arrive off the main thread, so every one hops
/// to the main actor before touching app state.
/// `@unchecked Sendable`: the only mutable state (`onLogRequest`) is
/// `@MainActor`-isolated and every delegate callback hops to the main actor
/// before touching it, so referencing the shared instance across isolation
/// domains is safe.
final class PhoneWatchConnectivity: NSObject, @unchecked Sendable {
    static let shared = PhoneWatchConnectivity()

    /// Performs the real write for an incoming food log request and returns the
    /// refreshed snapshot to send back. Set by the app once its repositories
    /// exist. Runs on the main actor. Throws when the write did not happen, so
    /// the watch is told instead of reporting a log that doesn't exist.
    @MainActor var onLogRequest: ((WatchLogRequest) async throws -> WidgetSnapshot?)?

    /// Performs the real write for an incoming weight log and returns the
    /// refreshed `WatchState` (so the watch's Weight glance updates at once).
    @MainActor var onWeightLog: ((WatchWeightLogRequest) async throws -> WatchState?)?

    /// Performs the real write for an incoming sleep log and returns the
    /// refreshed `WatchState` (so the watch's Sleep glance updates at once).
    @MainActor var onSleepLog: ((WatchSleepLogRequest) async throws -> WatchState?)?

    /// Builds the current `WatchState` for a watch that asked for one. No
    /// write involved — the watch launched or came to the foreground and wants
    /// to know it isn't showing state from before the phone's last change.
    @MainActor var onStateRequest: (() async -> WatchState?)?

    private var session: WCSession? {
        WCSession.isSupported() ? .default : nil
    }

    /// Whether a watch is paired but doesn't have the app installed yet —
    /// the signal `WatchAppTip` uses to decide whether to nudge the user
    /// toward installing it. Reads the one session this class owns rather
    /// than a second `WCSession.default` reference.
    var isWatchAppInstallEligible: Bool {
        guard let session else { return false }
        return session.isPaired && !session.isWatchAppInstalled
    }

    private static let appliedRequestIdsKey = "watch_applied_request_ids_v1"
    private static let appliedRequestIdsLimit = 64

    /// `WidgetSnapshot.complicationSignature` of the last complication transfer.
    /// Persisted because the background pull runs in a fresh process each
    /// time; held in memory, every run would spend a transfer.
    private static let complicationSignatureKey = "watch_complication_signature_v1"

    /// How long a send waits for the session to come up. Activation is quick;
    /// this only bounds a background run, whose time iOS keeps short.
    private static let activationTimeout: TimeInterval = 5

    /// Ids of watch requests already written, newest last.
    ///
    /// The watch re-sends via `transferUserInfo` whenever `sendMessage`'s error
    /// handler fires, and that handler can't distinguish "the phone never
    /// received this" from "the phone processed it but the reply was lost" — so
    /// on flaky connectivity the same log arrives twice. Persisted rather than
    /// held in memory because the queued copy can be delivered to a freshly
    /// launched process. Bounded; a request older than the last 64 is long
    /// past any retry window.
    @MainActor
    private func markApplied(_ requestId: String?) -> Bool {
        // An older watch build sends no id — nothing to dedup on, so apply as
        // before rather than dropping the log.
        guard let requestId else { return true }
        var applied = UserDefaults.standard.stringArray(forKey: Self.appliedRequestIdsKey) ?? []
        guard !applied.contains(requestId) else { return false }
        applied.append(requestId)
        if applied.count > Self.appliedRequestIdsLimit {
            applied.removeFirst(applied.count - Self.appliedRequestIdsLimit)
        }
        UserDefaults.standard.set(applied, forKey: Self.appliedRequestIdsKey)
        return true
    }

    /// Gives a claimed id back after its write failed. The claim is taken
    /// before the write so two deliveries can't both write; left in place, it
    /// would make any later retry of a log that never happened look like a
    /// duplicate.
    @MainActor
    private func releaseApplied(_ requestId: String?) {
        guard let requestId else { return }
        var applied = UserDefaults.standard.stringArray(forKey: Self.appliedRequestIdsKey) ?? []
        guard let index = applied.lastIndex(of: requestId) else { return }
        applied.remove(at: index)
        UserDefaults.standard.set(applied, forKey: Self.appliedRequestIdsKey)
    }

    /// Claims `requestId`, runs `write` and answers with its reply payload.
    ///
    /// A repeat is acknowledged but not written again; the reply is empty
    /// rather than fresh state because the first delivery already ran the
    /// write, which pushed an application context. A write that throws hands
    /// the id back, is reported, and answers with `WatchPayloadKey.error` so
    /// the watch says the log failed rather than that it landed.
    @MainActor
    private func applyWrite(
        requestId: String?,
        kind: String,
        _ write: () async throws -> [String: Any]
    ) async -> [String: Any] {
        guard markApplied(requestId) else { return [:] }
        do {
            return try await write()
        } catch {
            releaseApplied(requestId)
            ErrorReporter.capture(error, context: ["watchRequest": kind])
            return [WatchPayloadKey.error: true]
        }
    }

    override private init() {
        super.init()
    }

    /// Activates the session. Safe to call repeatedly and on devices without a
    /// paired watch (no-op when WatchConnectivity is unsupported).
    func activate() {
        guard let session else { return }
        session.delegate = self
        session.activate()
    }

    /// Pushes the latest state to the watch. No-op unless a watch app is
    /// actually installed, so we never spend battery encoding for a watch that
    /// isn't there.
    @MainActor
    func sendState(_ state: WatchState) async {
        guard let session = await activatedSession(),
              session.isPaired,
              session.isWatchAppInstalled,
              let payload = WatchPayloadCodec.encode(state, key: WatchPayloadKey.state)
        else { return }
        do {
            try session.updateApplicationContext(payload)
        } catch {
            ErrorReporter.captureWarning("Watch application context update failed", context: ["reason": ErrorReporter.reason(for: error)])
        }
        transferToComplication(state, payload: payload, on: session)
    }

    /// The session, activated first when nothing has yet. The app activates it
    /// on its first foreground (`BissbilanzApp.runDeferredActivationWork`), which
    /// a background launch for the background pull never reaches — and a state
    /// sent before activation was dropped, so a goal pulled in the background
    /// never left the phone until the app was opened.
    @MainActor
    private func activatedSession() async -> WCSession? {
        guard let session else { return nil }
        if session.activationState == .notActivated {
            activate()
        }
        let deadline = Date().addingTimeInterval(Self.activationTimeout)
        while session.activationState != .activated {
            guard Date() < deadline else {
                ErrorReporter.captureWarning(
                    "Watch state not sent: session did not activate",
                    context: ["activationState": session.activationState.rawValue]
                )
                return nil
            }
            try? await Task.sleep(for: .milliseconds(100))
            // Cancelled when the background run expires; the next publish
            // sends again.
            guard !Task.isCancelled else { return nil }
        }
        return session
    }

    /// Sends the state as a complication transfer as well when the face's
    /// figures changed (see `WatchComplicationTransfer`), and remembers what
    /// was sent so the next unchanged publish costs nothing.
    @MainActor
    private func transferToComplication(_ state: WatchState, payload: [String: Any], on session: WCSession) {
        let signature = state.snapshot.complicationSignature
        let plan = WatchComplicationTransfer.plan(
            signature: signature,
            lastSent: UserDefaults.standard.string(forKey: Self.complicationSignatureKey),
            isComplicationEnabled: session.isComplicationEnabled,
            remainingTransfers: session.remainingComplicationUserInfoTransfers
        )
        switch plan {
        case .skip:
            return
        case .complication:
            _ = session.transferCurrentComplicationUserInfo(payload)
        case .userInfo:
            ErrorReporter.addBreadcrumb("Watch complication budget spent, state queued", category: "watch")
            _ = session.transferUserInfo(payload)
        }
        UserDefaults.standard.set(signature, forKey: Self.complicationSignatureKey)
    }

    /// Lets the next state through to the complication even if its figures
    /// match the last transfer: that transfer failed, or the watch side
    /// changed (another watch, the app reinstalled, the complication newly on
    /// the face) and may not have it. `failed` limits this to the transfer
    /// that was the latest, so an older one failing doesn't resend.
    @MainActor
    private func forgetComplicationSignature(failed: String? = nil) {
        let stored = UserDefaults.standard.string(forKey: Self.complicationSignatureKey)
        guard failed == nil || failed == stored else { return }
        UserDefaults.standard.removeObject(forKey: Self.complicationSignatureKey)
    }
}

extension PhoneWatchConnectivity: WCSessionDelegate {
    func session(_: WCSession, activationDidCompleteWith _: WCSessionActivationState, error: Error?) {
        guard let error else { return }
        ErrorReporter.captureWarning(
            "Watch session activation failed",
            context: ["reason": ErrorReporter.reason(for: error)]
        )
    }

    /// The phone can pair with a different watch at runtime; the system tears
    /// the session down and we reactivate for the new device.
    func sessionDidBecomeInactive(_: WCSession) {}

    func sessionDidDeactivate(_ session: WCSession) {
        Task { @MainActor in self.forgetComplicationSignature() }
        session.activate()
    }

    func sessionWatchStateDidChange(_: WCSession) {
        Task { @MainActor in self.forgetComplicationSignature() }
    }

    /// Only the phone's own complication transfers and their queued fallback
    /// are user-info transfers from this side. A failed one is reported and
    /// its signature forgotten, so the next publish sends it again.
    func session(_: WCSession, didFinish userInfoTransfer: WCSessionUserInfoTransfer, error: Error?) {
        guard let error else { return }
        ErrorReporter.captureWarning(
            "Watch complication transfer failed",
            context: [
                "reason": ErrorReporter.reason(for: error),
                "complication": userInfoTransfer.isCurrentComplicationInfo,
            ]
        )
        guard let state = WatchPayloadCodec.decode(
            WatchState.self, from: userInfoTransfer.userInfo, key: WatchPayloadKey.state
        ) else { return }
        let signature = state.snapshot.complicationSignature
        Task { @MainActor in self.forgetComplicationSignature(failed: signature) }
    }

    // MARK: - Watch → phone log requests

    func session(
        _: WCSession,
        didReceiveMessage message: [String: Any],
        replyHandler: @escaping ([String: Any]) -> Void
    ) {
        // `replyHandler` isn't Sendable; box it so the @MainActor task can call
        // it after the (async) write without an illegal cross-isolation capture.
        let reply = UncheckedSendable(replyHandler)

        if let request = WatchPayloadCodec.decode(
            WatchLogRequest.self, from: message, key: WatchPayloadKey.logRequest
        ) {
            Task { @MainActor in
                let payload = await applyWrite(requestId: request.requestId, kind: "food") {
                    let snapshot = try await onLogRequest?(request)
                    return snapshot.flatMap { WatchPayloadCodec.encode($0, key: WatchPayloadKey.snapshot) } ?? [:]
                }
                reply.value(payload)
            }
        } else if let request = WatchPayloadCodec.decode(
            WatchWeightLogRequest.self, from: message, key: WatchPayloadKey.weightLogRequest
        ) {
            Task { @MainActor in
                let payload = await applyWrite(requestId: request.requestId, kind: "weight") {
                    let state = try await onWeightLog?(request)
                    return state.flatMap { WatchPayloadCodec.encode($0, key: WatchPayloadKey.state) } ?? [:]
                }
                reply.value(payload)
            }
        } else if let request = WatchPayloadCodec.decode(
            WatchSleepLogRequest.self, from: message, key: WatchPayloadKey.sleepLogRequest
        ) {
            Task { @MainActor in
                let payload = await applyWrite(requestId: request.requestId, kind: "sleep") {
                    let state = try await onSleepLog?(request)
                    return state.flatMap { WatchPayloadCodec.encode($0, key: WatchPayloadKey.state) } ?? [:]
                }
                reply.value(payload)
            }
        } else if WatchPayloadCodec.decode(
            WatchStateRequest.self, from: message, key: WatchPayloadKey.stateRequest
        ) != nil {
            // Idempotent and carries no id, so it deliberately skips the
            // applied-request dedup the log paths run through.
            Task { @MainActor in
                let state = await onStateRequest?()
                reply.value(state.flatMap { WatchPayloadCodec.encode($0, key: WatchPayloadKey.state) } ?? [:])
            }
        } else {
            replyHandler([:])
        }
    }

    /// Fallback path when the phone was unreachable: the watch queued the
    /// request, which arrives here (FIFO) once the session reconnects. No
    /// reply channel — the next state push reconciles, and a failed write is
    /// reported and its id handed back so a later re-send can still apply.
    func session(_: WCSession, didReceiveUserInfo userInfo: [String: Any]) {
        if let request = WatchPayloadCodec.decode(
            WatchLogRequest.self, from: userInfo, key: WatchPayloadKey.logRequest
        ) {
            Task { @MainActor in
                _ = await applyWrite(requestId: request.requestId, kind: "food") {
                    _ = try await onLogRequest?(request)
                    return [:]
                }
            }
        } else if let request = WatchPayloadCodec.decode(
            WatchWeightLogRequest.self, from: userInfo, key: WatchPayloadKey.weightLogRequest
        ) {
            Task { @MainActor in
                _ = await applyWrite(requestId: request.requestId, kind: "weight") {
                    _ = try await onWeightLog?(request)
                    return [:]
                }
            }
        } else if let request = WatchPayloadCodec.decode(
            WatchSleepLogRequest.self, from: userInfo, key: WatchPayloadKey.sleepLogRequest
        ) {
            Task { @MainActor in
                _ = await applyWrite(requestId: request.requestId, kind: "sleep") {
                    _ = try await onSleepLog?(request)
                    return [:]
                }
            }
        } else if WatchPayloadCodec.decode(
            WatchStateRequest.self, from: userInfo, key: WatchPayloadKey.stateRequest
        ) != nil {
            // Queued while the phone was unreachable, so there's no reply
            // channel to answer on — push the state instead, which is what the
            // watch would have got from the message reply.
            Task { @MainActor in
                guard let state = await onStateRequest?() else { return }
                await sendState(state)
            }
        }
    }
}

/// A watch request the phone refuses to write because the server would reject
/// the entry on upload.
enum WatchRequestError: Error {
    case invalidSleepDuration(Int)
}

/// Wraps a value the compiler can't prove `Sendable` (here, WatchConnectivity's
/// non-`Sendable` reply closure) so it can cross into a `@Sendable` task. Safe
/// because the wrapped closure is only ever invoked on the main actor.
private struct UncheckedSendable<Value>: @unchecked Sendable {
    let value: Value
    init(_ value: Value) {
        self.value = value
    }
}
