import Foundation

struct WidgetInstallationUpsert: Encodable, Sendable {
    /// Hex; `nil` tells the server this device has no push token.
    let pushToken: String?
    let environment: String
    let bundleId: String?

    enum CodingKeys: String, CodingKey {
        case pushToken
        case environment
        case bundleId
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(pushToken, forKey: .pushToken)
        try container.encode(environment, forKey: .environment)
        try container.encodeIfPresent(bundleId, forKey: .bundleId)
    }
}

struct WidgetInstallationResponse: Codable, Sendable {
    let installationId: String
    let hasPushToken: Bool
    /// Whether the server sends widget pushes at all (an APNs key is configured).
    let pushEnabled: Bool
}

extension BissbilanzAPI {
    func saveWidgetInstallation(id: String, _ body: WidgetInstallationUpsert) async throws -> WidgetInstallationResponse {
        try await put("/api/widgets/installations/\(id)", body: body)
    }

    func mintWidgetToken(installationId: String) async throws -> WidgetTokenResponse {
        try await post("/api/widgets/installations/\(installationId)/token", body: [String: String]())
    }
}
