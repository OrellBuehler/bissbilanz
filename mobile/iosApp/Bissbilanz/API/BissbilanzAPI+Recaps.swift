import Foundation

struct RecapYear: Decodable, Equatable, Identifiable, Sendable {
    let year: Int
    /// The running year, which only admins see; the server stores nothing of it.
    let preview: Bool

    var id: Int { year }
}

struct RecapsResponse: Decodable {
    let recaps: [RecapYear]
}

struct RecapShareUpdate: Encodable {
    let shareItems: [String]
}

extension BissbilanzAPI {
    func getRecaps() async throws -> [RecapYear] {
        let response: RecapsResponse = try await get("/api/recaps")
        return response.recaps
    }

    /// The response as the server sent it: the embedded page reads it, not the app.
    func getRecap(year: Int) async throws -> Data {
        var request = try URLRequest(url: makeURL("/api/recaps/\(year)"))
        request.cachePolicy = .reloadIgnoringLocalCacheData
        ErrorReporter.addBreadcrumb("GET /api/recaps/\(year)", category: "http")
        do {
            let (data, response) = try await executeRequestData(request)
            if response.statusCode == 404 { throw APIError.notFound }
            if response.statusCode >= 400 {
                throw APIError.serverError(response.statusCode, String(data: data, encoding: .utf8))
            }
            return data
        } catch {
            ErrorReporter.capture(error, context: Self.errorContext(for: request, error: error))
            throw error
        }
    }

    func updateRecapShare(year: Int, items: [String]) async throws {
        let _: EmptyResponse = try await patch("/api/recaps/\(year)", body: RecapShareUpdate(shareItems: items))
    }
}
