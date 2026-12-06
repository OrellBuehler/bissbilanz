import Foundation

/// Keeps the widgets current from the server: mints the widget extension's own
/// read-only credential (`WidgetCredential`), which `WidgetServerRefresher`
/// uses whenever WidgetKit asks for a timeline, and registers the WidgetKit
/// push token the extension received (`WidgetPushTokenStore`), so the server
/// can reload the widgets after a change made on the web, another device or
/// by an assistant.
///
/// Synced mode only; Local mode has no account to fetch with. Runs on sign-in,
/// on a mode change and on every activation, and only talks to the server when
/// something changed or a day has passed (which also keeps the installation
/// clear of the server's 60-day cleanup). Sign-out removes the installation on
/// the server and the credential here.
@MainActor
final class WidgetPushRegistrar {
    nonisolated static let installationIdKey = "widget_push_installation_id"
    nonisolated static let registeredTokenKey = "widget_push_registered_token"
    nonisolated static let registeredAtKey = "widget_push_registered_at"
    /// The server's widget token family lasts 90 days.
    nonisolated static let remintAfter: TimeInterval = 30 * 24 * 60 * 60
    nonisolated static let reregisterAfter: TimeInterval = 24 * 60 * 60

    /// Development-signed builds get sandbox tokens from APNs.
    #if DEBUG
    nonisolated static let environment = "sandbox"
    #else
    nonisolated static let environment = "production"
    #endif

    private let api: BissbilanzAPI
    private let authManager: AuthManager
    private let appMode: AppModeManager
    private let credentials: WidgetCredentialStorage
    private let defaults: UserDefaults
    private let session: URLSession
    private let pushToken: () -> String?
    private let bundleId: String?
    private let enabled: Bool
    private let now: () -> Date
    private var running: Task<Void, Never>?

    init(
        api: BissbilanzAPI,
        authManager: AuthManager,
        appMode: AppModeManager,
        credentials: WidgetCredentialStorage = .keychain,
        defaults: UserDefaults = .standard,
        session: URLSession = .shared,
        pushToken: @escaping () -> String? = { WidgetPushTokenStore.load() },
        bundleId: String? = Bundle.main.bundleIdentifier,
        enabled: Bool = true,
        now: @escaping () -> Date = { Date() }
    ) {
        self.api = api
        self.authManager = authManager
        self.appMode = appMode
        self.credentials = credentials
        self.defaults = defaults
        self.session = session
        self.pushToken = pushToken
        self.bundleId = bundleId
        self.enabled = enabled
        self.now = now
    }

    func sync() async {
        if let running {
            await running.value
            return
        }
        let task = Task { await perform() }
        running = task
        await task.value
        running = nil
    }

    /// Called by `AuthManager.logout` with the access token it is about to
    /// delete. The removal is a plain request signed with that token, since
    /// `BissbilanzAPI` has none left by the time it goes out; when the token
    /// has already expired, the server's cleanup removes the installation.
    @discardableResult
    func signedOut(accessToken: String?) -> Task<Void, Never> {
        guard enabled else { return Task {} }
        let installationId = defaults.string(forKey: Self.installationIdKey)
        defaults.removeObject(forKey: Self.registeredTokenKey)
        defaults.removeObject(forKey: Self.registeredAtKey)
        let storage = credentials
        return Task {
            await WidgetCredentialStorage.offMain { storage.delete() }
            guard let accessToken, let installationId else { return }
            await removeInstallation(installationId, accessToken: accessToken)
        }
    }

    private func perform() async {
        guard enabled, !appMode.isLocal, authManager.isAuthenticated else { return }
        let installationId = installationId()
        do {
            try await ensureCredential(installationId: installationId)
            try await register(installationId: installationId)
        } catch {
            ErrorReporter.addBreadcrumb(
                "widget push registration failed",
                category: "widgets",
                level: .warning,
                data: ["reason": ErrorReporter.reason(for: error)]
            )
        }
    }

    private func installationId() -> String {
        if let id = defaults.string(forKey: Self.installationIdKey) {
            return id
        }
        let id = UUID().uuidString.lowercased()
        defaults.set(id, forKey: Self.installationIdKey)
        return id
    }

    /// The keychain outlives a reinstall, which starts a new installation, so
    /// a credential minted for another installation (or server) is replaced.
    private func ensureCredential(installationId: String) async throws {
        let storage = credentials
        let stored = await WidgetCredentialStorage.offMain { storage.load() }
        let current = now()
        if let stored, stored.baseURL == api.baseURL, stored.installationId == installationId,
           current.timeIntervalSince(stored.issuedAt) < Self.remintAfter
        {
            return
        }
        let tokens = try await api.mintWidgetToken(installationId: installationId)
        let credential = WidgetCredential(
            baseURL: api.baseURL,
            installationId: installationId,
            tokens: tokens,
            issuedAt: current,
            now: current
        )
        await WidgetCredentialStorage.offMain { storage.save(credential) }
    }

    private func register(installationId: String) async throws {
        let token = pushToken()
        if let registeredAt = defaults.object(forKey: Self.registeredAtKey) as? Date,
           defaults.string(forKey: Self.registeredTokenKey) == (token ?? ""),
           now().timeIntervalSince(registeredAt) < Self.reregisterAfter
        {
            return
        }
        _ = try await api.saveWidgetInstallation(
            id: installationId,
            WidgetInstallationUpsert(pushToken: token, environment: Self.environment, bundleId: bundleId)
        )
        defaults.set(token ?? "", forKey: Self.registeredTokenKey)
        defaults.set(now(), forKey: Self.registeredAtKey)
    }

    private func removeInstallation(_ installationId: String, accessToken: String) async {
        guard let url = URL(string: "\(api.baseURL)/api/widgets/installations/\(installationId)") else { return }
        var request = URLRequest(url: url)
        request.httpMethod = "DELETE"
        request.setValue("Bearer \(accessToken)", forHTTPHeaderField: "Authorization")
        ClientVersionHeader.apply(to: &request)
        do {
            let (_, response) = try await session.data(for: request)
            let status = (response as? HTTPURLResponse)?.statusCode ?? -1
            switch status {
            case 200 ..< 300, 401, 404:
                return
            default:
                ErrorReporter.captureWarning("Widget installation removal failed", context: ["status": status])
            }
        } catch {
            ErrorReporter.addBreadcrumb(
                "widget installation removal failed",
                category: "widgets",
                level: .warning,
                data: ["reason": ErrorReporter.reason(for: error)]
            )
        }
    }
}
