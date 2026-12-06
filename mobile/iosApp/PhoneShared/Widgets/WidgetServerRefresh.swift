import Foundation
import SwiftData
import WidgetKit

/// `GET /api/widgets/summary`: the day the widgets draw, as the server has it.
struct WidgetSummary: Codable, Equatable, Sendable {
    struct Totals: Codable, Equatable, Sendable {
        let calories: Double
        let protein: Double
        let carbs: Double
        let fat: Double
        let fiber: Double
    }

    struct Goals: Codable, Equatable, Sendable {
        let calorieGoal: Double
        let proteinGoal: Double
        let carbGoal: Double
        let fatGoal: Double
        let fiberGoal: Double
    }

    struct Meal: Codable, Equatable, Sendable {
        let mealType: String
        let calories: Double
    }

    struct Weight: Codable, Equatable, Sendable {
        let weightKg: Double
        let entryDate: String
    }

    let date: String
    let totals: Totals
    /// With the day's activity credit applied, like the app's own snapshot.
    let goals: Goals?
    let meals: [Meal]
    let latestWeight: Weight?
}

/// An entry of the day as the widgets count it: its totals, servings applied.
struct WidgetLocalEntry: Equatable, Sendable {
    let mealType: String
    let calories: Double
    let protein: Double
    let carbs: Double
    let fat: Double
    let fiber: Double

    init(mealType: String, calories: Double, protein: Double, carbs: Double, fat: Double, fiber: Double) {
        self.mealType = mealType
        self.calories = calories
        self.protein = protein
        self.carbs = carbs
        self.fat = fat
        self.fiber = fiber
    }

    init(entry: Entry) {
        self.init(
            mealType: entry.mealType,
            calories: entry.totalCalories,
            protein: entry.totalProtein,
            carbs: entry.totalCarbs,
            fat: entry.totalFat,
            fiber: entry.totalFiber
        )
    }
}

/// What this device has that the server may not have yet.
struct WidgetLocalChanges: Equatable, Sendable {
    /// Something was queued for the server within `WidgetServerRefresher.pendingHold`:
    /// the app is probably sending it right now, and the app's own snapshot
    /// already counts it.
    var recentlyQueued: Bool
    /// The day's entries the server has not received (temporary ids), added to
    /// its totals so a queue the app has not sent yet does not drop them from
    /// the widgets.
    var unsynced: [WidgetLocalEntry]
}

extension WidgetSnapshot {
    /// The server's figures for the day, plus the entries it has not received
    /// yet. What the server does not send (the app's language, the favorites,
    /// goals while the server has none) stays as the previous snapshot had it.
    static func merging(
        _ summary: WidgetSummary,
        into previous: WidgetSnapshot?,
        adding unsynced: [WidgetLocalEntry] = [],
        at now: Date
    ) -> WidgetSnapshot {
        let base = previous ?? .empty(on: now, day: summary.date)
        let goals = summary.goals
        let merged = WidgetSnapshot(
            date: summary.date,
            localeCode: base.localeCode,
            calories: summary.totals.calories,
            protein: summary.totals.protein,
            carbs: summary.totals.carbs,
            fat: summary.totals.fat,
            fiber: summary.totals.fiber,
            calorieGoal: goals?.calorieGoal ?? base.calorieGoal,
            proteinGoal: goals?.proteinGoal ?? base.proteinGoal,
            carbGoal: goals?.carbGoal ?? base.carbGoal,
            fatGoal: goals?.fatGoal ?? base.fatGoal,
            fiberGoal: goals?.fiberGoal ?? base.fiberGoal,
            meals: summary.meals
                .map { WidgetSnapshot.Meal(mealType: $0.mealType, calories: $0.calories) }
                .sorted { WidgetSnapshotWriter.mealPrecedes($0.mealType, $1.mealType) },
            latestWeightKg: summary.latestWeight?.weightKg,
            latestWeightDate: summary.latestWeight?.entryDate,
            favorites: base.favorites,
            generatedAt: now,
            fromServer: true
        )
        return unsynced.isEmpty ? merged : merged.adding(unsynced, at: now)
    }

    /// The same day with `entries` counted in: their totals and their meals'
    /// calories. Everything else stays.
    func adding(_ entries: [WidgetLocalEntry], at now: Date) -> WidgetSnapshot {
        var mealCalories: [String: Double] = [:]
        for meal in meals {
            mealCalories[meal.mealType, default: 0] += meal.calories
        }
        for entry in entries {
            mealCalories[entry.mealType, default: 0] += entry.calories
        }
        return WidgetSnapshot(
            date: date,
            localeCode: localeCode,
            calories: calories + entries.reduce(0) { $0 + $1.calories },
            protein: protein + entries.reduce(0) { $0 + $1.protein },
            carbs: carbs + entries.reduce(0) { $0 + $1.carbs },
            fat: fat + entries.reduce(0) { $0 + $1.fat },
            fiber: fiber + entries.reduce(0) { $0 + $1.fiber },
            calorieGoal: calorieGoal,
            proteinGoal: proteinGoal,
            carbGoal: carbGoal,
            fatGoal: fatGoal,
            fiberGoal: fiberGoal,
            meals: mealCalories
                .map { WidgetSnapshot.Meal(mealType: $0.key, calories: $0.value) }
                .sorted { WidgetSnapshotWriter.mealPrecedes($0.mealType, $1.mealType) },
            latestWeightKg: latestWeightKg,
            latestWeightDate: latestWeightDate,
            favorites: favorites,
            generatedAt: now,
            fromServer: fromServer
        )
    }

    /// The snapshot after a quick-add from a widget. In Synced mode the widgets
    /// may already count entries the server has and this device's store does
    /// not (logged on the web or on another device), so the entry is added to
    /// the day's snapshot: rebuilt from the store, the totals would drop.
    static func afterQuickAdd(
        _ entry: WidgetLocalEntry,
        day: String,
        current: WidgetSnapshot?,
        isLocal: Bool,
        at now: Date,
        rebuild: () -> WidgetSnapshot
    ) -> WidgetSnapshot {
        guard !isLocal, let current, current.date == day else { return rebuild() }
        var updated = current.adding([entry], at: now)
        updated.fromServer = nil
        return updated
    }
}

/// How often a widget timeline asks for the next one on its own. With
/// WidgetKit pushes registered the server announces every change made
/// elsewhere, so the poll only catches a push that never arrived; without them
/// it is the only way such a change reaches the widgets. WidgetKit gives a
/// widget a budget of reloads a day, pushes included, and the poll spends it
/// too: every 30 minutes is 48 a day, every 2 hours 12.
enum WidgetTimelinePolicy {
    static let pollInterval: TimeInterval = 30 * 60
    static let pushedPollInterval: TimeInterval = 2 * 60 * 60

    static func refreshInterval(serverPushes: Bool) -> TimeInterval {
        serverPushes ? pushedPollInterval : pollInterval
    }
}

/// Brings the widget snapshot up to date from the server when WidgetKit asks
/// the extension for a timeline: after a WidgetKit push (a change made on the
/// web, another device or an assistant), on the timeline's own refresh, and
/// after the app reloads the widgets. Without this the extension only ever
/// drew what the app last wrote, which could be weeks old.
///
/// It never runs in Local mode, without the credential the app mints, right
/// after the app wrote a snapshot, or while the app has just queued changes
/// for the server (the server's totals would drop them until the queue
/// drained). Entries queued longer than that are added to the server's totals
/// instead, so a queue the app has not sent does not hold the widgets back.
/// It writes the snapshot without reloading the widgets: the timeline being
/// built reads it next.
@MainActor
final class WidgetServerRefresher {
    enum Outcome: Equatable, Sendable {
        case updated
        case skipped(SkipReason)
        case failed
    }

    enum SkipReason: Equatable, Sendable {
        case localMode
        case noCredential
        case fresh
        case pendingChanges
        /// Offline, throttled, a server error or a forced update: the widgets
        /// keep the snapshot they have and the next reload asks again.
        case unreachable
        /// The server refused the credential; it is deleted and the app mints
        /// a new one on its next start.
        case credentialRejected
        /// The timeline went out with the snapshot it had; the refresh goes on
        /// and reloads the widgets once it has the server's day.
        case timedOut
    }

    struct Dependencies {
        var isLocal: @MainActor () -> Bool
        var credentials: WidgetCredentialStorage
        var loadSnapshot: @MainActor () -> WidgetSnapshot?
        var saveSnapshot: @MainActor (WidgetSnapshot) -> Void
        /// The day's local changes, and whether any was queued after the date.
        var localChanges: @MainActor (_ day: String, _ queuedAfter: Date) throws -> WidgetLocalChanges
        var session: URLSession
        var now: @MainActor () -> Date
        var report: @MainActor (String, Error) -> Void
        var reloadWidgets: @MainActor () -> Void
        var sleep: @Sendable (Duration) async -> Void
    }

    static let shared = WidgetServerRefresher(dependencies: liveDependencies())

    /// A snapshot the app wrote this recently is current: it writes one after
    /// every save. A snapshot this refresher wrote does not count, since a push
    /// may announce a change made after it.
    nonisolated static let freshFor: TimeInterval = 30
    /// Widget kinds that reload one after another share the last fetch.
    nonisolated static let refetchAfter: TimeInterval = 5
    /// Changes queued this recently are probably being sent by the app.
    nonisolated static let pendingHold: TimeInterval = 10 * 60
    /// How long a timeline waits for the server. WidgetKit gives the extension
    /// little time to answer, so the timeline goes out with the snapshot it
    /// has after this, and the refresh reloads the widgets when it finishes.
    nonisolated static let timelineDeadline: Duration = .seconds(6)

    private let dependencies: Dependencies
    private var inFlight: Task<Outcome, Never>?
    private var lastUpdated: Date?

    init(dependencies: Dependencies) {
        self.dependencies = dependencies
    }

    /// `refreshIfNeeded()` for a timeline: returns after `deadline` at the
    /// latest. A refresh that finishes later and has the server's day reloads
    /// the widgets, whose next timeline then finds that day fresh.
    @discardableResult
    func refreshIfNeeded(within deadline: Duration) async -> Outcome {
        let sleep = dependencies.sleep
        return await withCheckedContinuation { continuation in
            let race = WidgetRefreshRace(continuation)
            let timer = Task {
                await sleep(deadline)
                if !Task.isCancelled {
                    race.finish(.skipped(.timedOut))
                }
            }
            Task { @MainActor in
                let outcome = await self.refreshIfNeeded()
                let inTime = race.finish(outcome)
                timer.cancel()
                if !inTime, outcome == .updated {
                    self.dependencies.reloadWidgets()
                }
            }
        }
    }

    /// Single flight: a push reloads every widget kind at once, and parallel
    /// refreshes would rotate the same refresh token against each other.
    @discardableResult
    func refreshIfNeeded() async -> Outcome {
        if let inFlight {
            return await inFlight.value
        }
        let task = Task { await run() }
        inFlight = task
        let outcome = await task.value
        inFlight = nil
        return outcome
    }

    private func run() async -> Outcome {
        guard !dependencies.isLocal() else { return .skipped(.localMode) }
        let storage = dependencies.credentials
        guard let credential = await WidgetCredentialStorage.offMain({ storage.credential.load() }) else {
            return .skipped(.noCredential)
        }
        let now = dependencies.now()
        let day = WidgetSnapshotStore.isoDateString(from: now)
        if isFresh(dependencies.loadSnapshot(), day: day, now: now) {
            return .skipped(.fresh)
        }
        let local: WidgetLocalChanges
        do {
            local = try dependencies.localChanges(day, now.addingTimeInterval(-Self.pendingHold))
        } catch {
            dependencies.report("widget_refresh_pending", error)
            return .failed
        }
        if local.recentlyQueued {
            return .skipped(.pendingChanges)
        }

        do {
            switch try await fetchSummary(day: day, credential: credential) {
            case let .summary(summary):
                let updatedAt = dependencies.now()
                let merged = WidgetSnapshot.merging(
                    summary,
                    into: dependencies.loadSnapshot(),
                    adding: summary.date == day ? local.unsynced : [],
                    at: updatedAt
                )
                dependencies.saveSnapshot(merged)
                lastUpdated = updatedAt
                return .updated
            case let .skipped(reason):
                return .skipped(reason)
            }
        } catch is URLError {
            return .skipped(.unreachable)
        } catch {
            dependencies.report("widget_refresh", error)
            return .failed
        }
    }

    private func isFresh(_ snapshot: WidgetSnapshot?, day: String, now: Date) -> Bool {
        if let lastUpdated, abs(now.timeIntervalSince(lastUpdated)) < Self.refetchAfter {
            return true
        }
        guard let snapshot, snapshot.date == day, snapshot.fromServer != true else { return false }
        return abs(now.timeIntervalSince(snapshot.generatedAt)) < Self.freshFor
    }

    private enum Fetched {
        case summary(WidgetSummary)
        case skipped(SkipReason)
    }

    private func fetchSummary(day: String, credential: WidgetCredential) async throws -> Fetched {
        var current = credential
        var renewedOnce = false
        if current.accessTokenExpiresAt <= dependencies.now() {
            switch try await renew(current) {
            case let .renewed(renewed): current = renewed
            case let .stopped(reason): return .skipped(reason)
            }
            renewedOnce = true
        }
        var (data, status) = try await send(Self.summaryRequest(current, day: day))
        if status == 401, !renewedOnce {
            switch try await renew(current) {
            case let .renewed(renewed): current = renewed
            case let .stopped(reason): return .skipped(reason)
            }
            (data, status) = try await send(Self.summaryRequest(current, day: day))
        }
        switch status {
        case 200 ..< 300:
            return .summary(try JSONDecoder().decode(WidgetSummary.self, from: data))
        case 401:
            await deleteIfCurrent(current)
            return .skipped(.credentialRejected)
        case 426, 429, 500...:
            return .skipped(.unreachable)
        default:
            throw WidgetRefreshError.unexpectedStatus(endpoint: Self.summaryPath, status: status)
        }
    }

    private enum Renewal {
        case renewed(WidgetCredential)
        case stopped(SkipReason)
    }

    private func renew(_ credential: WidgetCredential) async throws -> Renewal {
        switch try await WidgetCredential.renew(credential, session: dependencies.session, now: dependencies.now()) {
        case let .renewed(renewed):
            let storage = dependencies.credentials
            await WidgetCredentialStorage.offMain {
                if storage.credential.load()?.refreshToken == credential.refreshToken {
                    storage.credential.save(renewed)
                }
            }
            return .renewed(renewed)
        case .rejected:
            await deleteIfCurrent(credential)
            return .stopped(.credentialRejected)
        case .unavailable:
            return .stopped(.unreachable)
        }
    }

    /// The app may have minted a new credential meanwhile; that one stays.
    private func deleteIfCurrent(_ credential: WidgetCredential) async {
        let storage = dependencies.credentials
        await WidgetCredentialStorage.offMain {
            if storage.credential.load()?.refreshToken == credential.refreshToken {
                storage.credential.save(nil)
            }
        }
    }

    private func send(_ request: URLRequest) async throws -> (Data, Int) {
        let (data, response) = try await dependencies.session.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw WidgetRefreshError.notHTTP }
        return (data, http.statusCode)
    }

    nonisolated static let summaryPath = "/api/widgets/summary"

    nonisolated static func summaryRequest(_ credential: WidgetCredential, day: String) throws -> URLRequest {
        let address = credential.baseURL + summaryPath
        guard var components = URLComponents(string: address) else { throw WidgetRefreshError.invalidURL(address) }
        components.queryItems = [URLQueryItem(name: "date", value: day)]
        guard let url = components.url else { throw WidgetRefreshError.invalidURL(address) }
        var request = URLRequest(url: url)
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.timeoutInterval = 15
        request.setValue("Bearer \(credential.accessToken)", forHTTPHeaderField: "Authorization")
        WidgetCredential.applyClientHeaders(to: &request)
        return request
    }

    static func liveDependencies() -> Dependencies {
        Dependencies(
            isLocal: { AppModeSnapshot.isLocal },
            credentials: .keychain,
            loadSnapshot: { WidgetSnapshotStore.load() },
            saveSnapshot: { WidgetSnapshotStore.save($0) },
            localChanges: { day, queuedAfter in
                let container = LocalStore.extensionContainer(cloudKitEnabled: AppModeSnapshot.isLocal) { error, context in
                    WidgetRefreshDiagnostics.record(
                        phase: context["phase"] as? String ?? "widget_refresh_container",
                        error: error
                    )
                }
                let context = ModelContext(container)
                var queued = FetchDescriptor<PendingSyncOperation>(
                    predicate: #Predicate { $0.failedAt == nil && $0.createdAt > queuedAfter }
                )
                queued.fetchLimit = 1
                let recentlyQueued = try context.fetchCount(queued) > 0
                let entries = try context.fetch(FetchDescriptor<LocalEntry>(predicate: #Predicate { $0.date == day }))
                let unsynced = entries
                    .filter { LocalStore.isTempId($0.id) }
                    .compactMap { $0.toEntry() }
                    .map(WidgetLocalEntry.init(entry:))
                return WidgetLocalChanges(recentlyQueued: recentlyQueued, unsynced: unsynced)
            },
            session: .shared,
            now: { Date() },
            report: { phase, error in WidgetRefreshDiagnostics.record(phase: phase, error: error) },
            reloadWidgets: { WidgetCenter.shared.reloadAllTimelines() },
            sleep: { duration in try? await Task.sleep(for: duration) }
        )
    }
}

/// The first of the refresh and the deadline answers the timeline.
private final class WidgetRefreshRace: @unchecked Sendable {
    private let lock = NSLock()
    private var continuation: CheckedContinuation<WidgetServerRefresher.Outcome, Never>?

    init(_ continuation: CheckedContinuation<WidgetServerRefresher.Outcome, Never>) {
        self.continuation = continuation
    }

    /// Whether this call answered.
    @discardableResult
    func finish(_ outcome: WidgetServerRefresher.Outcome) -> Bool {
        let pending: CheckedContinuation<WidgetServerRefresher.Outcome, Never>? = lock.withLock {
            let pending = continuation
            continuation = nil
            return pending
        }
        pending?.resume(returning: outcome)
        return pending != nil
    }
}
