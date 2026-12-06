import Foundation
import Security

/// The widget extension's own sign-in: a `widgets:read` token pair the app
/// mints for this installation (`POST /api/widgets/installations/{id}/token`).
/// It reads `GET /api/widgets/summary` and can delete its own installation,
/// nothing else, and refreshes in a token family of its own, so the extension
/// never rotates the app's tokens.
struct WidgetCredential: Codable, Equatable, Sendable {
    let baseURL: String
    let installationId: String
    let accessToken: String
    let refreshToken: String
    let accessTokenExpiresAt: Date
    /// When the app minted the family; it mints a new one long before the
    /// server's family lifetime runs out.
    let issuedAt: Date

    init(
        baseURL: String,
        installationId: String,
        tokens: WidgetTokenResponse,
        issuedAt: Date,
        now: Date
    ) {
        self.init(
            baseURL: baseURL,
            installationId: installationId,
            accessToken: tokens.accessToken,
            refreshToken: tokens.refreshToken ?? "",
            accessTokenExpiresAt: now.addingTimeInterval(Self.expiry(of: tokens)),
            issuedAt: issuedAt
        )
    }

    init(
        baseURL: String,
        installationId: String,
        accessToken: String,
        refreshToken: String,
        accessTokenExpiresAt: Date,
        issuedAt: Date
    ) {
        self.baseURL = baseURL
        self.installationId = installationId
        self.accessToken = accessToken
        self.refreshToken = refreshToken
        self.accessTokenExpiresAt = accessTokenExpiresAt
        self.issuedAt = issuedAt
    }

    func renewed(with tokens: WidgetTokenResponse, now: Date) -> WidgetCredential {
        WidgetCredential(
            baseURL: baseURL,
            installationId: installationId,
            accessToken: tokens.accessToken,
            refreshToken: tokens.refreshToken ?? refreshToken,
            accessTokenExpiresAt: now.addingTimeInterval(Self.expiry(of: tokens)),
            issuedAt: issuedAt
        )
    }

    /// `POST /api/auth/mobile/token` for this credential's family. Shared by
    /// the extension (before reading the summary) and the app (before
    /// removing an installation after sign-out).
    static func renew(_ credential: WidgetCredential, session: URLSession, now: Date) async throws -> Renewal {
        let (data, response) = try await session.data(for: renewalRequest(credential))
        guard let http = response as? HTTPURLResponse else { throw WidgetRefreshError.notHTTP }
        switch http.statusCode {
        case 200 ..< 300:
            let tokens = try JSONDecoder().decode(WidgetTokenResponse.self, from: data)
            return .renewed(credential.renewed(with: tokens, now: now))
        case 400, 401, 403:
            return .rejected
        case 426, 429, 500...:
            return .unavailable
        default:
            throw WidgetRefreshError.unexpectedStatus(endpoint: renewalPath, status: http.statusCode)
        }
    }

    enum Renewal: Equatable, Sendable {
        case renewed(WidgetCredential)
        /// The family is gone: revoked with its installation, or expired.
        case rejected
        /// Throttled, a server error or a forced update: try again later.
        case unavailable
    }

    static let renewalPath = "/api/auth/mobile/token"

    static func renewalRequest(_ credential: WidgetCredential) throws -> URLRequest {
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
    static func applyClientHeaders(to request: inout URLRequest) {
        let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0.0.0"
        request.setValue("ios", forHTTPHeaderField: "X-Client-Platform")
        request.setValue(version, forHTTPHeaderField: "X-Client-Version")
    }

    /// A minute short of the server's lifetime, so a token is renewed before
    /// a request goes out on one that expires in flight.
    private static func expiry(of tokens: WidgetTokenResponse) -> TimeInterval {
        max(TimeInterval(tokens.expiresIn) - 60, 0)
    }
}

/// The body of the mint and of `POST /api/auth/mobile/token`.
struct WidgetTokenResponse: Codable, Sendable {
    let accessToken: String
    let refreshToken: String?
    let expiresIn: Int

    enum CodingKeys: String, CodingKey {
        case accessToken = "access_token"
        case refreshToken = "refresh_token"
        case expiresIn = "expires_in"
    }
}

/// One value in the keychain; saving nil deletes it.
struct WidgetSecureValue<Value: Codable & Sendable>: Sendable {
    let load: @Sendable () -> Value?
    let save: @Sendable (Value?) -> Void

    static func keychain(_ account: String) -> WidgetSecureValue {
        WidgetSecureValue(
            load: { WidgetCredentialKeychain.load(Value.self, account: account) },
            save: { WidgetCredentialKeychain.save($0, account: account) }
        )
    }
}

/// Where the widget sign-in lives: the keychain, shared through the App Group
/// so the app writes the credential and the extension reads it, and this
/// device only, so a backup restored to another phone carries none of it.
/// Tests swap in memory, since an unsigned test host has no keychain access
/// group.
struct WidgetCredentialStorage: Sendable {
    /// The credential the extension reads the summary with.
    let credential: WidgetSecureValue<WidgetCredential>
    /// Credentials of installations still to be removed on the server: one
    /// per sign-out, or per sign-in that replaced an account's. Each removes
    /// its own installation and is forgotten once the server has answered, so
    /// a sign-out made offline is finished on a later launch.
    let retired: WidgetSecureValue<[WidgetCredential]>
    /// The id this app installation registers under. The keychain outlives a
    /// reinstall, which keeps the same installation.
    let installationId: WidgetSecureValue<String>

    static let keychain = WidgetCredentialStorage(
        credential: .keychain("widget_credential_v1"),
        retired: .keychain("widget_credentials_retired_v1"),
        installationId: .keychain("widget_installation_id_v1")
    )

    /// Keychain calls are synchronous round trips to securityd (a main-thread
    /// one got the app watchdog-killed, BISSBILANZ-31), so callers on the main
    /// actor run them through this.
    static func offMain<T: Sendable>(_ work: @escaping @Sendable () -> T) async -> T {
        await Task.detached(priority: .utility) { work() }.value
    }
}

enum WidgetRefreshError: Error, CustomStringConvertible {
    case keychain(operation: String, status: OSStatus)
    case unexpectedStatus(endpoint: String, status: Int)
    case invalidURL(String)
    case notHTTP

    var description: String {
        switch self {
        case let .keychain(operation, status): "keychain \(operation) failed with \(status)"
        case let .unexpectedStatus(endpoint, status): "\(endpoint) answered \(status)"
        case let .invalidURL(url): "invalid URL \(url)"
        case .notHTTP: "response was not HTTP"
        }
    }
}

/// App Group names are keychain access groups of their own, without a
/// keychain-access-groups entitlement ("Sharing access to keychain items among
/// a collection of apps"). The app's own tokens (`KeychainHelper`) stay in its
/// default group, which the extension cannot read.
enum WidgetCredentialKeychain {
    private static let service = "com.bissbilanz.widget-credential"

    private static func query(_ account: String) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecAttrAccessGroup as String: WidgetSnapshotStore.appGroupId,
        ]
    }

    static func load<Value: Decodable>(_: Value.Type, account: String) -> Value? {
        var request = query(account)
        request[kSecReturnData as String] = true
        request[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: AnyObject?
        let status = SecItemCopyMatching(request as CFDictionary, &result)
        switch status {
        case errSecSuccess:
            break
        case errSecItemNotFound, errSecInteractionNotAllowed:
            return nil
        default:
            WidgetRefreshDiagnostics.record(
                phase: "widget_keychain_load",
                error: WidgetRefreshError.keychain(operation: "load \(account)", status: status)
            )
            return nil
        }
        guard let data = result as? Data else { return nil }
        do {
            return try JSONDecoder().decode(Value.self, from: data)
        } catch {
            WidgetRefreshDiagnostics.record(phase: "widget_keychain_decode", error: error)
            return nil
        }
    }

    static func save<Value: Encodable>(_ value: Value?, account: String) {
        guard let value else {
            delete(account: account)
            return
        }
        let data: Data
        do {
            data = try JSONEncoder().encode(value)
        } catch {
            WidgetRefreshDiagnostics.record(phase: "widget_keychain_encode", error: error)
            return
        }
        let query = query(account)
        let updateStatus = SecItemUpdate(query as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if updateStatus == errSecSuccess { return }
        if updateStatus != errSecItemNotFound {
            SecItemDelete(query as CFDictionary)
        }
        var attributes = query
        attributes[kSecValueData as String] = data
        attributes[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let addStatus = SecItemAdd(attributes as CFDictionary, nil)
        guard addStatus != errSecSuccess else { return }
        WidgetRefreshDiagnostics.record(
            phase: "widget_keychain_save",
            error: WidgetRefreshError.keychain(operation: "save \(account)", status: addStatus)
        )
    }

    private static func delete(account: String) {
        let status = SecItemDelete(query(account) as CFDictionary)
        guard status != errSecSuccess, status != errSecItemNotFound else { return }
        WidgetRefreshDiagnostics.record(
            phase: "widget_keychain_delete",
            error: WidgetRefreshError.keychain(operation: "delete \(account)", status: status)
        )
    }
}
