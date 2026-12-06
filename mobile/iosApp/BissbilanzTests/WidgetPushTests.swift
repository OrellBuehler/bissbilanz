@testable import Bissbilanz
import Foundation
import Testing

private final class MemoryWidgetCredentials: @unchecked Sendable {
    private let lock = NSLock()
    private var value: WidgetCredential?

    init(_ value: WidgetCredential? = nil) {
        self.value = value
    }

    var current: WidgetCredential? {
        get {
            lock.lock()
            defer { lock.unlock() }
            return value
        }
        set {
            lock.lock()
            defer { lock.unlock() }
            value = newValue
        }
    }

    var storage: WidgetCredentialStorage {
        WidgetCredentialStorage(
            load: { self.current },
            save: { self.current = $0 },
            delete: { self.current = nil }
        )
    }
}

private final class WidgetTestTokens: @unchecked Sendable {
    private let lock = NSLock()
    private var values: [String: String] = [AuthManager.accessTokenKey: "app-access"]

    var storage: AuthTokenStorage {
        AuthTokenStorage(
            load: { key in
                self.lock.lock()
                defer { self.lock.unlock() }
                return self.values[key]
            },
            save: { key, value in
                self.lock.lock()
                defer { self.lock.unlock() }
                self.values[key] = value
            },
            delete: { key in
                self.lock.lock()
                defer { self.lock.unlock() }
                self.values[key] = nil
            }
        )
    }
}

private enum WidgetStub {
    static let start = Date(timeIntervalSince1970: 1_800_000_000)

    static func session() -> URLSession {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubURLProtocol.self]
        return URLSession(configuration: configuration)
    }

    static func baseURL() -> String {
        "https://stub-widget-\(UUID().uuidString.lowercased()).local"
    }

    static func tokens(access: String = "new-access", refresh: String = "new-refresh") -> String {
        #"{"access_token":"\#(access)","refresh_token":"\#(refresh)","token_type":"Bearer","expires_in":3600}"#
    }

    static func summary(day: String, goals: Bool = true) -> String {
        let goalsJSON = goals
            ? #"{"calorieGoal":2300,"proteinGoal":140,"carbGoal":250,"fatGoal":70,"fiberGoal":30}"#
            : "null"
        return """
        {"date":"\(day)","totals":{"calories":1200,"protein":80,"carbs":150,"fat":40,"fiber":20},\
        "goals":\(goalsJSON),"meals":[{"mealType":"Dinner","calories":500},{"mealType":"Breakfast","calories":700}],\
        "latestWeight":{"weightKg":71.5,"entryDate":"2027-01-14"}}
        """
    }

    static func json(_ data: Data) -> [String: Any] {
        (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
    }
}

private func snapshot(
    day: String,
    generatedAt: Date,
    localeCode: String = "de",
    calorieGoal: Double = 2000,
    favorites: [WidgetSnapshot.FavoriteFood] = [WidgetSnapshot.FavoriteFood(id: "f1", name: "Oats", calories: 350)]
) -> WidgetSnapshot {
    WidgetSnapshot(
        date: day,
        localeCode: localeCode,
        calories: 10,
        protein: 1,
        carbs: 1,
        fat: 1,
        fiber: 1,
        calorieGoal: calorieGoal,
        proteinGoal: 100,
        carbGoal: 200,
        fatGoal: 60,
        fiberGoal: 25,
        meals: [WidgetSnapshot.Meal(mealType: "Lunch", calories: 10)],
        latestWeightKg: 80,
        latestWeightDate: "2027-01-01",
        favorites: favorites,
        generatedAt: generatedAt
    )
}

@Suite("Widget snapshot from the server summary")
struct WidgetSummaryMergeTests {
    private func summary(goals: WidgetSummary.Goals?) -> WidgetSummary {
        WidgetSummary(
            date: "2027-01-15",
            totals: WidgetSummary.Totals(calories: 1200, protein: 80, carbs: 150, fat: 40, fiber: 20),
            goals: goals,
            meals: [
                WidgetSummary.Meal(mealType: "Dinner", calories: 500),
                WidgetSummary.Meal(mealType: "Breakfast", calories: 700),
            ],
            latestWeight: WidgetSummary.Weight(weightKg: 71.5, entryDate: "2027-01-14")
        )
    }

    @Test("The server's figures replace the day, the app's language and favorites stay")
    func takesTheServerFigures() {
        let previous = snapshot(day: "2027-01-14", generatedAt: WidgetStub.start)
        let goals = WidgetSummary.Goals(calorieGoal: 2300, proteinGoal: 140, carbGoal: 250, fatGoal: 70, fiberGoal: 30)
        let now = WidgetStub.start.addingTimeInterval(600)

        let merged = WidgetSnapshot.merging(summary(goals: goals), into: previous, at: now)

        #expect(merged.date == "2027-01-15")
        #expect(merged.calories == 1200)
        #expect(merged.fiber == 20)
        #expect(merged.calorieGoal == 2300)
        #expect(merged.fiberGoal == 30)
        #expect(merged.meals.map(\.mealType) == ["Breakfast", "Dinner"])
        #expect(merged.latestWeightKg == 71.5)
        #expect(merged.latestWeightDate == "2027-01-14")
        #expect(merged.localeCode == "de")
        #expect(merged.favorites == previous.favorites)
        #expect(merged.generatedAt == now)
    }

    @Test("Goals the server has none of stay as the app wrote them")
    func keepsGoalsWithoutServerGoals() {
        let previous = snapshot(day: "2027-01-15", generatedAt: WidgetStub.start, calorieGoal: 1900)

        let merged = WidgetSnapshot.merging(summary(goals: nil), into: previous, at: WidgetStub.start)

        #expect(merged.calorieGoal == 1900)
        #expect(merged.proteinGoal == 100)
    }

    @Test("Without an earlier snapshot the rest starts empty")
    func startsFromTheEmptySnapshot() {
        let merged = WidgetSnapshot.merging(summary(goals: nil), into: nil, at: WidgetStub.start)

        #expect(merged.calorieGoal == 0)
        #expect(merged.favorites.isEmpty)
        #expect(merged.localeCode == WidgetSnapshotStore.systemLocaleCode())
    }

    @Test("A renewed credential keeps its installation and is due a minute early")
    func renewsTheCredential() throws {
        let issued = WidgetStub.start
        let credential = WidgetCredential(
            baseURL: "https://example.test",
            installationId: "install",
            accessToken: "old",
            refreshToken: "old-refresh",
            accessTokenExpiresAt: issued,
            issuedAt: issued
        )
        let tokens = try JSONDecoder().decode(WidgetTokenResponse.self, from: Data(WidgetStub.tokens().utf8))
        let now = issued.addingTimeInterval(7200)

        let renewed = credential.renewed(with: tokens, now: now)

        #expect(renewed.accessToken == "new-access")
        #expect(renewed.refreshToken == "new-refresh")
        #expect(renewed.installationId == "install")
        #expect(renewed.issuedAt == issued)
        #expect(renewed.accessTokenExpiresAt == now.addingTimeInterval(3540))
    }

    @Test("Push tokens are registered as lowercase hex")
    func hexEncodesTheToken() {
        #expect(WidgetPushTokenStore.hex(Data([0x0A, 0xFF, 0x00])) == "0aff00")
    }
}

@MainActor
private final class RefreshHarness {
    let baseURL = WidgetStub.baseURL()
    let credentials: MemoryWidgetCredentials
    var isLocal = false
    var pending = false
    var pendingError: Error?
    var stored: WidgetSnapshot?
    var saved: [WidgetSnapshot] = []
    var reports: [String] = []
    var now = WidgetStub.start
    private(set) var refresher: WidgetServerRefresher!

    init(credential: Bool = true, expiresIn: TimeInterval = 1800) {
        credentials = MemoryWidgetCredentials()
        if credential {
            credentials.current = WidgetCredential(
                baseURL: baseURL,
                installationId: "install",
                accessToken: "widget-access",
                refreshToken: "widget-refresh",
                accessTokenExpiresAt: WidgetStub.start.addingTimeInterval(expiresIn),
                issuedAt: WidgetStub.start
            )
        }
        refresher = WidgetServerRefresher(dependencies: WidgetServerRefresher.Dependencies(
            isLocal: { self.isLocal },
            credentials: credentials.storage,
            loadSnapshot: { self.stored },
            saveSnapshot: { snapshot in
                self.saved.append(snapshot)
                self.stored = snapshot
            },
            hasPendingChanges: {
                if let error = self.pendingError { throw error }
                return self.pending
            },
            session: WidgetStub.session(),
            now: { self.now },
            report: { phase, _ in self.reports.append(phase) }
        ))
    }

    var day: String {
        WidgetSnapshotStore.isoDateString(from: now)
    }

    var summaryURL: String {
        baseURL + WidgetServerRefresher.summaryPath
    }

    var tokenURL: String {
        baseURL + WidgetServerRefresher.renewalPath
    }

    var requests: [String] {
        StubURLProtocol.recordedRequests(baseURL: baseURL)
    }
}

@Suite("Widget server refresh")
@MainActor
struct WidgetServerRefreshTests {
    @Test("Fetches the device's day with the widget credential and stores the snapshot")
    func fetchesAndStores() async {
        let harness = RefreshHarness()
        harness.stored = snapshot(day: harness.day, generatedAt: WidgetStub.start.addingTimeInterval(-3600))
        StubURLProtocol.stub("GET", harness.summaryURL, json: WidgetStub.summary(day: harness.day))

        let outcome = await harness.refresher.refreshIfNeeded()

        #expect(outcome == .updated)
        #expect(harness.saved.count == 1)
        #expect(harness.stored?.calories == 1200)
        #expect(harness.stored?.localeCode == "de")
        #expect(StubURLProtocol.recordedQueries("GET", harness.summaryURL) == ["date=\(harness.day)"])
        let headers = StubURLProtocol.recordedHeaders("GET", harness.summaryURL).first ?? [:]
        #expect(headers["Authorization"] == "Bearer widget-access")
        #expect(headers["X-Client-Platform"] == "ios")
        #expect(harness.reports.isEmpty)
    }

    @Test("Nothing is fetched in Local mode")
    func skipsLocalMode() async {
        let harness = RefreshHarness()
        harness.isLocal = true

        #expect(await harness.refresher.refreshIfNeeded() == .skipped(.localMode))
        #expect(harness.requests.isEmpty)
    }

    @Test("Nothing is fetched before the app has minted a credential")
    func skipsWithoutCredential() async {
        let harness = RefreshHarness(credential: false)

        #expect(await harness.refresher.refreshIfNeeded() == .skipped(.noCredential))
        #expect(harness.requests.isEmpty)
    }

    @Test("A snapshot the app has just written is not fetched again")
    func skipsFreshSnapshot() async {
        let harness = RefreshHarness()
        harness.stored = snapshot(day: harness.day, generatedAt: WidgetStub.start.addingTimeInterval(-10))

        #expect(await harness.refresher.refreshIfNeeded() == .skipped(.fresh))
        #expect(harness.requests.isEmpty)
    }

    @Test("Changes still queued for the server keep the app's snapshot")
    func skipsPendingChanges() async {
        let harness = RefreshHarness()
        harness.pending = true

        #expect(await harness.refresher.refreshIfNeeded() == .skipped(.pendingChanges))
        #expect(harness.requests.isEmpty)
    }

    @Test("An unreadable sync queue is reported and nothing is fetched")
    func reportsQueueFailure() async {
        let harness = RefreshHarness()
        harness.pendingError = URLError(.unknown)

        #expect(await harness.refresher.refreshIfNeeded() == .failed)
        #expect(harness.reports == ["widget_refresh_pending"])
        #expect(harness.requests.isEmpty)
    }

    @Test("A rejected access token is renewed once and the request repeated")
    func renewsOnUnauthorized() async {
        let harness = RefreshHarness()
        StubURLProtocol.stubSequence("GET", harness.summaryURL, [
            (status: 401, json: #"{"error":"unauthorized"}"#, headers: [:]),
            (status: 200, json: WidgetStub.summary(day: harness.day), headers: [:]),
        ])
        StubURLProtocol.stub("POST", harness.tokenURL, json: WidgetStub.tokens())

        let outcome = await harness.refresher.refreshIfNeeded()

        #expect(outcome == .updated)
        #expect(harness.credentials.current?.accessToken == "new-access")
        #expect(harness.credentials.current?.refreshToken == "new-refresh")
        let body = WidgetStub.json(StubURLProtocol.recordedBodies("POST", harness.tokenURL).first ?? Data())
        #expect(body["refresh_token"] as? String == "widget-refresh")
        let headers = StubURLProtocol.recordedHeaders("GET", harness.summaryURL)
        #expect(headers.map { $0["Authorization"] } == ["Bearer widget-access", "Bearer new-access"])
    }

    @Test("An expired access token is renewed before the request")
    func renewsExpiredToken() async {
        let harness = RefreshHarness(expiresIn: -1)
        StubURLProtocol.stub("POST", harness.tokenURL, json: WidgetStub.tokens())
        StubURLProtocol.stub("GET", harness.summaryURL, json: WidgetStub.summary(day: harness.day))

        #expect(await harness.refresher.refreshIfNeeded() == .updated)
        #expect(harness.requests == ["POST /api/auth/mobile/token", "GET /api/widgets/summary"])
    }

    @Test("A refused refresh token deletes the credential")
    func deletesRejectedCredential() async {
        let harness = RefreshHarness()
        StubURLProtocol.stub("GET", harness.summaryURL, status: 401)
        StubURLProtocol.stub("POST", harness.tokenURL, status: 401)

        #expect(await harness.refresher.refreshIfNeeded() == .skipped(.credentialRejected))
        #expect(harness.credentials.current == nil)
        #expect(harness.saved.isEmpty)
    }

    @Test("Offline, the widgets keep their snapshot and nothing is reported")
    func staysQuietOffline() async {
        let harness = RefreshHarness()
        StubURLProtocol.stubError("GET", harness.summaryURL, code: .notConnectedToInternet)

        #expect(await harness.refresher.refreshIfNeeded() == .skipped(.unreachable))
        #expect(harness.reports.isEmpty)
        #expect(harness.saved.isEmpty)
    }

    @Test("A server error is left to the next reload")
    func waitsOutServerErrors() async {
        let harness = RefreshHarness()
        StubURLProtocol.stub("GET", harness.summaryURL, status: 503)

        #expect(await harness.refresher.refreshIfNeeded() == .skipped(.unreachable))
        #expect(harness.reports.isEmpty)
    }

    @Test("An unexpected answer is reported")
    func reportsUnexpectedStatus() async {
        let harness = RefreshHarness()
        StubURLProtocol.stub("GET", harness.summaryURL, status: 400)

        #expect(await harness.refresher.refreshIfNeeded() == .failed)
        #expect(harness.reports == ["widget_refresh"])
    }

    @Test("Widget kinds reloading together share one request")
    func sharesOneRequest() async {
        let harness = RefreshHarness()
        StubURLProtocol.stub("GET", harness.summaryURL, json: WidgetStub.summary(day: harness.day), delayMs: 200)
        let refresher = harness.refresher!

        async let first = refresher.refreshIfNeeded()
        async let second = refresher.refreshIfNeeded()
        let outcomes = await [first, second]

        #expect(outcomes == [.updated, .updated])
        #expect(harness.requests == ["GET /api/widgets/summary"])
    }
}

@MainActor
private final class RegistrarHarness {
    let baseURL: String
    let installationId = UUID().uuidString.lowercased()
    let defaults: UserDefaults
    let credentials = MemoryWidgetCredentials()
    let auth: AuthManager
    let appMode: AppModeManager
    var pushToken: String? = "ab12cd34ab12cd34ab12cd34ab12cd34"
    var now = WidgetStub.start
    private(set) var registrar: WidgetPushRegistrar!

    init(mode: AppMode = .synced, enabled: Bool = true) {
        let baseURL = WidgetStub.baseURL()
        let defaults = UserDefaults(suiteName: "widget-push-\(UUID().uuidString)")!
        let session = WidgetStub.session()
        let auth = AuthManager(baseURL: baseURL, session: session, tokenStorage: WidgetTestTokens().storage)
        let api = BissbilanzAPI(baseURL: baseURL, authManager: auth, session: session)
        let appMode = AppModeManager(defaults: defaults)
        self.baseURL = baseURL
        self.defaults = defaults
        self.auth = auth
        self.appMode = appMode
        appMode.setMode(mode)
        defaults.set(installationId, forKey: WidgetPushRegistrar.installationIdKey)
        registrar = WidgetPushRegistrar(
            api: api,
            authManager: auth,
            appMode: appMode,
            credentials: credentials.storage,
            defaults: defaults,
            session: session,
            pushToken: { self.pushToken },
            bundleId: "com.example.app",
            enabled: enabled,
            now: { self.now }
        )
        StubURLProtocol.stub("POST", mintURL, json: WidgetStub.tokens(access: "widget-access", refresh: "widget-refresh"))
        StubURLProtocol.stub(
            "PUT",
            installationURL,
            json: #"{"installationId":"\#(installationId)","hasPushToken":true,"pushEnabled":true}"#
        )
        StubURLProtocol.stub("DELETE", installationURL, status: 204)
    }

    var installationURL: String {
        "\(baseURL)/api/widgets/installations/\(installationId)"
    }

    var mintURL: String {
        "\(installationURL)/token"
    }

    var requests: [String] {
        StubURLProtocol.recordedRequests(baseURL: baseURL)
    }

    var putBodies: [[String: Any]] {
        StubURLProtocol.recordedBodies("PUT", installationURL).map(WidgetStub.json)
    }
}

@Suite("Widget push registration")
@MainActor
struct WidgetPushRegistrarTests {
    @Test("Mints the widget credential, then registers the push token")
    func mintsAndRegisters() async {
        let harness = RegistrarHarness()

        await harness.registrar.sync()

        let path = "/api/widgets/installations/\(harness.installationId)"
        #expect(harness.requests == ["POST \(path)/token", "PUT \(path)"])
        #expect(harness.credentials.current?.accessToken == "widget-access")
        #expect(harness.credentials.current?.installationId == harness.installationId)
        #expect(harness.credentials.current?.baseURL == harness.baseURL)
        let body = harness.putBodies.first ?? [:]
        #expect(body["pushToken"] as? String == "ab12cd34ab12cd34ab12cd34ab12cd34")
        #expect(body["environment"] as? String == WidgetPushRegistrar.environment)
        #expect(body["bundleId"] as? String == "com.example.app")
        let headers = StubURLProtocol.recordedHeaders("POST", harness.mintURL).first ?? [:]
        #expect(headers["Authorization"] == "Bearer app-access")
    }

    @Test("Registers again only for a new token or after a day")
    func registersOnChange() async {
        let harness = RegistrarHarness()
        await harness.registrar.sync()

        harness.now = WidgetStub.start.addingTimeInterval(3600)
        await harness.registrar.sync()
        #expect(harness.putBodies.count == 1)

        harness.pushToken = "ffffffffffffffffffffffffffffffff"
        await harness.registrar.sync()
        #expect(harness.putBodies.count == 2)
        #expect(harness.putBodies.last?["pushToken"] as? String == "ffffffffffffffffffffffffffffffff")

        harness.now = WidgetStub.start.addingTimeInterval(2 * 24 * 3600)
        await harness.registrar.sync()
        #expect(harness.putBodies.count == 3)
        #expect(StubURLProtocol.recordedBodies("POST", harness.mintURL).count == 1)
    }

    @Test("A device without a push token says so")
    func registersMissingToken() async {
        let harness = RegistrarHarness()
        harness.pushToken = nil

        await harness.registrar.sync()

        #expect(harness.putBodies.first?["pushToken"] is NSNull)
    }

    @Test("A credential for another installation or a month old is replaced")
    func remintsStaleCredential() async {
        let harness = RegistrarHarness()
        await harness.registrar.sync()

        harness.now = WidgetStub.start.addingTimeInterval(WidgetPushRegistrar.remintAfter + 1)
        await harness.registrar.sync()

        #expect(StubURLProtocol.recordedBodies("POST", harness.mintURL).count == 2)
        #expect(harness.credentials.current?.issuedAt == harness.now)
    }

    @Test("Local mode, a signed-out app and test runs register nothing")
    func staysOffWithoutAccount() async {
        let local = RegistrarHarness(mode: .local)
        await local.registrar.sync()
        #expect(local.requests.isEmpty)

        let disabled = RegistrarHarness(enabled: false)
        await disabled.registrar.sync()
        await disabled.registrar.signedOut(accessToken: "app-access").value
        #expect(disabled.requests.isEmpty)

        let signedOut = RegistrarHarness()
        signedOut.auth.logout()
        await signedOut.registrar.sync()
        #expect(signedOut.requests.isEmpty)
    }

    @Test("Signing out removes the installation with the outgoing token and forgets the credential")
    func removesOnSignOut() async {
        let harness = RegistrarHarness()
        await harness.registrar.sync()

        await harness.registrar.signedOut(accessToken: "app-access").value

        #expect(harness.requests.last == "DELETE /api/widgets/installations/\(harness.installationId)")
        let headers = StubURLProtocol.recordedHeaders("DELETE", harness.installationURL).first ?? [:]
        #expect(headers["Authorization"] == "Bearer app-access")
        #expect(harness.credentials.current == nil)
        #expect(harness.defaults.object(forKey: WidgetPushRegistrar.registeredAtKey) == nil)
    }

    @Test("Logout hands the outgoing access token to the sign-out hook first")
    func logoutCallsTheHook() {
        let harness = RegistrarHarness()
        var seen: [String?] = []
        harness.auth.onSignOut = { seen.append($0) }

        harness.auth.logout()

        #expect(seen == ["app-access"])
        #expect(harness.auth.accessToken == nil)
    }
}
