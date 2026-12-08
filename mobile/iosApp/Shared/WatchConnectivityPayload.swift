import Foundation

// Wire types exchanged between the iPhone and the Apple Watch over
// `WCSession`. Kept Foundation-only (no `WatchConnectivity` import) so the
// file compiles into every target that shares `Shared/` — including the
// widget extensions, which never link WatchConnectivity. The session glue
// that actually imports `WatchConnectivity` lives in the app and watch
// targets.
//
// **App Groups do not cross devices**, so the watch can't read the phone's
// `WidgetSnapshot`. Everything the watch shows travels through here instead;
// the watch then persists it into its *own* App Group so the watch app and
// its complication can share it on-device.

/// A loggable food/recipe reference shown in the watch's quick-log list
/// (favorites and recents). Carries just enough to render a row and build a
/// log request.
struct WatchFoodRef: Codable, Identifiable, Hashable, Sendable {
    /// Server/local id of the underlying food (`foodId`) or recipe (`recipeId`).
    let id: String
    let name: String
    /// Calories per serving.
    let calories: Double
    /// `true` when `id` is a recipe id rather than a food id.
    let isRecipe: Bool

    init(id: String, name: String, calories: Double, isRecipe: Bool = false) {
        self.id = id
        self.name = name
        self.calories = calories
        self.isRecipe = isRecipe
    }
}

/// Latest weight plus a glanceable 7-day delta for the watch's Weight tab.
/// Computed phone-side from the local weight history so it works offline and
/// in Local mode (the server stats API isn't reachable from the watch).
struct WatchWeightInfo: Codable, Equatable, Sendable {
    let latestKg: Double?
    let latestDate: String?
    /// Latest weight minus the weight ~7 days earlier (kg). Negative = lost.
    let delta7dKg: Double?

    static let empty = WatchWeightInfo(latestKg: nil, latestDate: nil, delta7dKg: nil)
}

/// Last night's sleep for the watch's Sleep tab. `quality` is 1–10 to match the
/// phone's (and the server's) scale; `durationMinutes` is the total time asleep.
struct WatchSleepInfo: Codable, Equatable, Sendable {
    /// ISO day ("yyyy-MM-dd") the entry refers to.
    let date: String
    let durationMinutes: Int
    /// 1–10. Manual entries are whole numbers; synced sources (Apple Health)
    /// can carry one decimal.
    let quality: Double
}

/// The full "today" state the phone mirrors to the watch. Wraps the existing
/// `WidgetSnapshot` (macros, goals, per-meal totals, favorites, latest weight,
/// locale) and adds what the watch's tabs need that the widgets don't: the
/// server-driven meal-type list, a recents list, the weight glance, and last
/// night's sleep.
struct WatchState: Codable, Equatable, Sendable {
    var snapshot: WidgetSnapshot
    /// Meal-type keys the watch offers in its log picker. Server-driven — the
    /// phone learns them from the synced log rather than hardcoding, so custom
    /// meal types appear here too.
    let mealTypes: [String]
    /// Recently logged foods, most recent first.
    let recents: [WatchFoodRef]
    /// Latest weight + 7-day delta for the Weight tab. Optional so older
    /// payloads (and empty histories) decode cleanly.
    var weight: WatchWeightInfo?
    /// Last night's sleep for the Sleep tab, when one has been logged.
    var sleep: WatchSleepInfo?
    /// Mirrors `SettingsView`'s "AI Estimation" toggle (device-local on the
    /// phone, not synced to the account): whether the watch's voice-logging
    /// entry point (`WatchMealEstimator`) may use Apple's Private Cloud
    /// Compute — its only option, since watchOS never runs the on-device
    /// model. Optional and defaulted like `weight`/`sleep`, so a payload from
    /// an older phone build still decodes; callers read
    /// `privateCloudComputeEnabled ?? true` to keep today's default (on)
    /// rather than hiding the feature on stale/missing data.
    var privateCloudComputeEnabled: Bool?

    static var placeholder: WatchState {
        WatchState(
            snapshot: .placeholder,
            mealTypes: ["Breakfast", "Lunch", "Dinner", "Snacks"],
            recents: [],
            weight: WatchWeightInfo(
                latestKg: 78.4,
                latestDate: WidgetSnapshotStore.isoDateString(from: Date()),
                delta7dKg: -0.3
            ),
            sleep: WatchSleepInfo(date: "", durationMinutes: 452, quality: 8),
            privateCloudComputeEnabled: true
        )
    }

    /// Real empty state for a watch that has never received a push (or whose
    /// stored blob failed to decode) — `placeholder` is sample data for the
    /// gallery and must not reach the face. See `WidgetSnapshot.empty(on:)`.
    static func empty(on referenceDate: Date) -> WatchState {
        WatchState(
            snapshot: .empty(on: referenceDate),
            mealTypes: ["Breakfast", "Lunch", "Dinner", "Snacks"],
            recents: [],
            weight: nil,
            sleep: nil,
            privateCloudComputeEnabled: nil
        )
    }

    /// The same state with a new snapshot. Every other field is carried through
    /// by copy rather than re-listed in a memberwise init, so a field added to
    /// `WatchState` later can't be silently dropped here — `weight` and `sleep`
    /// were, and each watch log wiped both glances until the phone pushed a
    /// full state again.
    func replacingSnapshot(_ snapshot: WidgetSnapshot) -> WatchState {
        var updated = self
        updated.snapshot = snapshot
        return updated
    }

    /// Mirrors `WidgetSnapshot.resetIfStale`: the day-bound macro totals only
    /// hold for the day they were captured, so zero them when rendered on a
    /// later day while keeping goals and reference data (weight and sleep are
    /// reference data — carried through unchanged).
    func resetIfStale(on referenceDate: Date) -> WatchState {
        WatchState(
            snapshot: snapshot.resetIfStale(on: referenceDate),
            mealTypes: mealTypes,
            recents: recents,
            weight: weight,
            sleep: sleep,
            privateCloudComputeEnabled: privateCloudComputeEnabled
        )
    }

    /// Whether this state may replace `current`. The phone sends the same
    /// state twice — as the application context and, when the complication's
    /// figures changed, as a complication transfer — and answers the watch's
    /// own requests besides; the system delivers each independently, so an
    /// older one can land after a newer one. All are stamped by the phone's
    /// clock.
    func supersedes(_ current: WatchState?) -> Bool {
        guard let current else { return true }
        return snapshot.generatedAt >= current.snapshot.generatedAt
    }
}

/// The watch → phone "log this" command. Mirrors `EntryCreate`; the phone
/// turns it back into an `EntryCreate` and runs the real write through
/// `EntryRepository`.
struct WatchLogRequest: Codable {
    var foodId: String?
    var recipeId: String?
    let mealType: String
    let servings: Double
    /// ISO day ("yyyy-MM-dd").
    let date: String
    var quickName: String?
    var quickCalories: Double?
    var quickProtein: Double?
    var quickCarbs: Double?
    var quickFat: Double?
    var quickFiber: Double?
    /// Client-generated id for this request, stamped once on the watch and kept
    /// across the `sendMessage` → `transferUserInfo` fallback. `sendMessage`'s
    /// error handler can't tell "the phone never received this" from "the phone
    /// applied it but the reply didn't come back", so on flaky connectivity the
    /// same log arrives twice; the phone drops a repeat rather than writing it
    /// again. Optional so payloads from an older watch build still decode.
    var requestId: String?
    /// When the watch logged it (UTC ISO-8601), so a log the watch queued while
    /// the phone was away keeps its own time instead of its delivery's.
    /// Optional so payloads from an older watch build still decode; the phone
    /// then stamps the time it arrives.
    var eatenAt: String?

    /// The ISO-8601 instant `eatenAt` carries.
    static func timestamp(_ date: Date) -> String {
        date.formatted(.iso8601)
    }
}

/// The watch → phone "log my weight" command. Mirrors `WeightCreate`; the phone
/// runs the real write through `WeightRepository`.
struct WatchWeightLogRequest: Codable {
    let weightKg: Double
    /// ISO day ("yyyy-MM-dd").
    let date: String
    /// Client-generated id for this request, stamped once on the watch and kept
    /// across the `sendMessage` → `transferUserInfo` fallback. `sendMessage`'s
    /// error handler can't tell "the phone never received this" from "the phone
    /// applied it but the reply didn't come back", so on flaky connectivity the
    /// same log arrives twice; the phone drops a repeat rather than writing it
    /// again. Optional so payloads from an older watch build still decode.
    var requestId: String?
}

/// The watch → phone "log my sleep" command. Mirrors `SleepCreate`; the phone
/// runs the real write through `SleepRepository`.
struct WatchSleepLogRequest: Codable {
    let durationMinutes: Int
    /// 1–10 quality, matching the phone's (and the server's) scale. The phone
    /// clamps into range before writing, so an out-of-range value from an older
    /// watch build can't produce an entry the server rejects.
    let quality: Double
    /// ISO day ("yyyy-MM-dd") the sleep is attributed to.
    let date: String
    /// Client-generated id for this request, stamped once on the watch and kept
    /// across the `sendMessage` → `transferUserInfo` fallback. `sendMessage`'s
    /// error handler can't tell "the phone never received this" from "the phone
    /// applied it but the reply didn't come back", so on flaky connectivity the
    /// same log arrives twice; the phone drops a repeat rather than writing it
    /// again. Optional so payloads from an older watch build still decode.
    var requestId: String?
}

/// The watch → phone "send me the current state" command.
///
/// State otherwise only ever moves when the phone happens to write, so a watch
/// that was out of range for the last push shows stale data until the next one.
/// The watch asks on launch and on every foreground; the phone answers with a
/// freshly built `WatchState` (mirrors Wear's `/bissbilanz/request-state`).
struct WatchStateRequest: Codable {
    /// When the watch asked. The phone doesn't act on it — it only ever
    /// answers with current state — but it keeps the payload self-describing
    /// in a Sentry breadcrumb or a packet dump.
    let requestedAt: Date

    init(requestedAt: Date = Date()) {
        self.requestedAt = requestedAt
    }
}

/// Dictionary keys for the plist-safe `[String: Any]` payloads WCSession
/// transports. Each value is a JSON `Data` blob (see `WatchPayloadCodec`).
enum WatchPayloadKey {
    /// Phone → watch application context, complication transfer (user info)
    /// and weight/sleep log replies: the encoded `WatchState`.
    static let state = "state"
    /// Watch → phone message/user-info: the encoded `WatchLogRequest`.
    static let logRequest = "logRequest"
    /// Watch → phone message/user-info: the encoded `WatchWeightLogRequest`.
    static let weightLogRequest = "weightLogRequest"
    /// Watch → phone message/user-info: the encoded `WatchSleepLogRequest`.
    static let sleepLogRequest = "sleepLogRequest"
    /// Watch → phone message/user-info: the encoded `WatchStateRequest`. The
    /// message reply carries a `WatchState` under `state`; the queued
    /// (user-info) form has no reply channel, so the phone answers it by
    /// pushing a fresh application context instead.
    static let stateRequest = "stateRequest"
    /// Phone → watch reply: the refreshed `WidgetSnapshot` after a food log.
    static let snapshot = "snapshot"
    /// Phone → watch reply: present when the phone did not perform the write
    /// (mirrors Wear's `RESPONSE_ERROR`). Without it an empty reply reads as
    /// success, and the watch tells the user a log landed that doesn't exist.
    /// A reply from an older phone build never carries it and still reads as
    /// confirmed.
    static let error = "error"
}

/// JSON encode/decode helpers. WCSession dictionaries must be plist-safe;
/// `Data` is, so every model crosses the wire as a JSON blob keyed by
/// `WatchPayloadKey`.
enum WatchPayloadCodec {
    static func encode(_ value: some Encodable, key: String) -> [String: Any]? {
        guard let data = try? JSONEncoder().encode(value) else { return nil }
        return [key: data]
    }

    static func decode<T: Decodable>(_ type: T.Type, from payload: [String: Any], key: String) -> T? {
        guard let data = payload[key] as? Data else { return nil }
        return try? JSONDecoder().decode(type, from: data)
    }
}
