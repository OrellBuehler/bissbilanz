@testable import Bissbilanz
import Foundation
import Testing

private final class ServerTestTokens: @unchecked Sendable {
    private let lock = NSLock()
    private var values: [String: String] = [:]

    init(access: String? = nil, refresh: String? = nil) {
        values[AuthManager.accessTokenKey] = access
        values[AuthManager.refreshTokenKey] = refresh
    }

    subscript(key: String) -> String? {
        get {
            lock.lock()
            defer { lock.unlock() }
            return values[key]
        }
        set {
            lock.lock()
            defer { lock.unlock() }
            values[key] = newValue
        }
    }

    var asStorage: AuthTokenStorage {
        AuthTokenStorage(
            load: { self[$0] },
            save: { self[$0] = $1 },
            delete: { self[$0] = nil }
        )
    }
}

private func serverTestDefaults() throws -> UserDefaults {
    let suite = "server-config-tests-\(UUID().uuidString)"
    let defaults = try #require(UserDefaults(suiteName: suite))
    defaults.removePersistentDomain(forName: suite)
    return defaults
}

private func serverStubSession() -> URLSession {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.protocolClasses = [StubURLProtocol.self]
    return URLSession(configuration: configuration)
}

private func serverStubBase() -> String {
    "https://stub-server-\(UUID().uuidString.lowercased()).local"
}

@Suite("Server configuration")
struct ServerConfigTests {
    @Test("The official server's address is pinned, without a trailing slash")
    func officialAddressIsPinned() {
        #expect(BissbilanzAPI.defaultBaseURL == "https://bissbilanz.orellbuehler.ch")
    }

    @Test("Nothing stored means the official server")
    func nothingStoredIsDefault() throws {
        let defaults = try serverTestDefaults()
        #expect(ServerConfig.baseURL(in: defaults) == "https://bissbilanz.orellbuehler.ch")
        #expect(!ServerConfig.isCustom(in: defaults))
    }

    @Test("A custom server is stored and read back")
    func customServerPersists() throws {
        let defaults = try serverTestDefaults()
        ServerConfig.set("https://food.example.com", in: defaults)
        #expect(ServerConfig.baseURL(in: defaults) == "https://food.example.com")
        #expect(ServerConfig.isCustom(in: defaults))
    }

    @Test("A stored value that is not a valid address falls back to the default")
    func invalidStoredValueFallsBack() throws {
        let defaults = try serverTestDefaults()
        defaults.set("not a url", forKey: ServerConfig.key)
        #expect(ServerConfig.baseURL(in: defaults) == BissbilanzAPI.defaultBaseURL)
        defaults.set("https://Food.Example.com/path", forKey: ServerConfig.key)
        #expect(ServerConfig.baseURL(in: defaults) == "https://food.example.com")
    }

    @Test("Going back to the default stores nothing")
    func defaultStoresNothing() throws {
        let defaults = try serverTestDefaults()
        ServerConfig.set("https://food.example.com", in: defaults)
        ServerConfig.set(nil, in: defaults)
        #expect(defaults.string(forKey: ServerConfig.key) == nil)
        #expect(!ServerConfig.isCustom(in: defaults))

        ServerConfig.set("https://food.example.com", in: defaults)
        ServerConfig.set(BissbilanzAPI.defaultBaseURL, in: defaults)
        #expect(defaults.string(forKey: ServerConfig.key) == nil)

        ServerConfig.set(BissbilanzAPI.defaultBaseURL, in: defaults)
        ServerConfig.set("", in: defaults)
        #expect(defaults.string(forKey: ServerConfig.key) == nil)
    }
}

@Suite("AuthManager and the server")
@MainActor
struct AuthManagerServerTests {
    @Test("An install that never chose a server talks to the official one")
    func defaultsToOfficial() throws {
        let defaults = try serverTestDefaults()
        let auth = AuthManager(tokenStorage: ServerTestTokens().asStorage, serverDefaults: defaults)
        let api = BissbilanzAPI(authManager: auth)

        #expect(auth.baseURL == "https://bissbilanz.orellbuehler.ch")
        #expect(api.baseURL == "https://bissbilanz.orellbuehler.ch")
        #expect(defaults.string(forKey: ServerConfig.key) == nil)
    }

    @Test("A stored server is used from launch on")
    func storedServerIsUsed() throws {
        let defaults = try serverTestDefaults()
        ServerConfig.set("https://food.example.com", in: defaults)
        let auth = AuthManager(tokenStorage: ServerTestTokens().asStorage, serverDefaults: defaults)
        let api = BissbilanzAPI(authManager: auth)

        #expect(api.baseURL == "https://food.example.com")
        let loginURL = auth.buildLoginURL()
        #expect(loginURL?.absoluteString.hasPrefix("https://food.example.com/api/auth/mobile/login?") == true)
    }

    @Test("Choosing a server changes the API and persists")
    func useServerChangesApi() throws {
        let defaults = try serverTestDefaults()
        let auth = AuthManager(tokenStorage: ServerTestTokens().asStorage, serverDefaults: defaults)
        let api = BissbilanzAPI(authManager: auth)

        #expect(auth.useServer("https://food.example.com"))
        #expect(api.baseURL == "https://food.example.com")
        #expect(ServerConfig.baseURL(in: defaults) == "https://food.example.com")

        #expect(auth.useServer(nil))
        #expect(api.baseURL == BissbilanzAPI.defaultBaseURL)
        #expect(defaults.string(forKey: ServerConfig.key) == nil)
    }

    @Test("The server cannot change while an access token is stored")
    func refusedWithAccessToken() throws {
        let defaults = try serverTestDefaults()
        let auth = AuthManager(tokenStorage: ServerTestTokens(access: "a").asStorage, serverDefaults: defaults)

        #expect(!auth.useServer("https://food.example.com"))
        #expect(auth.baseURL == BissbilanzAPI.defaultBaseURL)
        #expect(defaults.string(forKey: ServerConfig.key) == nil)
    }

    @Test("The server cannot change while only a refresh token is stored")
    func refusedWithRefreshToken() throws {
        let defaults = try serverTestDefaults()
        let auth = AuthManager(tokenStorage: ServerTestTokens(refresh: "r").asStorage, serverDefaults: defaults)

        #expect(!auth.useServer("https://food.example.com"))
        #expect(auth.baseURL == BissbilanzAPI.defaultBaseURL)
    }

    @Test("After signing out the server can change")
    func allowedAfterLogout() throws {
        let defaults = try serverTestDefaults()
        let auth = AuthManager(tokenStorage: ServerTestTokens(access: "a", refresh: "r").asStorage, serverDefaults: defaults)
        #expect(!auth.useServer("https://food.example.com"))

        auth.logout()

        #expect(auth.useServer("https://food.example.com"))
        #expect(auth.baseURL == "https://food.example.com")
    }

    @Test("Changing the server drops a sign-in that was under way")
    func useServerDropsPendingSignIn() async throws {
        let defaults = try serverTestDefaults()
        let oldBase = serverStubBase()
        let auth = AuthManager(
            baseURL: oldBase,
            session: serverStubSession(),
            tokenStorage: ServerTestTokens().asStorage,
            serverDefaults: defaults
        )
        let loginURL = try #require(auth.buildLoginURL())
        let state = try #require(
            URLComponents(url: loginURL, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "state" }?.value
        )

        #expect(auth.useServer("https://food.example.com"))
        let callback = try #require(URL(string: "bissbilanz://oauth/callback?code=abc&state=\(state)"))

        #expect(await auth.handleCallback(url: callback) == false)
        #expect(StubURLProtocol.recordedRequests(baseURL: oldBase).isEmpty)
    }
}

@Suite("Login providers")
@MainActor
struct LoginProvidersTests {
    private func decode(_ json: String) throws -> LoginProvidersResponse {
        try JSONDecoder().decode(LoginProvidersResponse.self, from: Data(json.utf8))
    }

    @Test("An older server without nativeProviders decodes as before")
    func withoutNativeProviders() throws {
        let response = try decode(#"{"providers":["infomaniak","google"]}"#)
        #expect(response.nativeProviders == nil)
        #expect(response.enabled == ["infomaniak", "google"])
    }

    @Test("Native Apple counts although the web flow is not set up")
    func nativeAppleCounts() throws {
        let response = try decode(#"{"providers":["google"],"nativeProviders":["apple"]}"#)
        #expect(response.enabled == ["google", "apple"])
        #expect(SignInPrompt.choose.showsApple(enabled: Set(response.enabled)))
    }

    @Test("Apple in both lists is listed once")
    func appleInBothLists() throws {
        let response = try decode(#"{"providers":["apple"],"nativeProviders":["apple"]}"#)
        #expect(response.enabled == ["apple"])
    }

    @Test("A native provider other than Apple adds no web button")
    func otherNativeProvidersAreIgnored() throws {
        let response = try decode(#"{"providers":[],"nativeProviders":["google"]}"#)
        #expect(response.enabled.isEmpty)
    }

    @Test("fetchLoginProviders returns the native providers too")
    func fetchIncludesNative() async {
        let base = serverStubBase()
        let auth = AuthManager(
            baseURL: base,
            session: serverStubSession(),
            tokenStorage: ServerTestTokens().asStorage
        )
        StubURLProtocol.stub("GET", "\(base)/api/auth/providers", json: #"{"providers":["infomaniak"],"nativeProviders":["apple"]}"#)

        #expect(await auth.fetchLoginProviders() == ["infomaniak", "apple"])
    }
}

@Suite("Sign-in refusals")
@MainActor
struct SignInRefusalTests {
    @MainActor
    private struct Harness {
        let base = serverStubBase()
        let auth: AuthManager

        init() {
            auth = AuthManager(
                baseURL: base,
                session: serverStubSession(),
                tokenStorage: ServerTestTokens().asStorage
            )
        }

        func startSignIn() throws -> String {
            let url = try #require(auth.buildLoginURL(provider: "google"))
            return try #require(
                URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "state" }?.value
            )
        }

        @discardableResult
        func receive(_ query: String) async throws -> Bool {
            let url = try #require(URL(string: "bissbilanz://oauth/callback?\(query)"))
            return await auth.handleCallback(url: url)
        }
    }

    @Test("A signup_closed callback shows the closed-server message and clears the pending sign-in")
    func signupClosedCallback() async throws {
        let harness = Harness()
        let state = try harness.startSignIn()

        let handled = try await harness.receive("error=signup_closed&state=\(state)")

        #expect(!handled)
        #expect(harness.auth.signInFailure == .signupClosed)
        #expect(harness.auth.authState == .unauthenticated)

        let again = try await harness.receive("code=abc&state=\(state)")
        #expect(!again)
        #expect(StubURLProtocol.recordedRequests(baseURL: harness.base).isEmpty)
    }

    @Test("Any other error on the callback behaves as it always did")
    func otherErrorCallback() async throws {
        let harness = Harness()
        let state = try harness.startSignIn()

        let handled = try await harness.receive("error=access_denied&state=\(state)")

        #expect(!handled)
        #expect(harness.auth.signInFailure == nil)
        #expect(StubURLProtocol.recordedRequests(baseURL: harness.base).isEmpty)
    }

    @Test("An error callback for a sign-in this app did not start is ignored")
    func foreignErrorCallbackIsIgnored() async throws {
        let harness = Harness()
        _ = try harness.startSignIn()

        _ = try await harness.receive("error=signup_closed&state=other")

        #expect(harness.auth.signInFailure == nil)
    }

    @Test("Starting a sign-in clears the last refusal")
    func startingClearsRefusal() async throws {
        let harness = Harness()
        let state = try harness.startSignIn()
        _ = try await harness.receive("error=signup_closed&state=\(state)")

        _ = try harness.startSignIn()

        #expect(harness.auth.signInFailure == nil)
    }

    @Test("The native Apple 403 signup_closed shows the closed-server message")
    func appleSignupClosed() async {
        let harness = Harness()
        StubURLProtocol.stub(
            "POST", "\(harness.base)/api/auth/mobile/apple", status: 403,
            json: #"{"error":"Sign-ups are closed","code":"signup_closed"}"#
        )

        let signedIn = await harness.auth.signInWithApple(identityToken: "token", nonce: "nonce", name: nil)

        #expect(!signedIn)
        #expect(harness.auth.signInFailure == .signupClosed)
    }

    @Test("Another 403 from the Apple route is not a closed server")
    func appleOtherForbidden() async {
        let harness = Harness()
        StubURLProtocol.stub("POST", "\(harness.base)/api/auth/mobile/apple", status: 403, json: #"{"error":"nope"}"#)

        let signedIn = await harness.auth.signInWithApple(identityToken: "token", nonce: "nonce", name: nil)

        #expect(!signedIn)
        #expect(harness.auth.signInFailure == nil)
    }
}

@Suite("Server check")
@MainActor
struct ServerCheckTests {
    private func stubHealth(_ base: String, status: Int = 200, json: String) {
        StubURLProtocol.stub("GET", "\(base)/api/health", status: status, json: json)
    }

    private func stubProviders(_ base: String, json: String) {
        StubURLProtocol.stub("GET", "\(base)/api/auth/providers", json: json)
    }

    @Test("A supported server with providers passes, native providers included")
    func supportedServerPasses() async {
        let base = serverStubBase()
        stubHealth(base, json: #"{"status":"ok","version":"v2.3.1"}"#)
        stubProviders(base, json: #"{"providers":[],"nativeProviders":["apple"]}"#)

        let result = await ServerCheck.run(baseURL: base, session: serverStubSession())

        #expect(result == .success(ServerCheckInfo(version: "v2.3.1", providers: ["apple"])))
    }

    @Test("A server older than the minimum names both versions")
    func tooOldServer() async {
        let base = serverStubBase()
        stubHealth(base, json: #"{"status":"ok","version":"2.2.0"}"#)
        stubProviders(base, json: #"{"providers":["google"]}"#)

        let result = await ServerCheck.run(baseURL: base, session: serverStubSession())

        #expect(result == .failure(.tooOld(found: "2.2.0", minimum: "2.3.0")))
    }

    @Test("A server that answers without a usable version is accepted")
    func unknownVersionIsAccepted() async {
        let base = serverStubBase()
        stubHealth(base, json: #"{"status":"ok","version":"dev"}"#)
        stubProviders(base, json: #"{"providers":["google"]}"#)

        let result = await ServerCheck.run(baseURL: base, session: serverStubSession())

        #expect(result == .success(ServerCheckInfo(version: "dev", providers: ["google"])))
    }

    @Test("A server without any sign-in method is refused")
    func noProviders() async {
        let base = serverStubBase()
        stubHealth(base, json: #"{"status":"ok","version":"2.3.0"}"#)
        stubProviders(base, json: #"{"providers":[]}"#)

        let result = await ServerCheck.run(baseURL: base, session: serverStubSession())

        #expect(result == .failure(.noProviders))
    }

    @Test("No answer, or a server error, is unreachable")
    func unreachable() async {
        let offline = serverStubBase()
        StubURLProtocol.stubError("GET", "\(offline)/api/health", code: .cannotConnectToHost)
        let degraded = serverStubBase()
        stubHealth(degraded, status: 503, json: #"{"status":"degraded"}"#)

        #expect(await ServerCheck.run(baseURL: offline, session: serverStubSession()) == .failure(.unreachable))
        #expect(await ServerCheck.run(baseURL: degraded, session: serverStubSession()) == .failure(.unreachable))
    }

    @Test("A redirect is refused, and a bad gateway is unreachable")
    func redirectsAndGateways() async {
        let moved = serverStubBase()
        stubHealth(moved, status: 301, json: "{}")
        let gateway = serverStubBase()
        stubHealth(gateway, status: 502, json: "{}")
        let timeout = serverStubBase()
        stubHealth(timeout, status: 504, json: "{}")

        #expect(await ServerCheck.run(baseURL: moved, session: serverStubSession()) == .failure(.redirects))
        #expect(await ServerCheck.run(baseURL: gateway, session: serverStubSession()) == .failure(.unreachable))
        #expect(await ServerCheck.run(baseURL: timeout, session: serverStubSession()) == .failure(.unreachable))
    }

    @Test("Something else than a Bissbilanz server is recognised")
    func notBissbilanz() async {
        let page = serverStubBase()
        stubHealth(page, json: "<html>hello</html>")
        let missing = serverStubBase()
        stubHealth(missing, status: 404, json: "{}")
        let other = serverStubBase()
        stubHealth(other, json: #"{"status":"fine"}"#)

        #expect(await ServerCheck.run(baseURL: page, session: serverStubSession()) == .failure(.notBissbilanz))
        #expect(await ServerCheck.run(baseURL: missing, session: serverStubSession()) == .failure(.notBissbilanz))
        #expect(await ServerCheck.run(baseURL: other, session: serverStubSession()) == .failure(.notBissbilanz))
    }
}

@Suite("Server version notice")
@MainActor
struct ServerVersionMonitorTests {
    @Test("The default server is never asked")
    func defaultServerMakesNoCall() async {
        let base = serverStubBase()
        let monitor = ServerVersionMonitor(session: serverStubSession(), defaultBaseURL: base)
        StubURLProtocol.stub("GET", "\(base)/api/health", json: #"{"status":"ok","version":"1.0.0"}"#)

        await monitor.check(baseURL: base)

        #expect(StubURLProtocol.recordedRequests(baseURL: base).isEmpty)
        #expect(!monitor.showsNotice)
    }

    @Test("An old custom server gets a notice that can be dismissed")
    func oldServerShowsNotice() async {
        let official = serverStubBase()
        let custom = serverStubBase()
        let monitor = ServerVersionMonitor(session: serverStubSession(), defaultBaseURL: official)
        StubURLProtocol.stub("GET", "\(custom)/api/health", json: #"{"status":"ok","version":"v2.2.9"}"#)

        await monitor.check(baseURL: custom)

        #expect(monitor.tooOld == ServerVersionMonitor.TooOld(found: "v2.2.9", minimum: "2.3.0"))
        #expect(monitor.showsNotice)
        #expect(StubURLProtocol.recordedRequests(baseURL: custom) == ["GET /api/health"])

        monitor.dismiss()
        #expect(!monitor.showsNotice)
    }

    @Test("A supported, unreachable or odd custom server shows nothing")
    func otherAnswersShowNothing() async {
        let official = serverStubBase()
        let monitor = ServerVersionMonitor(session: serverStubSession(), defaultBaseURL: official)

        let supported = serverStubBase()
        StubURLProtocol.stub("GET", "\(supported)/api/health", json: #"{"status":"ok","version":"2.3.0"}"#)
        await monitor.check(baseURL: supported)
        #expect(!monitor.showsNotice)

        let offline = serverStubBase()
        StubURLProtocol.stubError("GET", "\(offline)/api/health", code: .notConnectedToInternet)
        await monitor.check(baseURL: offline)
        #expect(!monitor.showsNotice)

        await monitor.check(baseURL: serverStubBase())
        #expect(!monitor.showsNotice)
    }

    @Test("Going back to the default server clears the notice")
    func backToDefaultClearsNotice() async {
        let official = serverStubBase()
        let custom = serverStubBase()
        let monitor = ServerVersionMonitor(session: serverStubSession(), defaultBaseURL: official)
        StubURLProtocol.stub("GET", "\(custom)/api/health", json: #"{"status":"ok","version":"1.0.0"}"#)
        await monitor.check(baseURL: custom)
        #expect(monitor.showsNotice)

        await monitor.check(baseURL: official)

        #expect(!monitor.showsNotice)
    }
}

@Suite("Moving to another server")
@MainActor
struct MoveServerStateTests {
    @Test("The server-scoped bookkeeping is forgotten, the rest of the defaults stay")
    func forgetsServerScopedState() throws {
        let defaults = try serverTestDefaults()
        defaults.set("checkpoint", forKey: FoodMirrorState.checkpointKey)
        defaults.set(Date(), forKey: FoodMirrorState.prunedAtKey)
        defaults.set(42, forKey: BulkUploadState.totalKey)
        defaults.set(true, forKey: BulkUploadState.pausedKey)
        defaults.set(Data([1]), forKey: PreferencesRepository.claudeCapabilityKey)
        defaults.set("kept", forKey: "unrelated")

        AccountDowngrader.forgetServerScopedState(in: defaults)

        #expect(defaults.object(forKey: FoodMirrorState.checkpointKey) == nil)
        #expect(defaults.object(forKey: FoodMirrorState.prunedAtKey) == nil)
        #expect(defaults.object(forKey: BulkUploadState.totalKey) == nil)
        #expect(defaults.object(forKey: BulkUploadState.pausedKey) == nil)
        #expect(defaults.object(forKey: PreferencesRepository.claudeCapabilityKey) == nil)
        #expect(defaults.string(forKey: "unrelated") == "kept")
    }

    @Test("The server the data came from is remembered by host and matched against the new one")
    func remembersTheSourceServer() throws {
        let defaults = try serverTestDefaults()
        #expect(!MovedFromServer.matches(baseURL: "https://food.example.com", in: defaults))

        MovedFromServer.remember("food.example.com", in: defaults)

        #expect(MovedFromServer.matches(baseURL: "https://food.example.com", in: defaults))
        #expect(!MovedFromServer.matches(baseURL: "https://other.example.com", in: defaults))

        MovedFromServer.forget(in: defaults)
        #expect(!MovedFromServer.matches(baseURL: "https://food.example.com", in: defaults))
    }
}
