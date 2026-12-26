import Foundation

struct TrainingSessionsPage: Decodable {
    let sessions: [TrainingSession]
    let nextBefore: String?
}

struct TrainingExercisesResponse: Decodable {
    let exercises: [TrainingExercise]
}

/// The body of `PUT /api/training/sessions/{id}`: the row without what the server adds.
struct TrainingSessionBody: Codable {
    let date: String
    let startedAt: String
    let endedAt: String?
    let netKcal: Int?
    let doc: TrainingSessionDoc

    init(_ session: TrainingSession) {
        date = session.date
        startedAt = session.startedAt
        endedAt = session.endedAt
        netKcal = session.netKcal
        doc = session.doc
    }
}

/// The body of `PUT /api/training/exercises/{id}`.
struct TrainingExerciseBody: Codable {
    let name: String
    let archived: Bool
    let doc: TrainingExerciseDoc

    init(_ exercise: TrainingExercise) {
        name = exercise.name
        archived = exercise.archived
        doc = exercise.doc
    }
}

/// A document of any kind as the server sent it, for storing it unchanged.
struct TrainingDocumentRow {
    let kind: TrainingKind
    let id: String
    let date: String?
    let startedAt: String?
    let jsonData: Data

    init?(kind: TrainingKind, json: [String: Any]) {
        guard let id = json["id"] as? String, let data = try? JSONSerialization.data(withJSONObject: json) else {
            return nil
        }
        self.kind = kind
        self.id = id
        date = json["date"] as? String
        startedAt = json["startedAt"] as? String
        jsonData = data
    }

    /// The request body of a stored row of any kind.
    static func requestBody(of jsonData: Data) throws -> Data {
        guard var json = try JSONSerialization.jsonObject(with: jsonData) as? [String: Any] else {
            throw CocoaError(.coderReadCorrupt)
        }
        for field in ["id", "createdAt", "updatedAt"] {
            json[field] = nil
        }
        return try JSONSerialization.data(withJSONObject: json)
    }
}

/// The documents of the training module. Each is written as a whole under the id the client chose.
extension BissbilanzAPI {
    private static let trainingPageSize = 100

    /// Every workout from the day `from` on (all without it), newest first, a running one included.
    func trainingSessions(from: String? = nil) async throws -> [TrainingSession] {
        var sessions: [TrainingSession] = []
        var before: String?
        repeat {
            let page: TrainingSessionsPage = try await get(
                "/api/training/sessions", params: Self.trainingPage(from: from, before: before)
            )
            sessions += page.sessions
            before = page.nextBefore
        } while before != nil
        return sessions
    }

    func trainingExercises() async throws -> [TrainingExercise] {
        let response: TrainingExercisesResponse = try await get("/api/training/exercises")
        return response.exercises
    }

    /// Every document of `kind`, the fields this build does not know included.
    func trainingRows(_ kind: TrainingKind) async throws -> [TrainingDocumentRow] {
        var rows: [TrainingDocumentRow] = []
        var before: String?
        repeat {
            var components = URLComponents(url: try makeURL("/api/training/\(kind.path)"), resolvingAgainstBaseURL: false)
            if kind == .session {
                components?.queryItems = Self.trainingPage(from: nil, before: before)
                    .map { URLQueryItem(name: $0.key, value: $0.value) }
            }
            guard let url = components?.url else { throw APIError.badRequest("Invalid URL: \(kind.path)") }
            var request = URLRequest(url: url)
            request.cachePolicy = .reloadIgnoringLocalCacheData
            let (data, response) = try await executeRequestData(request)
            // Reports a refusal the way every other call does, and reads nothing else.
            let _: EmptyResponse = try decodeResponse(data, response)
            guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let page = json[kind.path] as? [[String: Any]]
            else { throw CocoaError(.coderReadCorrupt) }
            let read = page.compactMap { TrainingDocumentRow(kind: kind, json: $0) }
            guard read.count == page.count else { throw CocoaError(.coderReadCorrupt) }
            rows += read
            before = json["nextBefore"] as? String
        } while before != nil
        return rows
    }

    /// Creates the document or replaces it; `body` is its request body as JSON.
    func putTraining(
        _ kind: TrainingKind,
        id: String,
        body: Data,
        idempotencyKey: String? = nil,
        clientEditedAt: String? = nil
    ) async throws {
        var request = URLRequest(url: try makeURL("/api/training/\(kind.path)/\(id)"))
        request.httpMethod = "PUT"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = body
        applySyncHeaders(&request, idempotencyKey: idempotencyKey, clientEditedAt: clientEditedAt)
        let _: EmptyResponse = try await performRequest(request)
    }

    func deleteTraining(
        _ kind: TrainingKind,
        id: String,
        idempotencyKey: String? = nil,
        clientEditedAt: String? = nil
    ) async throws {
        try await deleteRequest(
            "/api/training/\(kind.path)/\(id)", idempotencyKey: idempotencyKey, clientEditedAt: clientEditedAt
        )
    }

    private static func trainingPage(from: String?, before: String?) -> [String: String] {
        var params = ["limit": String(trainingPageSize)]
        params["from"] = from
        params["before"] = before
        return params
    }
}
