import Foundation
import Security

/// The widget extension's own sign-in: a `widgets:read` token pair the app
/// mints for this installation (`POST /api/widgets/installations/{id}/token`).
/// It reads `GET /api/widgets/summary` and nothing else, and refreshes in a
/// token family of its own, so the extension never rotates the app's tokens.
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

/// Where the credential lives: the keychain, shared through the App Group so
/// the app writes it and the extension reads it. Tests swap in memory, since
/// an unsigned test host has no keychain access group.
struct WidgetCredentialStorage: Sendable {
    let load: @Sendable () -> WidgetCredential?
    let save: @Sendable (WidgetCredential) -> Void
    let delete: @Sendable () -> Void

    static let keychain = WidgetCredentialStorage(
        load: { WidgetCredentialKeychain.load() },
        save: { WidgetCredentialKeychain.save($0) },
        delete: { WidgetCredentialKeychain.delete() }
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
    private static let account = "widget_credential_v1"

    private static var query: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecAttrAccessGroup as String: WidgetSnapshotStore.appGroupId,
        ]
    }

    static func load() -> WidgetCredential? {
        var request = query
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
            QuickAddDiagnostics.record(
                phase: "widget_credential_load",
                error: WidgetRefreshError.keychain(operation: "load", status: status)
            )
            return nil
        }
        guard let data = result as? Data else { return nil }
        do {
            return try JSONDecoder().decode(WidgetCredential.self, from: data)
        } catch {
            QuickAddDiagnostics.record(phase: "widget_credential_decode", error: error)
            return nil
        }
    }

    static func save(_ credential: WidgetCredential) {
        let data: Data
        do {
            data = try JSONEncoder().encode(credential)
        } catch {
            QuickAddDiagnostics.record(phase: "widget_credential_encode", error: error)
            return
        }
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
        QuickAddDiagnostics.record(
            phase: "widget_credential_save",
            error: WidgetRefreshError.keychain(operation: "save", status: addStatus)
        )
    }

    static func delete() {
        let status = SecItemDelete(query as CFDictionary)
        guard status != errSecSuccess, status != errSecItemNotFound else { return }
        QuickAddDiagnostics.record(
            phase: "widget_credential_delete",
            error: WidgetRefreshError.keychain(operation: "delete", status: status)
        )
    }
}
