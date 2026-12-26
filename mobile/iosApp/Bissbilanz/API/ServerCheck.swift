import Foundation
import Observation

struct ServerCheckInfo: Equatable, Sendable {
    let version: String?
    let providers: [String]
}

enum ServerCheckError: Error, Equatable, Sendable {
    case unreachable
    case redirects
    case notBissbilanz
    case tooOld(found: String, minimum: String)
    case noProviders
}

/// Answers every redirect with "do not follow": the address the user types must
/// be the server's own, not one that forwards to it.
private final class RefuseRedirects: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    func urlSession(
        _: URLSession,
        task _: URLSessionTask,
        willPerformHTTPRedirection _: HTTPURLResponse,
        newRequest _: URLRequest
    ) async -> URLRequest? {
        nil
    }
}

/// What the "Check" button of the server sheet asks a server, and what the
/// launch-time notice asks of a self-hosted one. The minimum version is for
/// self-hosted servers: the official address passes whatever version it reports,
/// as it does when the app simply uses it.
enum ServerCheck {
    private struct HealthResponse: Decodable {
        let status: String
        let version: String?
    }

    /// `/api/health` answers with a supported version, and `/api/auth/providers`
    /// names at least one way to sign in (native providers and passwords included).
    static func run(
        baseURL: String,
        session: URLSession = .shared,
        defaultBaseURL: String = BissbilanzAPI.defaultBaseURL
    ) async -> Result<ServerCheckInfo, ServerCheckError> {
        let version: String?
        switch await fetchVersion(baseURL: baseURL, session: session, enforceMinimum: baseURL != defaultBaseURL) {
        case let .success(found): version = found
        case let .failure(error): return .failure(error)
        }
        switch await fetch(baseURL: baseURL, path: "/api/auth/providers", session: session) {
        case let .failure(error):
            return .failure(error)
        case let .success(data):
            do {
                let response = try JSONDecoder().decode(LoginProvidersResponse.self, from: data)
                guard response.hasWayIn else { return .failure(.noProviders) }
                return .success(ServerCheckInfo(version: version, providers: response.enabled))
            } catch {
                ErrorReporter.addBreadcrumb(
                    "server check: providers unreadable",
                    category: "server",
                    level: .warning,
                    data: ["reason": ErrorReporter.reason(for: error)]
                )
                return .failure(.notBissbilanz)
            }
        }
    }

    /// Only the health check: the server's version, or why there is none, and
    /// `.tooOld` when this app does not support it (unless `enforceMinimum` is off).
    static func fetchVersion(
        baseURL: String,
        session: URLSession = .shared,
        enforceMinimum: Bool = true
    ) async -> Result<String?, ServerCheckError> {
        switch await fetch(baseURL: baseURL, path: "/api/health", session: session) {
        case let .failure(error):
            return .failure(error)
        case let .success(data):
            let health: HealthResponse
            do {
                health = try JSONDecoder().decode(HealthResponse.self, from: data)
            } catch {
                ErrorReporter.addBreadcrumb(
                    "server check: health unreadable",
                    category: "server",
                    level: .warning,
                    data: ["reason": ErrorReporter.reason(for: error)]
                )
                return .failure(.notBissbilanz)
            }
            guard health.status == "ok" else { return .failure(.notBissbilanz) }
            if enforceMinimum,
               let version = health.version,
               !ServerUrl.versionSupported(version, minimum: ServerUrl.minServerVersion)
            {
                return .failure(.tooOld(found: version, minimum: ServerUrl.minServerVersion))
            }
            return .success(health.version)
        }
    }

    private static func fetch(baseURL: String, path: String, session: URLSession) async -> Result<Data, ServerCheckError> {
        guard let url = URL(string: "\(baseURL)\(path)") else { return .failure(.notBissbilanz) }
        var request = URLRequest(url: url)
        request.timeoutInterval = 10
        request.cachePolicy = .reloadIgnoringLocalCacheData
        ClientVersionHeader.apply(to: &request)
        do {
            let (data, response) = try await session.data(for: request, delegate: RefuseRedirects())
            guard let http = response as? HTTPURLResponse else { return .failure(.unreachable) }
            if (300 ..< 400).contains(http.statusCode) { return .failure(.redirects) }
            if http.statusCode >= 500 { return .failure(.unreachable) }
            guard (200 ..< 300).contains(http.statusCode) else { return .failure(.notBissbilanz) }
            return .success(data)
        } catch {
            ErrorReporter.addBreadcrumb(
                "server check: request failed",
                category: "server",
                level: .info,
                data: ["reason": ErrorReporter.reason(for: error)]
            )
            return .failure(.unreachable)
        }
    }
}

/// The notice at launch that a self-hosted server is older than this app
/// supports. It only ever looks at a custom server, and never blocks: an
/// unreachable server, or one that answers oddly, leaves the app as it is.
@MainActor
@Observable
final class ServerVersionMonitor {
    struct TooOld: Equatable {
        let found: String
        let minimum: String
    }

    private(set) var tooOld: TooOld?
    private(set) var isDismissed = false

    @ObservationIgnored private let session: URLSession
    @ObservationIgnored private let defaultBaseURL: String

    init(session: URLSession = .shared, defaultBaseURL: String = BissbilanzAPI.defaultBaseURL) {
        self.session = session
        self.defaultBaseURL = defaultBaseURL
    }

    var showsNotice: Bool {
        tooOld != nil && !isDismissed
    }

    func dismiss() {
        isDismissed = true
    }

    func check(baseURL: String) async {
        tooOld = nil
        isDismissed = false
        guard baseURL != defaultBaseURL else { return }
        let result = await ServerCheck.fetchVersion(baseURL: baseURL, session: session)
        guard !Task.isCancelled else { return }
        if case let .failure(.tooOld(found, minimum)) = result {
            tooOld = TooOld(found: found, minimum: minimum)
        }
    }
}
