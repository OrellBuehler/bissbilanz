import Foundation
import Sentry

/// Central Sentry wrapper — the iOS counterpart of the Android app's
/// `SentryErrorReporter`. Crashes and unhandled errors are captured by the
/// SDK's crash handler; handled errors funnel through `capture(_:context:)`,
/// which applies the same noise filtering as Android:
/// - auth failures are an expected state (session expired), not a defect
/// - transient network failures (offline, flaky cellular) are not actionable
///
/// Beyond crashes, the wrapper also feeds Sentry:
/// - the signed-in user (`setUser`/`clearUser`), so issues can be told apart
///   from "everyone is hitting this" — parity with Android's `Sentry.setUser`
/// - breadcrumbs (`addBreadcrumb`), a trail of recent actions shipped with the
///   next event so a crash report shows what led up to it
/// - structured context on handled errors (HTTP endpoint, status, response
///   body), so an API failure carries enough to debug without a repro
/// - MetricKit diagnostics (hangs, CPU/disk exceptions) via the SDK's own
///   integration, plus daily aggregate metrics via `MetricKitReporter`
///
/// The DSN is injected at build time via the `SENTRY_DSN` build setting
/// (surfaced in Info.plist as `SentryDSN`). When it is empty — every local
/// and CI debug build — Sentry stays completely disabled.
enum ErrorReporter {
    /// Whether the Sentry SDK was started with a DSN.
    static var isEnabled: Bool {
        SentrySDK.isEnabled
    }

    /// Starts Sentry if a DSN was baked into the build. Must run before any
    /// `capture(_:)` call — the app calls it first thing in its initializer.
    static func start() {
        guard let dsn = Bundle.main.object(forInfoDictionaryKey: "SentryDSN") as? String,
              !dsn.isEmpty
        else {
            return
        }
        SentrySDK.start { options in
            options.dsn = dsn
            options.attachScreenshot = true
            options.attachViewHierarchy = true
            options.tracesSampleRate = 0.2
            // App-hang (ANR) detection — surfaces a stuck main thread with the
            // blocking stacktrace. On by default; set explicitly so it can't be
            // lost to a future default change.
            options.enableAppHangTracking = true
            options.beforeSend = { event in
                ErrorReporter.filterAppHang(event)
            }
            // Let Sentry ingest MetricKit *diagnostics* — OS-sampled crashes,
            // hangs, CPU and disk-write exceptions — as events with stack
            // traces. Aggregate *metrics* (launch time, energy) are handled
            // separately by `MetricKitReporter` (MetricKit splits the two).
            options.enableMetricKit = true
            // MetricKit's daily aggregate metrics ship as a structured log line
            // (see `MetricKitReporter`), not an event, so they stay out of the
            // issue list.
            options.enableLogs = true
            #if DEBUG
            options.environment = "development"
            #else
            options.environment = "production"
            #endif
        }

        // Forward MetricKit's daily aggregate metrics (launch, hang rate,
        // memory, energy) — device-only, at most one payload per day.
        MetricKitReporter.shared.start()
    }

    /// Associates subsequent events with a user id (the OIDC `sub`), so Sentry
    /// can group an issue by how many distinct users it hits. Mirrors Android's
    /// `Sentry.setUser`. No-op when Sentry is disabled.
    static func setUser(id: String) {
        guard isEnabled else { return }
        let user = User()
        user.userId = id
        SentrySDK.setUser(user)
    }

    /// Tags the scope once the app has been active in this process, called on
    /// every scene activation. The SDK applies the scope to an app-hang event
    /// when it detects the hang and stores it with the event, so the tag also
    /// reaches fatal hangs sent on the next launch, where `beforeSend` runs in a
    /// different process. No-op when Sentry is disabled.
    static func markForeground() {
        guard isEnabled else { return }
        SentrySDK.configureScope { scope in
            scope.setTag(value: "true", key: foregroundTag)
        }
    }

    static let foregroundTag = "app.was_foreground"

    /// Detaches the user on sign-out / session expiry, so events from a
    /// shared-device "logged out" state aren't misattributed.
    static func clearUser() {
        guard isEnabled else { return }
        SentrySDK.setUser(nil)
    }

    /// Records a breadcrumb — a timestamped trail entry that ships with the
    /// next captured event. Use it for high-signal milestones (a request
    /// issued, a sync started, the auth state changing) so a later crash or
    /// error report shows the lead-up. No-op when Sentry is disabled.
    static func addBreadcrumb(
        _ message: String,
        category: String,
        level: SentryLevel = .info,
        data: [String: Any]? = nil
    ) {
        guard isEnabled else { return }
        let crumb = Breadcrumb(level: level, category: category)
        crumb.message = message
        if let data {
            crumb.data = data
        }
        SentrySDK.addBreadcrumb(crumb)
    }

    /// Reports a handled error, unless it is expected noise. `context` is
    /// attached to the event under the "details" context block — pass whatever
    /// helps debugging without a repro (endpoint, status code, ids).
    static func capture(_ error: Error, context: [String: Any]? = nil) {
        guard isEnabled, !shouldIgnore(error) else { return }
        SentrySDK.capture(error: error) { scope in
            if let context {
                scope.setContext(value: context, key: "details")
            }
        }
    }

    /// Reports a non-fatal warning: a recoverable problem still worth knowing
    /// about (a sync conflict resolved by discarding local state, a fallback
    /// that masked a server bug). Sent at `warning` level with optional
    /// structured context. Callers deliberately use this to report past
    /// `capture`'s noise filter (offline/401/404 matter when the user sees the
    /// failure) — but a cancelled request (superseded or torn down mid-flight)
    /// is never a real failure, so warnings whose `reason` context value (from
    /// `reason(for:)`) says "cancelled" are dropped. The message is the
    /// fingerprint: grouped by stack trace, every warning landed in one issue
    /// (BISSBILANZ-4X). So it must name the problem without ids or other values.
    static func captureWarning(_ message: String, context: [String: Any]? = nil) {
        guard isEnabled else { return }
        if context?["reason"] as? String == "cancelled" { return }
        SentrySDK.capture(message: message) { scope in
            scope.setLevel(.warning)
            scope.setFingerprint([message])
            if let context {
                scope.setContext(value: context, key: "details")
            }
        }
    }

    /// Sink for `LocalStore.openStore`'s `onError`. A migration plan failure that
    /// the inferred-migration fallback recovered from (`recovered`) cost the user
    /// nothing, so it is a warning that carries the on-disk store's model hashes
    /// (BISSBILANZ-44), not an error; everything else goes through `capture`.
    static func captureStoreOpen(_ error: Error, context: [String: Any]) {
        guard context["recovered"] as? Bool == true else {
            capture(error, context: context)
            return
        }
        addBreadcrumb(
            "recovered via inferred migration",
            category: "store",
            level: .warning,
            data: ["phase": context["phase"] as? String ?? "store_init"]
        )
        var details = context
        let nsError = error as NSError
        details["error"] = String(describing: error)
        details["error_domain"] = nsError.domain
        details["error_code"] = nsError.code
        captureWarning("Store opened via inferred migration after the migration plan failed", context: details)
    }

    /// Sends a message event to verify the pipeline end-to-end (debug builds
    /// expose this from the settings screen).
    static func sendTestEvent() {
        SentrySDK.capture(message: "Bissbilanz iOS test event")
    }

    /// Short, stable classification of a failure for telemetry — so a captured
    /// warning says *why* (offline / timeout / server_error_500 / decoding_error_200
    /// / unauthorized …) instead of a bare localized string. Use alongside
    /// `captureWarning` at the point a failure becomes user-visible, since the
    /// most common causes here (offline, 401, 404) are filtered out of `capture`.
    static func reason(for error: Error) -> String {
        if error is CancellationError { return "cancelled" }
        if let urlError = error as? URLError {
            switch urlError.code {
            case .cancelled: return "cancelled"
            case .notConnectedToInternet, .networkConnectionLost, .dataNotAllowed: return "offline"
            case .timedOut: return "timeout"
            case .cannotConnectToHost, .cannotFindHost, .dnsLookupFailed: return "cannot_reach_host"
            default: return "url_error_\(urlError.code.rawValue)"
            }
        }
        switch error as? APIError {
        case .unauthorized: return "unauthorized"
        case .notFound: return "not_found"
        case .gone: return "gone"
        case .conflict: return "conflict"
        case .badRequest: return "bad_request"
        case let .serverError(code, _): return "server_error_\(code)"
        case let .networkError(underlying): return reason(for: underlying)
        case let .decodingError(_, statusCode, _): return "decoding_error_\(statusCode)"
        case let .updateRequired(minVersion): return "update_required_\(minVersion)"
        case nil: return "other: \(error.localizedDescription)"
        }
    }

    /// Whether a `reason(for:)` value names a failure the device or session
    /// explains (no connection, slow network, unreachable host, dead login,
    /// superseded request) rather than a defect. Server errors, decoding errors
    /// and anything unclassified are still worth a report.
    static func isExpectedFailureReason(_ reason: String) -> Bool {
        expectedFailureReasons.contains(reason)
    }

    private static let expectedFailureReasons: Set<String> = [
        "unauthorized", "offline", "timeout", "cannot_reach_host", "cancelled",
    ]

    /// Longest hang worth believing. The OS watchdog terminates a genuinely
    /// blocked app within roughly 20 seconds, so anything past this is not a
    /// hang that happened.
    private static let maxPlausibleAppHangSeconds = 30.0

    /// Sentry's app-hang tracker keeps counting while the app is suspended, so
    /// a night in the background comes back as a multi-hour "hang" whose main
    /// thread is parked in the run loop waiting for events (BISSBILANZ-34/37).
    /// Those durations are a suspension artifact and drown out real issues.
    /// Fatal hangs report no duration and are always kept.
    static func isSuspensionArtifactHang(_ event: Event) -> Bool {
        guard let exception = event.exceptions?.first,
              exception.mechanism?.type == "AppHang",
              let description = exception.value
        else { return false }
        return isSuspensionArtifactHang(hangDescription: description)
    }

    static func isSuspensionArtifactHang(hangDescription: String) -> Bool {
        guard let seconds = reportedHangSeconds(in: hangDescription) else { return false }
        return seconds > maxPlausibleAppHangSeconds
    }

    /// A background launch (BGAppRefresh woken by a charger change, a silent
    /// push) never becomes active, so the user never saw the app stall
    /// (BISSBILANZ-48/35/3X). The SDK reports hangs, fatal and non-fatal alike,
    /// with mechanism "AppHang". The `foregroundTag` answers whether the
    /// process was ever active regardless of how many breadcrumbs followed:
    /// repeated background refreshes fill the trail and evict any lifecycle
    /// crumb (BISSBILANZ-35). An `app.lifecycle` crumb with state "foreground"
    /// or "active" still keeps the hang, for events stored by a build that
    /// predates the tag.
    static func isBackgroundLaunchHang(_ event: Event) -> Bool {
        guard event.exceptions?.first?.mechanism?.type == "AppHang" else { return false }
        let lifecycleStates = (event.breadcrumbs ?? []).compactMap { crumb -> String? in
            guard crumb.category == lifecycleCrumbCategory else { return nil }
            return crumb.data?["state"] as? String
        }
        return hasNoForegroundPhase(tags: event.tags, lifecycleStates: lifecycleStates)
    }

    /// The SDK's own breadcrumb category for UIApplication lifecycle changes
    /// (`SentryBreadcrumbTracker`): data["state"] is "foreground", "active",
    /// "inactive" or "background".
    private static let lifecycleCrumbCategory = "app.lifecycle"

    static func hasNoForegroundPhase(tags: [String: String]?, lifecycleStates: [String]) -> Bool {
        guard tags?[foregroundTag] == nil else { return false }
        return !lifecycleStates.contains { $0 == "foreground" || $0 == "active" }
    }

    /// `beforeSend` hook: drops app-hang noise and leaves a breadcrumb saying
    /// why, so the next real event shows that a report was suppressed.
    static func filterAppHang(_ event: Event) -> Event? {
        if isSuspensionArtifactHang(event) {
            addBreadcrumb("dropped app hang: suspension artifact", category: "sentry", level: .debug)
            return nil
        }
        if isBackgroundLaunchHang(event) {
            addBreadcrumb("dropped app hang: background launch", category: "sentry", level: .debug)
            return nil
        }
        return event
    }

    /// Reads the lower bound out of "App hanging between 53799.2 and 53800.0
    /// seconds." Returns nil for the fatal-hang wording, which carries none.
    static func reportedHangSeconds(in value: String) -> Double? {
        guard let range = value.range(of: "between ") else { return nil }
        let digits = value[range.upperBound...].prefix { $0.isNumber || $0 == "." }
        return Double(digits)
    }

    private static func shouldIgnore(_ error: Error) -> Bool {
        if error is CancellationError {
            return true
        }
        // Plain connectivity failures outside the API layer.
        if error is URLError {
            return true
        }
        switch error as? APIError {
        case .unauthorized:
            // Session is dead — the UI prompts to sign in again.
            return true
        case .networkError:
            // Offline, timeout, DNS hiccup — mirrors Android's IOException filter.
            return true
        case .notFound, .gone:
            // Lookups (barcode, latest weight) legitimately miss; `.gone` is an
            // idempotent delete / deleted-elsewhere outcome surfaced by the sync
            // layer, not a bug.
            return true
        case .conflict:
            // Last-write-wins resolved an offline edit — an expected sync outcome
            // surfaced to the user, not worth a Sentry report.
            return true
        case .updateRequired:
            // Expected once the version gate trips — the blocking screen is the
            // real signal, not a defect worth a Sentry issue per old-version user.
            return true
        case .serverError(502, _), .serverError(503, _), .serverError(504, _):
            // The server is down or restarting, which it reports itself. What
            // waits for it is tried again every minute.
            return true
        case .badRequest, .serverError, .decodingError, nil:
            return false
        }
    }
}
