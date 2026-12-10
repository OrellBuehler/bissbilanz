import Foundation
import WidgetKit

/// Keeps the widgets current from the server: mints the widget extension's own
/// read-only credential (`WidgetCredential`), which `WidgetServerRefresher`
/// uses whenever WidgetKit asks for a timeline, and registers the WidgetKit
/// push token, so the server can reload the widgets after a change made on the
/// web, another device or by an assistant.
///
/// Synced mode only; Local mode has no account to fetch with. Runs on sign-in,
/// on a mode change and on every activation, and only talks to the server when
/// something changed or a day has passed (which also keeps the installation
/// clear of the server's 60-day cleanup).
///
/// Sign-out and sign-in retire the credential: it moves to a list of its own
/// and deletes its installation on the server with its own token, which may do
/// nothing else. It stays in the list until the server has answered, so a
/// sign-out made offline is finished on a later launch.
@MainActor
final class WidgetPushRegistrar {
    nonisolated static let registeredTokenKey = "widget_push_registered_token"
    nonisolated static let registeredAtKey = "widget_push_registered_at"
    /// Set on sign-in until a credential has been minted for the new account.
    nonisolated static let remintKey = "widget_push_remint"
    /// The server's widget token family lasts 90 days.
    nonisolated static let remintAfter: TimeInterval = 30 * 24 * 60 * 60
    nonisolated static let reregisterAfter: TimeInterval = 24 * 60 * 60

    /// Development-signed builds get sandbox tokens from APNs. A Release build
    /// run from Xcode is development-signed too, yet registers `production`:
    /// its pushes fail until the build comes from TestFlight or the App Store.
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
    private let pushToken: @MainActor () async -> String?
    private let setServerPushes: @MainActor (Bool) -> Void
    private let bundleId: String?
    private let enabled: Bool
    private let now: () -> Date
    private var running: Task<Void, Never>?
    private var retiring: Task<Void, Never>?

    init(
        api: BissbilanzAPI,
        authManager: AuthManager,
        appMode: AppModeManager,
        credentials: WidgetCredentialStorage = .keychain,
        defaults: UserDefaults = .standard,
        session: URLSession = .shared,
        pushToken: @escaping @MainActor () async -> String? = { await WidgetPushRegistrar.currentPushToken() },
        setServerPushes: @escaping @MainActor (Bool) -> Void = { WidgetPushTokenStore.setServerPushes($0) },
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
        self.setServerPushes = setServerPushes
        self.bundleId = bundleId
        self.enabled = enabled
        self.now = now
    }

    /// WidgetKit's own answer on iOS 26 and later; the token the extension's
    /// push handler stored is the fallback while WidgetKit is still generating
    /// one.
    nonisolated static func currentPushToken() async -> String? {
        if #available(iOS 26.0, *), let info = await WidgetCenter.shared.currentPushInfo {
            return WidgetPushTokenStore.hex(info.token)
        }
        return WidgetPushTokenStore.load()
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

    /// Called by `AuthManager` when a sign-in stored new tokens, which may be
    /// another account's: the next sync retires the credential and mints one
    /// for the account now signed in.
    func signedIn() {
        guard enabled else { return }
        forgetRegistration()
        defaults.set(true, forKey: Self.remintKey)
    }

    /// Called by `AuthManager.logout` with the access token it is about to
    /// delete. The credential is retired and removes the installation; without
    /// one, the outgoing access token does, and what it cannot remove the
    /// server's cleanup does after 60 days.
    @discardableResult
    func signedOut(accessToken: String?) -> Task<Void, Never> {
        guard enabled else { return Task {} }
        forgetRegistration()
        defaults.removeObject(forKey: Self.remintKey)
        let storage = credentials
        // The server of the account that signs out, read now: the user may
        // point the app at another one before this task runs.
        let baseURL = api.baseURL
        return Task {
            let retired: WidgetCredential? = await WidgetCredentialStorage.offMain {
                WidgetPushRegistrar.retire(storage)
            }
            let installationId: String? = await WidgetCredentialStorage.offMain { storage.installationId.load() }
            if retired == nil, let accessToken, let installationId {
                await removeInstallation(installationId, accessToken: accessToken, baseURL: baseURL)
            }
            await retireCredentials()
        }
    }

    private func forgetRegistration() {
        defaults.removeObject(forKey: Self.registeredTokenKey)
        defaults.removeObject(forKey: Self.registeredAtKey)
        setServerPushes(false)
    }

    private func perform() async {
        guard enabled else { return }
        if authManager.accessToken == nil {
            // Signed out, yet a credential is left: a mint that finished after
            // the sign-out, or an app that quit before `signedOut` ran.
            let storage = credentials
            _ = await WidgetCredentialStorage.offMain { WidgetPushRegistrar.retire(storage) }
        }
        await retireCredentials()
        guard !appMode.isLocal, authManager.isAuthenticated else { return }
        let installationId = await storedInstallationId()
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

    /// In the keychain, this device only: it survives a reinstall, and a
    /// backup restored to another phone does not carry it there.
    private func storedInstallationId() async -> String {
        let storage = credentials
        return await WidgetCredentialStorage.offMain {
            if let id = storage.installationId.load() {
                return id
            }
            let id = UUID().uuidString.lowercased()
            storage.installationId.save(id)
            return id
        }
    }

    /// A credential minted for another installation, another server, before a
    /// sign-in or a month ago is replaced.
    private func ensureCredential(installationId: String) async throws {
        let storage = credentials
        let stored = await WidgetCredentialStorage.offMain { storage.credential.load() }
        let current = now()
        let signedIn = defaults.bool(forKey: Self.remintKey)
        if !signedIn, let stored, stored.baseURL == api.baseURL, stored.installationId == installationId,
           current.timeIntervalSince(stored.issuedAt) < Self.remintAfter
        {
            return
        }
        if signedIn, stored != nil {
            _ = await WidgetCredentialStorage.offMain { WidgetPushRegistrar.retire(storage) }
            await retireCredentials()
        }
        let tokens = try await api.mintWidgetToken(installationId: installationId)
        let credential = WidgetCredential(
            baseURL: api.baseURL,
            installationId: installationId,
            tokens: tokens,
            issuedAt: current,
            now: current
        )
        await WidgetCredentialStorage.offMain { storage.credential.save(credential) }
        defaults.removeObject(forKey: Self.remintKey)
    }

    private func register(installationId: String) async throws {
        let token = await pushToken()
        if let registeredAt = defaults.object(forKey: Self.registeredAtKey) as? Date,
           defaults.string(forKey: Self.registeredTokenKey) == (token ?? ""),
           now().timeIntervalSince(registeredAt) < Self.reregisterAfter
        {
            return
        }
        let response = try await api.saveWidgetInstallation(
            id: installationId,
            WidgetInstallationUpsert(pushToken: token, environment: Self.environment, bundleId: bundleId)
        )
        defaults.set(token ?? "", forKey: Self.registeredTokenKey)
        defaults.set(now(), forKey: Self.registeredAtKey)
        setServerPushes(response.pushEnabled && response.hasPushToken)
    }

    /// Moves the active credential to the retired ones; returns it.
    private nonisolated static func retire(_ storage: WidgetCredentialStorage) -> WidgetCredential? {
        guard let credential = storage.credential.load() else { return nil }
        storage.retired.save((storage.retired.load() ?? []) + [credential])
        storage.credential.save(nil)
        return credential
    }

    /// Single flight, like `sync`: two runs would renew the same refresh token
    /// against each other.
    private func retireCredentials() async {
        while let retiring {
            await retiring.value
        }
        let task = Task {
            await removeRetired()
            retiring = nil
        }
        retiring = task
        await task.value
    }

    private func removeRetired() async {
        let storage = credentials
        let pending = await WidgetCredentialStorage.offMain { storage.retired.load() ?? [] }
        guard !pending.isEmpty else { return }
        var kept: [WidgetCredential] = []
        for credential in pending {
            if let retry = await removeInstallation(of: credential) {
                kept.append(retry)
            }
        }
        let keep = kept
        await WidgetCredentialStorage.offMain {
            let added = (storage.retired.load() ?? []).filter { stored in
                !pending.contains { $0.refreshToken == stored.refreshToken }
            }
            let remaining = keep + added
            storage.retired.save(remaining.isEmpty ? nil : remaining)
        }
    }

    /// Deletes the credential's installation with its own token. Returns the
    /// credential (renewed, if it was) when the server could not answer and the
    /// removal has to be tried again.
    private func removeInstallation(of credential: WidgetCredential) async -> WidgetCredential? {
        var current = credential
        do {
            var renewed = false
            if current.accessTokenExpiresAt <= now() {
                switch try await WidgetCredential.renew(current, session: session, now: now()) {
                case let .renewed(renewedCredential): current = renewedCredential
                case .rejected: return leftToServerCleanup(status: 401)
                case .unavailable: return current
                }
                renewed = true
            }
            var status = try await deleteInstallation(current)
            if status == 401, !renewed {
                switch try await WidgetCredential.renew(current, session: session, now: now()) {
                case let .renewed(renewedCredential): current = renewedCredential
                case .rejected: return leftToServerCleanup(status: 401)
                case .unavailable: return current
                }
                status = try await deleteInstallation(current)
            }
            switch status {
            case 200 ..< 300, 404:
                return nil
            case 401, 403:
                return leftToServerCleanup(status: status)
            case 426, 429, 500...:
                return current
            default:
                ErrorReporter.captureWarning("Widget installation removal failed", context: ["status": status])
                return nil
            }
        } catch let error as URLError {
            ErrorReporter.addBreadcrumb(
                "widget installation removal deferred",
                category: "widgets",
                level: .info,
                data: ["reason": ErrorReporter.reason(for: error)]
            )
            return current
        } catch {
            ErrorReporter.captureWarning(
                "Widget installation removal failed",
                context: ["reason": ErrorReporter.reason(for: error)]
            )
            return nil
        }
    }

    /// The token was revoked or has expired, which the server does when it
    /// removes the installation or the account; its cleanup takes the rest.
    private func leftToServerCleanup(status: Int) -> WidgetCredential? {
        ErrorReporter.addBreadcrumb(
            "widget installation left to server cleanup",
            category: "widgets",
            level: .info,
            data: ["status": status]
        )
        return nil
    }

    private func deleteInstallation(_ credential: WidgetCredential) async throws -> Int {
        let address = "\(credential.baseURL)/api/widgets/installations/\(credential.installationId)"
        guard let url = URL(string: address) else { throw WidgetRefreshError.invalidURL(address) }
        var request = URLRequest(url: url)
        request.httpMethod = "DELETE"
        request.timeoutInterval = 15
        request.setValue("Bearer \(credential.accessToken)", forHTTPHeaderField: "Authorization")
        WidgetCredential.applyClientHeaders(to: &request)
        let (_, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw WidgetRefreshError.notHTTP }
        return http.statusCode
    }

    /// Without a widget credential (none was minted yet), the app's outgoing
    /// access token removes the installation.
    private func removeInstallation(_ installationId: String, accessToken: String, baseURL: String) async {
        guard let url = URL(string: "\(baseURL)/api/widgets/installations/\(installationId)") else { return }
        var request = URLRequest(url: url)
        request.httpMethod = "DELETE"
        request.setValue("Bearer \(accessToken)", forHTTPHeaderField: "Authorization")
        ClientVersionHeader.apply(to: &request)
        do {
            let (_, response) = try await session.data(for: request)
            let status = (response as? HTTPURLResponse)?.statusCode ?? -1
            switch status {
            case 200 ..< 300, 404:
                return
            case 401:
                _ = leftToServerCleanup(status: status)
            default:
                ErrorReporter.captureWarning("Widget installation removal failed", context: ["status": status])
            }
        } catch {
            ErrorReporter.addBreadcrumb(
                "widget installation left to server cleanup",
                category: "widgets",
                level: .warning,
                data: ["reason": ErrorReporter.reason(for: error)]
            )
        }
    }
}
