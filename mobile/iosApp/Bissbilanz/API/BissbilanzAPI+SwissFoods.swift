import Foundation

extension BissbilanzAPI {
    /// The server caps a query at 200 characters (`swissFoodSearchQuerySchema`),
    /// counted as JavaScript does: UTF-16 code units.
    nonisolated static let swissQueryLimit = 200

    /// The longest start of `query` the server takes: whole Unicode scalars,
    /// so a character outside the Basic Multilingual Plane is never split.
    nonisolated static func swissQuery(_ query: String) -> String {
        var kept = String.UnicodeScalarView()
        var units = 0
        for scalar in query.unicodeScalars {
            units += scalar.utf16.count
            guard units <= swissQueryLimit else { break }
            kept.append(scalar)
        }
        return String(kept)
    }

    /// `GET /api/swiss-foods/search`: generic foods of the Swiss Food
    /// Composition Database, in the server's order, names in `language`.
    func searchSwissFoods(query: String, language: String) async throws -> SwissFoodSearchResponse {
        let request = try swissFoodRequest("GET", "/api/swiss-foods/search", query: [
            URLQueryItem(name: "q", value: Self.swissQuery(query)),
            URLQueryItem(name: "lang", value: language),
        ])
        return try await performSwissFoodRequest(request)
    }

    /// `POST /api/swiss-foods/{id}/save`: the user's copy of the food, a new
    /// one (201) or the one they already have (200).
    func saveSwissFood(id: String, language: String) async throws -> Food {
        guard let encoded = id.addingPercentEncoding(withAllowedCharacters: .alphanumerics) else {
            throw APIError.badRequest("Invalid Swiss food id")
        }
        let request = try swissFoodRequest("POST", "/api/swiss-foods/\(encoded)/save", query: [
            URLQueryItem(name: "lang", value: language),
        ])
        let response: FoodResponse = try await performSwissFoodRequest(request)
        return response.food
    }

    private func swissFoodRequest(_ method: String, _ path: String, query: [URLQueryItem]) throws -> URLRequest {
        guard var components = URLComponents(string: "\(baseURL)\(path)") else {
            throw APIError.badRequest("Invalid URL: \(path)")
        }
        components.queryItems = query
        guard let url = components.url else {
            throw APIError.badRequest("Invalid URL: \(path)")
        }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.cachePolicy = .reloadIgnoringLocalCacheData
        return request
    }

    /// A refusal the server explains (a server without the routes, the rate
    /// limit, an outage of the database) leaves a breadcrumb and throws its
    /// `SwissFoodFailure`; any other status and an unreadable answer are
    /// reported. The breadcrumbs carry the path only, never the search term.
    private func performSwissFoodRequest<T: Decodable>(_ request: URLRequest) async throws -> T {
        let method = request.httpMethod ?? "GET"
        let path = request.url?.path ?? "?"
        ErrorReporter.addBreadcrumb("\(method) \(path)", category: "http")
        let (data, response) = try await executeRequestData(request)
        guard (200 ..< 300).contains(response.statusCode) else {
            let failure = SwissFoodFailure(
                status: response.statusCode,
                retryAfter: response.value(forHTTPHeaderField: "Retry-After")
            )
            if failure.isExpected {
                ErrorReporter.addBreadcrumb(
                    "Swiss food request refused",
                    category: "swiss-foods",
                    data: ["method": method, "endpoint": path, "status_code": response.statusCode]
                )
            } else {
                let error = APIError.serverError(response.statusCode, String(data: data, encoding: .utf8))
                ErrorReporter.capture(error, context: Self.errorContext(for: request, error: error))
            }
            throw failure
        }
        do {
            return try JSONDecoder().decode(T.self, from: data)
        } catch {
            let decodingError = APIError.decodingError(
                error,
                statusCode: response.statusCode,
                body: String(data: data, encoding: .utf8)
            )
            ErrorReporter.capture(decodingError, context: Self.errorContext(for: request, error: decodingError))
            throw decodingError
        }
    }
}
