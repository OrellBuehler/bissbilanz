import AuthenticationServices
import CryptoKit
import Foundation
import Observation
import Security

enum AuthState {
    case unauthenticated
    case authenticated
    /// Not published any more: every refresh attempt flipped the state through
    /// here and back, and observers (sync, bulk upload) re-ran on each flip,
    /// which fed a loop of request, 401, refresh, flip. Kept for routing.
    case refreshing
    /// Was signed in, but the server definitively rejected the refresh token.
    /// The user keeps the app (all data is local) and is prompted to sign in
    /// again — never kicked back to the login screen.
    case expired
}

/// Where the tokens live: the keychain in the app. Tests swap in memory,
/// because an unsigned test host cannot write to the keychain.
struct AuthTokenStorage: Sendable {
    let load: @Sendable (String) -> String?
    let save: @Sendable (String, String) -> Void
    let delete: @Sendable (String) -> Void

    static let keychain = AuthTokenStorage(
        load: { KeychainHelper.load(key: $0) },
        save: { KeychainHelper.save(key: $0, value: $1) },
        delete: { KeychainHelper.delete(key: $0) }
    )
}

/// Why the last sign-in attempt ended without tokens, when the server said so.
enum SignInFailure: Equatable {
    /// The server's allow-list of e-mail addresses refused a new account.
    case signupClosed

    static let signupClosedCode = "signup_closed"
}

/// How a native Sign in with Apple ended at the server.
enum AppleSignInOutcome: Equatable {
    case signedIn
    /// The account asks for a second factor: the server's page at this address asks
    /// for it and ends in the same callback as every web sign-in.
    case continuesOnWeb(URL)
    case failed

    static let secondFactorCode = "two_factor_required"
}

@MainActor
@Observable
final class AuthManager {
    var authState: AuthState = .unauthenticated

    /// The server every request goes to. Changes only through `useServer`,
    /// which refuses while tokens are stored.
    private(set) var baseURL: String
    private(set) var signInFailure: SignInFailure?
    @ObservationIgnored private let serverDefaults: UserDefaults
    private let session: URLSession
    private let tokenStorage: AuthTokenStorage
    private let now: () -> Date
    private var pendingState: String?
    private var pendingCodeVerifier: String?
    private var pendingProvider: String?
    /// In-flight refresh, shared by concurrent callers. Refresh tokens rotate
    /// on use, so two parallel refreshes would invalidate each other and kill
    /// the session.
    private var refreshTask: Task<Bool, Never>?
    /// While set and in the future, `refreshAccessToken` answers false without
    /// touching the network. A transient failure (429, 5xx, offline) otherwise
    /// let every queued request, retry and observer ask the token endpoint
    /// again at once, which is how one throttled device sent the server
    /// hundreds of refreshes a minute (BISSBILANZ-49).
    @ObservationIgnored private var refreshBlockedUntil: Date?
    @ObservationIgnored private var transientRefreshFailures = 0
    /// The refresh token the server definitively refused. Asking again with
    /// the same token cannot change the answer, so it is not sent twice.
    @ObservationIgnored private var rejectedRefreshToken: String?
    /// Shared with `BissbilanzAPI` — see `ClientVersionHeader`/`UpdateRequiredGate`.
    /// This type builds its own requests below (there is no `BissbilanzAPI`
    /// instance yet before sign-in) rather than routing through it.
    private let updateGate: UpdateRequiredGate

    nonisolated static let accessTokenKey = "bissbilanz_access_token"
    nonisolated static let refreshTokenKey = "bissbilanz_refresh_token"
    nonisolated static let providerKey = "bissbilanz_auth_provider"
    /// The self-hosted server the stored tokens were issued by. Never written
    /// for the official server, so an existing sign-in has none.
    nonisolated static let tokenServerKey = "bissbilanz_token_server"

    private static let refreshBackoffBase: TimeInterval = 2
    private static let refreshBackoffCap: TimeInterval = 60
    private static let maxRetryAfter: TimeInterval = 300

    var isAuthenticated: Bool {
        authState == .authenticated
    }

    init(
        baseURL: String? = nil,
        session: URLSession = .shared,
        updateGate: UpdateRequiredGate = UpdateRequiredGate(),
        tokenStorage: AuthTokenStorage = .keychain,
        now: @escaping () -> Date = { Date() },
        serverDefaults: UserDefaults = ServerConfig.appGroupDefaults
    ) {
        self.serverDefaults = serverDefaults
        self.baseURL = baseURL ?? AuthManager.launchBaseURL(tokenStorage: tokenStorage, serverDefaults: serverDefaults)
        self.session = session
        self.updateGate = updateGate
        self.tokenStorage = tokenStorage
        self.now = now
        if tokenStorage.load(Self.accessTokenKey) != nil {
            authState = .authenticated
        }
    }

    /// The server at launch. Tokens belong to the server that issued them, and the
    /// keychain outlives a reinstall while the App Group's stored address does not:
    /// a sign-in at a self-hosted server therefore names its server next to its
    /// tokens, and that address wins, so those tokens never go to another server.
    /// Without that name (every sign-in at the official server) the stored choice
    /// stands as it is.
    private static func launchBaseURL(tokenStorage: AuthTokenStorage, serverDefaults: UserDefaults) -> String {
        let configured = ServerConfig.baseURL(in: serverDefaults)
        let hasTokens = tokenStorage.load(accessTokenKey) != nil || tokenStorage.load(refreshTokenKey) != nil
        guard hasTokens,
              let stored = tokenStorage.load(tokenServerKey),
              case let .success(issuer) = ServerUrl.normalize(stored),
              issuer != configured
        else { return configured }
        ServerConfig.set(issuer, in: serverDefaults)
        return ServerConfig.baseURL(in: serverDefaults)
    }

    /// A proxy's 502 mid-deploy has no JSON body to decode (BISSBILANZ-4N): report the
    /// status the way the API layer does instead of a decoding error.
    private nonisolated static func requireSuccess(_ response: URLResponse, data: Data) throws {
        guard let http = response as? HTTPURLResponse, !(200 ..< 300).contains(http.statusCode) else { return }
        throw APIError.serverError(http.statusCode, String(data: data, encoding: .utf8))
    }

    /// Flags `updateGate` and returns true when `response` is a 426 — every
    /// call site here treats that the same as any other failure (return
    /// false/nil without touching `authState` the way a real auth rejection
    /// would), but the flag is what puts up the app-wide blocking screen.
    private func flagIfUpdateRequired(_ response: URLResponse, data: Data) -> Bool {
        guard let http = response as? HTTPURLResponse, http.statusCode == 426 else { return false }
        let minVersion = ClientVersionHeader.minVersion(from: http, data: data)
        ErrorReporter.addBreadcrumb("426 update required (auth)", category: "auth", data: ["min_version": minVersion])
        updateGate.flag(minVersion: minVersion)
        return true
    }

    /// In-memory copy of the keychain value. `SecItemCopyMatching` is a
    /// synchronous XPC call to securityd, and `accessToken` is read at least
    /// twice per request (once to sign it, once more on the 401 path) plus
    /// once for `userId`. The keychain stays the source of truth — every write
    /// goes through `storeAccessToken`, which keeps this in step, and `logout`
    /// clears it.
    @ObservationIgnored private var accessTokenCache: String?
    @ObservationIgnored private var accessTokenCacheLoaded = false

    var accessToken: String? {
        if accessTokenCacheLoaded { return accessTokenCache }
        accessTokenCache = tokenStorage.load(Self.accessTokenKey)
        accessTokenCacheLoaded = true
        return accessTokenCache
    }

    /// Leeway on `isAccessTokenExpired`, so a token that expires while a
    /// request is in flight is refreshed before it is sent rather than after.
    private static let expiryLeewaySeconds: TimeInterval = 30

    /// Whether the stored access token is at (or within the leeway of) its
    /// `exp` claim. `TokenResponse.expiresIn` was decoded and thrown away and
    /// nothing read the claim, so every request after expiry paid a full 401
    /// round trip, a refresh and a retry. A token that can't be parsed returns
    /// false, leaving the 401 path as the fallback it already was.
    var isAccessTokenExpired: Bool {
        guard let token = accessToken, let expiry = Self.extractExpiry(fromJWT: token) else { return false }
        return expiry.timeIntervalSinceNow <= Self.expiryLeewaySeconds
    }

    var lastProvider: String? {
        tokenStorage.load(Self.providerKey)
    }

    private func storeAccessToken(_ token: String) {
        tokenStorage.save(Self.accessTokenKey, token)
        accessTokenCache = token
        accessTokenCacheLoaded = true
    }

    /// The signed-in user's stable id — the OIDC `sub` claim decoded from the
    /// access token — used to attach a user to crash reports (parity with
    /// Android's `extractSubFromJwt`). Nil when signed out or when the token
    /// can't be parsed. The token is read locally only; it is never verified
    /// here (the server already did), this just reads the public claim.
    var userId: String? {
        accessToken.flatMap(Self.extractSub(fromJWT:))
    }

    /// Decodes the `sub` claim from a JWT without validating its signature.
    /// Returns nil for anything that isn't a well-formed JWT with a string
    /// `sub`. `nonisolated` and pure so it is unit-testable off the main actor.
    nonisolated static func extractSub(fromJWT token: String) -> String? {
        payload(fromJWT: token)?["sub"] as? String
    }

    /// Decodes the `exp` claim (seconds since the epoch) the same way.
    nonisolated static func extractExpiry(fromJWT token: String) -> Date? {
        guard let exp = payload(fromJWT: token)?["exp"] as? NSNumber else { return nil }
        return Date(timeIntervalSince1970: exp.doubleValue)
    }

    /// The JWT's decoded payload. The token is read locally only; it is never
    /// verified here (the server already did), this just reads public claims.
    private nonisolated static func payload(fromJWT token: String) -> [String: Any]? {
        let segments = token.split(separator: ".")
        guard segments.count >= 2 else { return nil }

        // JWTs use base64url (no padding); restore standard base64.
        var base64 = String(segments[1])
            .replacingOccurrences(of: "-", with: "+")
            .replacingOccurrences(of: "_", with: "/")
        while base64.count % 4 != 0 {
            base64 += "="
        }

        guard let data = Data(base64Encoded: base64) else { return nil }
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }

    /// Whether any token of an account is stored (a session that expired still
    /// has them): the server cannot be changed until they are gone.
    var hasStoredTokens: Bool {
        accessToken != nil || tokenStorage.load(Self.refreshTokenKey) != nil
    }

    /// Points the app at another server (`nil` for the official one). Refused
    /// while tokens are stored: they belong to the server that issued them.
    @discardableResult
    func useServer(_ newBaseURL: String?) -> Bool {
        guard !hasStoredTokens else { return false }
        ServerConfig.set(newBaseURL, in: serverDefaults)
        baseURL = ServerConfig.baseURL(in: serverDefaults)
        clearPendingSignIn()
        signInFailure = nil
        return true
    }

    /// Which sign-in providers the server has configured, or nil when the request fails.
    func fetchLoginProviders() async -> [String]? {
        guard let url = URL(string: "\(baseURL)/api/auth/providers") else { return nil }
        var request = URLRequest(url: url)
        ClientVersionHeader.apply(to: &request)
        do {
            let (data, response) = try await session.data(for: request)
            guard !flagIfUpdateRequired(response, data: data) else { return nil }
            try Self.requireSuccess(response, data: data)
            return try JSONDecoder().decode(LoginProvidersResponse.self, from: data).enabled
        } catch {
            ErrorReporter.captureWarning("Failed to fetch login providers", context: ["reason": ErrorReporter.reason(for: error)])
            return nil
        }
    }

    func buildLoginURL(provider: String = "infomaniak") -> URL? {
        signInFailure = nil
        let (state, challenge) = beginPendingSignIn(provider: provider)
        // The passkey and password buttons open the same page, the server's own.
        let page = provider == SignInProvider.passkey.rawValue ? SignInProvider.local.rawValue : provider
        return URL(string: "\(baseURL)/api/auth/mobile/login?state=\(state)&provider=\(page)&code_challenge=\(challenge)&code_challenge_method=S256")
    }

    /// The state and the PKCE verifier the callback of a web page is checked with.
    private func beginPendingSignIn(provider: String) -> (state: String, challenge: String) {
        let state = UUID().uuidString
        let verifier = Self.generateCodeVerifier()
        pendingState = state
        pendingCodeVerifier = verifier
        pendingProvider = provider
        return (state, Self.codeChallenge(for: verifier))
    }

    private func clearPendingSignIn() {
        pendingState = nil
        pendingCodeVerifier = nil
        pendingProvider = nil
    }

    nonisolated static func generateCodeVerifier() -> String {
        let alphabet = Array("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")
        var generator = SystemRandomNumberGenerator()
        return String((0 ..< 64).map { _ in alphabet.randomElement(using: &generator) ?? "A" })
    }

    nonisolated static func codeChallenge(for verifier: String) -> String {
        Data(SHA256.hash(data: Data(verifier.utf8)))
            .base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    @discardableResult
    func handleCallback(url: URL) async -> Bool {
        if let failure = callbackFailure(url: url) {
            clearPendingSignIn()
            signInFailure = failure
            return false
        }
        guard let components = URLComponents(url: url, resolvingAgainstBaseURL: false),
              let code = components.queryItems?.first(where: { $0.name == "code" })?.value,
              let state = components.queryItems?.first(where: { $0.name == "state" })?.value,
              state == pendingState
        else {
            return false
        }
        let codeVerifier = pendingCodeVerifier
        let provider = pendingProvider
        clearPendingSignIn()

        guard let tokenURL = URL(string: "\(baseURL)/api/auth/mobile/token") else { return false }

        var request = URLRequest(url: tokenURL)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        ClientVersionHeader.apply(to: &request)

        var body = ["code": code]
        if let codeVerifier { body["code_verifier"] = codeVerifier }
        request.httpBody = try? JSONEncoder().encode(body)

        do {
            let (data, response) = try await session.data(for: request)
            guard !flagIfUpdateRequired(response, data: data) else { return false }
            try Self.requireSuccess(response, data: data)
            let tokenResponse = try JSONDecoder().decode(TokenResponse.self, from: data)
            storeTokens(tokenResponse)
            rememberTokenServer()
            if let provider { tokenStorage.save(Self.providerKey, provider) }
            resetRefreshState()
            signInFailure = nil
            onSignIn?()
            authState = .authenticated
            return true
        } catch {
            ErrorReporter.captureWarning("OAuth callback token exchange failed", context: ["reason": ErrorReporter.reason(for: error)])
            return false
        }
    }

    /// The closed-sign-up refusal in a callback (`?error=signup_closed&state=…`),
    /// only when its state is the one of the sign-in this app started: anything
    /// else that opens the `bissbilanz://` scheme is not an answer to it. Other
    /// errors are left to the code path they always took.
    private func callbackFailure(url: URL) -> SignInFailure? {
        guard let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems,
              items.first(where: { $0.name == "error" })?.value == SignInFailure.signupClosedCode,
              let state = items.first(where: { $0.name == "state" })?.value,
              state == pendingState
        else { return nil }
        return .signupClosed
    }

    /// The address a native Sign in with Apple is bound to: none for the official
    /// server, whose sign-in stays exactly as it was, and the server's address for
    /// a self-hosted one.
    var appleNonceOrigin: String? {
        baseURL == BissbilanzAPI.defaultBaseURL ? nil : baseURL
    }

    /// What Apple is asked to sign into the identity token: the SHA-256 of the raw
    /// nonce, or, bound to a server, of the byte 0xff, the server's address, the
    /// byte 0x00 and the raw nonce. Every Bissbilanz server accepts identity tokens
    /// for this app, so a token that was not bound could be replayed by the server
    /// it was sent to against any other, the official one included; a bound token
    /// is refused everywhere else. No string starts with 0xff in UTF-8, so a bound
    /// value never equals the plain hash of a raw nonce. Pinned with the server by
    /// `tests/fixtures/shared/apple-nonce.json`.
    nonisolated static func appleNonce(rawNonce: String, boundTo serverOrigin: String?) -> String {
        var bytes = Data()
        if let serverOrigin {
            bytes.append(0xFF)
            bytes.append(Data(serverOrigin.utf8))
            bytes.append(0x00)
        }
        bytes.append(Data(rawNonce.utf8))
        return SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined()
    }

    /// Native Sign in with Apple: the device already holds a verified identity token,
    /// so the server only has to check it and issue our own tokens. There is no
    /// authorization code and no browser round trip, unless the account asks for a
    /// second factor: that one is entered on the server's page, whose callback answers
    /// to the state and code challenge sent here. At a self-hosted server the request
    /// names the address the token was bound to (`appleNonceOrigin`), which the server
    /// compares with its own.
    @discardableResult
    func signInWithApple(identityToken: String, nonce: String, name: String?) async -> AppleSignInOutcome {
        signInFailure = nil
        guard let url = URL(string: "\(baseURL)/api/auth/mobile/apple") else { return .failed }

        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        ClientVersionHeader.apply(to: &request)

        let (state, challenge) = beginPendingSignIn(provider: SignInPlan.appleProviderID)
        var body = ["identity_token": identityToken, "nonce": nonce, "state": state, "code_challenge": challenge]
        if let name, !name.isEmpty { body["name"] = name }
        if let appleNonceOrigin { body["server_origin"] = appleNonceOrigin }
        request.httpBody = try? JSONEncoder().encode(body)

        do {
            let (data, response) = try await session.data(for: request)
            guard !flagIfUpdateRequired(response, data: data) else { return .failed }
            guard let http = response as? HTTPURLResponse, (200 ..< 300).contains(http.statusCode) else {
                let status = (response as? HTTPURLResponse)?.statusCode ?? -1
                if status == 409, let url = secondFactorURL(in: data) {
                    return .continuesOnWeb(url)
                }
                clearPendingSignIn()
                if status == 403, Self.errorCode(in: data) == SignInFailure.signupClosedCode {
                    signInFailure = .signupClosed
                    return .failed
                }
                ErrorReporter.captureWarning("Sign in with Apple rejected by server", context: ["status": String(status)])
                return .failed
            }
            clearPendingSignIn()
            let tokenResponse = try JSONDecoder().decode(TokenResponse.self, from: data)
            storeTokens(tokenResponse)
            rememberTokenServer()
            tokenStorage.save(Self.providerKey, SignInPlan.appleProviderID)
            resetRefreshState()
            onSignIn?()
            authState = .authenticated
            return .signedIn
        } catch {
            clearPendingSignIn()
            ErrorReporter.captureWarning("Sign in with Apple token exchange failed", context: ["reason": ErrorReporter.reason(for: error)])
            return .failed
        }
    }

    private func secondFactorURL(in data: Data) -> URL? {
        struct Body: Decodable {
            let code: String?
            let continuePath: String?

            enum CodingKeys: String, CodingKey {
                case code
                case continuePath = "continue_path"
            }
        }
        guard let body = try? JSONDecoder().decode(Body.self, from: data),
              body.code == AppleSignInOutcome.secondFactorCode,
              let path = body.continuePath,
              path.hasPrefix("/")
        else { return nil }
        return URL(string: "\(baseURL)\(path)")
    }

    private nonisolated static func errorCode(in data: Data) -> String? {
        struct Body: Decodable { let code: String? }
        return try? JSONDecoder().decode(Body.self, from: data).code
    }

    /// `rejectedToken` is the access token the failing request was signed with.
    /// When another caller already replaced it, this request only needs to be
    /// retried with the current one; refreshing again would rotate the refresh
    /// token a second time and invalidate the access token the first refresh
    /// just issued.
    @discardableResult
    func refreshAccessToken(rejecting rejectedToken: String? = nil) async -> Bool {
        if let task = refreshTask {
            return await task.value
        }
        if let rejectedToken, let current = accessToken, current != rejectedToken {
            return true
        }
        if let blockedUntil = refreshBlockedUntil, blockedUntil > now() {
            return false
        }
        let task = Task { await performRefresh() }
        refreshTask = task
        let result = await task.value
        refreshTask = nil
        return result
    }

    /// Only an explicit rejection of the refresh token ends the session
    /// (`.expired`). Transient failures (offline, 429, 5xx, a malformed
    /// response) keep the user signed in and leave `authState` alone; they
    /// block the next refresh for a while instead (see `blockRefresh`).
    private func performRefresh() async -> Bool {
        guard let refreshToken = tokenStorage.load(Self.refreshTokenKey) else {
            authState = accessToken != nil ? .expired : .unauthenticated
            return false
        }
        if refreshToken == rejectedRefreshToken {
            return false
        }

        guard let tokenURL = URL(string: "\(baseURL)/api/auth/mobile/token") else {
            authState = .expired
            return false
        }

        var request = URLRequest(url: tokenURL)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        ClientVersionHeader.apply(to: &request)

        let body = ["refresh_token": refreshToken]
        request.httpBody = try? JSONEncoder().encode(body)

        do {
            let (data, response) = try await session.data(for: request)
            // The refresh token itself may still be perfectly valid — only the
            // client build is too old — so this must never fall into the
            // `.expired` branch below and sign the user out over it.
            guard !flagIfUpdateRequired(response, data: data) else {
                blockRefresh(retryAfter: nil)
                return false
            }
            guard let http = response as? HTTPURLResponse else {
                blockRefresh(retryAfter: nil)
                return false
            }
            switch http.statusCode {
            case 200 ..< 300:
                do {
                    let tokenResponse = try JSONDecoder().decode(TokenResponse.self, from: data)
                    storeTokens(tokenResponse)
                } catch {
                    ErrorReporter.captureWarning(
                        "Token refresh response unreadable",
                        context: ["reason": ErrorReporter.reason(for: error)]
                    )
                    blockRefresh(retryAfter: nil)
                    return false
                }
                resetRefreshState()
                if authState != .authenticated {
                    authState = .authenticated
                }
                return true
            case 400, 401, 403:
                rejectedRefreshToken = refreshToken
                transientRefreshFailures = 0
                refreshBlockedUntil = nil
                authState = .expired
                return false
            case 429:
                let header = http.value(forHTTPHeaderField: "Retry-After")
                blockRefresh(retryAfter: AiTaskRequestInProgress.retryDelay(header: header, now: now()))
                return false
            default:
                blockRefresh(retryAfter: nil)
                return false
            }
        } catch {
            ErrorReporter.captureWarning("Token refresh failed", context: ["reason": ErrorReporter.reason(for: error)])
            blockRefresh(retryAfter: nil)
            return false
        }
    }

    private func storeTokens(_ tokenResponse: TokenResponse) {
        storeAccessToken(tokenResponse.accessToken)
        if let refresh = tokenResponse.refreshToken {
            tokenStorage.save(Self.refreshTokenKey, refresh)
        }
    }

    /// Names the server a new sign-in belongs to (see `launchBaseURL`). Nothing
    /// is kept for the official server.
    private func rememberTokenServer() {
        if baseURL == BissbilanzAPI.defaultBaseURL {
            tokenStorage.delete(Self.tokenServerKey)
        } else {
            tokenStorage.save(Self.tokenServerKey, baseURL)
        }
    }

    /// Blocks the next refresh for the server's `Retry-After` (capped), or
    /// else an exponential backoff that grows with each consecutive failure.
    private func blockRefresh(retryAfter: TimeInterval?) {
        transientRefreshFailures += 1
        let delay: TimeInterval
        if let retryAfter {
            delay = min(retryAfter, Self.maxRetryAfter)
        } else {
            let growth = pow(2.0, Double(min(transientRefreshFailures - 1, 10)))
            delay = min(Self.refreshBackoffBase * growth, Self.refreshBackoffCap)
        }
        refreshBlockedUntil = now().addingTimeInterval(delay)
    }

    private func resetRefreshState() {
        transientRefreshFailures = 0
        refreshBlockedUntil = nil
        rejectedRefreshToken = nil
    }

    /// Runs first in `logout`, with the access token that is about to go (the
    /// widget push registration removes this device's installation with it).
    @ObservationIgnored var onSignOut: ((String?) -> Void)?

    /// Runs when a sign-in has stored new tokens, before `authState` changes.
    /// A session that expired ends in a sign-in without a `logout`, possibly
    /// as another account, so the widget credential is replaced here.
    @ObservationIgnored var onSignIn: (() -> Void)?

    func logout() {
        onSignOut?(accessToken)
        tokenStorage.delete(Self.accessTokenKey)
        tokenStorage.delete(Self.refreshTokenKey)
        tokenStorage.delete(Self.providerKey)
        tokenStorage.delete(Self.tokenServerKey)
        resetRefreshState()
        accessTokenCache = nil
        accessTokenCacheLoaded = true
        authState = .unauthenticated
    }
}

struct LoginProvidersResponse: Codable {
    let providers: [String]
    /// Providers the app signs in with natively although the web flow is not
    /// set up (Sign in with Apple on a self-hosted server). Absent on older servers.
    let nativeProviders: [String]?
    /// Whether the server's own page takes a username and password, and a passkey.
    /// Absent on older servers.
    let localAccounts: Bool?
    let passkeys: Bool?

    var enabled: [String] {
        let native = (nativeProviders ?? []).filter { $0 == SignInPlan.appleProviderID && !providers.contains($0) }
        return providers + native + ownPage
    }

    /// A passkey signs in to an account that exists, so on its own it is no way
    /// into a server without any other.
    var hasWayIn: Bool {
        !enabled.allSatisfy { $0 == SignInProvider.passkey.rawValue }
    }

    private var ownPage: [String] {
        if localAccounts == true { return [SignInProvider.local.rawValue] }
        return passkeys == true ? [SignInProvider.passkey.rawValue] : []
    }
}

private struct TokenResponse: Codable {
    let accessToken: String
    let refreshToken: String?
    let tokenType: String
    let expiresIn: Int

    enum CodingKeys: String, CodingKey {
        case accessToken = "access_token"
        case refreshToken = "refresh_token"
        case tokenType = "token_type"
        case expiresIn = "expires_in"
    }
}

enum KeychainHelper {
    /// Every `SecItem*` call is a synchronous XPC round trip to securityd.
    /// `AuthManager` is main-actor bound, so a token write after a refresh ran
    /// on the main thread — and one `SecItemUpdate` stalled long enough for the
    /// watchdog to kill the app (Sentry BISSBILANZ-31). Writes and deletes are
    /// queued here in order; reads join the same queue so they observe every
    /// write issued before them.
    private static let queue = DispatchQueue(label: "com.bissbilanz.keychain", qos: .utility)

    /// Writes `value`, updating in place when the item already exists.
    ///
    /// The previous delete-then-add pair had a window in which the old value
    /// was gone and the new one not yet stored, and neither `OSStatus` was
    /// checked — a failed add left no token and no error anywhere, which is
    /// the one way the app can silently sign a user out. `SecItemUpdate` with
    /// an add fallback closes the window, and the status is reported.
    static func save(key: String, value: String) {
        guard let data = value.data(using: .utf8) else { return }
        queue.async { saveNow(key: key, data: data) }
    }

    static func load(key: String) -> String? {
        queue.sync { loadNow(key: key) }
    }

    static func delete(key: String) {
        queue.async { deleteNow(key: key) }
    }

    private static func saveNow(key: String, data: Data) {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrAccount as String: key,
        ]
        let updateStatus = SecItemUpdate(
            query as CFDictionary,
            [kSecValueData as String: data] as CFDictionary
        )
        if updateStatus == errSecSuccess { return }

        if updateStatus != errSecItemNotFound {
            // The item exists but couldn't be rewritten — replacing it is the
            // only way forward, and the delete below is what makes that safe.
            SecItemDelete(query as CFDictionary)
        }
        let attributes: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrAccount as String: key,
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        let addStatus = SecItemAdd(attributes as CFDictionary, nil)
        guard addStatus != errSecSuccess else { return }
        ErrorReporter.captureWarning(
            "Keychain write failed",
            context: ["key": key, "update_status": updateStatus, "add_status": addStatus]
        )
    }

    private static func loadNow(key: String) -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrAccount as String: key,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        guard status == errSecSuccess, let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    private static func deleteNow(key: String) {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrAccount as String: key,
        ]
        SecItemDelete(query as CFDictionary)
    }
}
