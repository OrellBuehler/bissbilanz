import Foundation
import SwiftData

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

extension WidgetSnapshot {
    /// The server's figures for the day. What the server does not send (the
    /// app's language, the favorites, goals while the server has none) stays
    /// as the previous snapshot had it.
    static func merging(_ summary: WidgetSummary, into previous: WidgetSnapshot?, at now: Date) -> WidgetSnapshot {
        let base = previous ?? .empty(on: now, day: summary.date)
        let goals = summary.goals
        return WidgetSnapshot(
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
            generatedAt: now
        )
    }
}

/// Brings the widget snapshot up to date from the server when WidgetKit asks
/// the extension for a timeline: after a WidgetKit push (a change made on the
/// web, another device or an assistant), on the timeline's own 30-minute
/// refresh, and after the app reloads the widgets. Without this the extension
/// only ever drew what the app last wrote, which could be weeks old.
///
/// It never runs in Local mode, without the credential the app mints, right
/// after the app wrote a snapshot, or while the app still has changes queued
/// for the server (the server's totals would drop them from the widgets until
/// the queue drained). It writes the snapshot without reloading the widgets:
/// the timeline being built reads it next.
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
    }

    struct Dependencies {
        var isLocal: @MainActor () -> Bool
        var credentials: WidgetCredentialStorage
        var loadSnapshot: @MainActor () -> WidgetSnapshot?
        var saveSnapshot: @MainActor (WidgetSnapshot) -> Void
        var hasPendingChanges: @MainActor () throws -> Bool
        var session: URLSession
        var now: @MainActor () -> Date
        var report: @MainActor (String, Error) -> Void
    }

    static let shared = WidgetServerRefresher(dependencies: liveDependencies())

    /// A snapshot this young was just written, by the app after a save or by
    /// this refresher for another widget kind reloading at the same time.
    nonisolated static let freshFor: TimeInterval = 30

    private let dependencies: Dependencies
    private var inFlight: Task<Outcome, Never>?

    init(dependencies: Dependencies) {
        self.dependencies = dependencies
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
        guard let credential = await WidgetCredentialStorage.offMain({ storage.load() }) else { return .skipped(.noCredential) }
        let now = dependencies.now()
        let day = WidgetSnapshotStore.isoDateString(from: now)
        if let previous = dependencies.loadSnapshot(), previous.date == day,
           abs(now.timeIntervalSince(previous.generatedAt)) < Self.freshFor
        {
            return .skipped(.fresh)
        }
        do {
            if try dependencies.hasPendingChanges() {
                return .skipped(.pendingChanges)
            }
        } catch {
            dependencies.report("widget_refresh_pending", error)
            return .failed
        }

        do {
            switch try await fetchSummary(day: day, credential: credential) {
            case let .summary(summary):
                let merged = WidgetSnapshot.merging(summary, into: dependencies.loadSnapshot(), at: dependencies.now())
                dependencies.saveSnapshot(merged)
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
        let (data, status) = try await send(Self.renewalRequest(credential))
        switch status {
        case 200 ..< 300:
            let tokens = try JSONDecoder().decode(WidgetTokenResponse.self, from: data)
            let renewed = credential.renewed(with: tokens, now: dependencies.now())
            let storage = dependencies.credentials
            await WidgetCredentialStorage.offMain {
                if storage.load()?.refreshToken == credential.refreshToken {
                    storage.save(renewed)
                }
            }
            return .renewed(renewed)
        case 400, 401, 403:
            await deleteIfCurrent(credential)
            return .stopped(.credentialRejected)
        case 426, 429, 500...:
            return .stopped(.unreachable)
        default:
            throw WidgetRefreshError.unexpectedStatus(endpoint: Self.renewalPath, status: status)
        }
    }

    /// The app may have minted a new credential meanwhile; that one stays.
    private func deleteIfCurrent(_ credential: WidgetCredential) async {
        let storage = dependencies.credentials
        await WidgetCredentialStorage.offMain {
            if storage.load()?.refreshToken == credential.refreshToken {
                storage.delete()
            }
        }
    }

    private func send(_ request: URLRequest) async throws -> (Data, Int) {
        let (data, response) = try await dependencies.session.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw WidgetRefreshError.notHTTP }
        return (data, http.statusCode)
    }

    nonisolated static let summaryPath = "/api/widgets/summary"
    nonisolated static let renewalPath = "/api/auth/mobile/token"

    nonisolated static func summaryRequest(_ credential: WidgetCredential, day: String) throws -> URLRequest {
        let address = credential.baseURL + summaryPath
        guard var components = URLComponents(string: address) else { throw WidgetRefreshError.invalidURL(address) }
        components.queryItems = [URLQueryItem(name: "date", value: day)]
        guard let url = components.url else { throw WidgetRefreshError.invalidURL(address) }
        var request = URLRequest(url: url)
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.timeoutInterval = 15
        request.setValue("Bearer \(credential.accessToken)", forHTTPHeaderField: "Authorization")
        applyClientHeaders(to: &request)
        return request
    }

    nonisolated static func renewalRequest(_ credential: WidgetCredential) throws -> URLRequest {
        let address = credential.baseURL + renewalPath
        guard let url = URL(string: address) else { throw WidgetRefreshError.invalidURL(address) }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.timeoutInterval = 15
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(["refresh_token": credential.refreshToken])
        applyClientHeaders(to: &request)
        return request
    }

    /// The same headers `ClientVersionHeader` sets in the app, which the
    /// extension does not compile.
    private nonisolated static func applyClientHeaders(to request: inout URLRequest) {
        let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0.0.0"
        request.setValue("ios", forHTTPHeaderField: "X-Client-Platform")
        request.setValue(version, forHTTPHeaderField: "X-Client-Version")
    }

    static func liveDependencies() -> Dependencies {
        Dependencies(
            isLocal: { AppModeSnapshot.isLocal },
            credentials: .keychain,
            loadSnapshot: { WidgetSnapshotStore.load() },
            saveSnapshot: { WidgetSnapshotStore.save($0) },
            hasPendingChanges: {
                let container = LocalStore.extensionContainer(cloudKitEnabled: AppModeSnapshot.isLocal) { error, context in
                    QuickAddDiagnostics.record(phase: context["phase"] as? String ?? "widget_refresh_container", error: error)
                }
                let queued = FetchDescriptor<PendingSyncOperation>(predicate: #Predicate { $0.failedAt == nil })
                return try ModelContext(container).fetchCount(queued) > 0
            },
            session: .shared,
            now: { Date() },
            report: { phase, error in QuickAddDiagnostics.record(phase: phase, error: error) }
        )
    }
}
