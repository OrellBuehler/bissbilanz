@testable import Bissbilanz
import Foundation
import Testing

private final class SyncFixtureBundleToken {}

/// The server-generated sync fixtures (`tests/fixtures/sync`, written by
/// `tests/integration-db/sync-fixtures.test.ts` from the real route handlers and bundled
/// in place by `project.yml`). Every case goes through the app's own `BissbilanzAPI`
/// call against `StubURLProtocol` and must decode as many rows as the server sent,
/// including the `_future` variants (unknown keys, unknown extensible-enum values) and
/// the `_sparse` ones (every optional key left out). The synced tables then apply the
/// same payloads through their repository refresh, and the store must hold exactly as
/// many rows as the fixture: a row whose stored JSON no longer decodes is dropped
/// silently by the `compactMap` reads, which is what this count catches.
/// The web (`tests/shared-fixtures/sync-payloads.test.ts`) and Android
/// (`SyncPayloadFixturesTest`) suites read the same files.
@MainActor
struct SyncFixtureTests {
    private struct FixtureCase {
        let name: String
        let status: Int
        let count: Int
        let request: [String: Any]
        let body: Any

        var path: [String: String] {
            request["path"] as? [String: String] ?? [:]
        }

        var query: [String: String] {
            request["query"] as? [String: String] ?? [:]
        }

        func data() throws -> Data {
            try JSONSerialization.data(withJSONObject: body, options: [.fragmentsAllowed])
        }

        func json() throws -> String {
            try String(decoding: data(), as: UTF8.self)
        }
    }

    private struct Fixture {
        let schema: String?
        let cases: [FixtureCase]
    }

    private static func object(_ name: String) throws -> [String: Any] {
        guard let url = Bundle(for: SyncFixtureBundleToken.self).url(forResource: name, withExtension: "json") else {
            throw SharedFixtureError.missing(name)
        }
        guard let root = try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any] else {
            throw SharedFixtureError.malformed(name)
        }
        return root
    }

    private static func manifest() throws -> [String] {
        try object("sync-manifest")["responses"] as? [String] ?? []
    }

    private static func load(_ file: String) throws -> Fixture {
        let root = try object(String(file.dropLast(".json".count)))
        let rawCases = root["cases"] as? [[String: Any]] ?? []
        var cases: [FixtureCase] = []
        for raw in rawCases {
            cases.append(FixtureCase(
                name: raw["name"] as? String ?? "?",
                status: (raw["status"] as? NSNumber)?.intValue ?? 0,
                count: (raw["count"] as? NSNumber)?.intValue ?? -1,
                request: raw["request"] as? [String: Any] ?? [:],
                body: raw["body"] ?? NSNull()
            ))
        }
        return Fixture(schema: root["schema"] as? String, cases: cases)
    }

    private static func serverCase(_ file: String, _ name: String) throws -> FixtureCase {
        guard let found = try load(file).cases.first(where: { $0.name == name }) else {
            throw SharedFixtureError.malformed("\(file): no case \(name)")
        }
        return found
    }

    /// Rows the app's API call for this endpoint decodes from the case, nil when the
    /// file has no reader. Write responses are decoded with the type the `post`/`patch`
    /// helpers decode them into, with the same plain `JSONDecoder()`.
    private func decodedCount(_ file: String, _ fixtureCase: FixtureCase, _ harness: RepositoryHarness) async throws -> Int? {
        let api = harness.api
        let decoder = JSONDecoder()
        let payload = try fixtureCase.body is NSNull ? "" : fixtureCase.json()
        switch file {
        case "sync-response-delete-api-entries-id.json", "sync-response-delete-api-foods-id.json":
            return fixtureCase.body is NSNull ? 0 : -1
        case "sync-response-get-api-foods.json":
            harness.stub("GET", "/api/foods", json: payload)
            return try await api.getFoodsDelta(limit: 3).foods.count
        case "sync-response-get-api-foods-ids.json":
            harness.stub("GET", "/api/foods/ids", json: payload)
            return try await api.getFoodIds().count
        case "sync-response-get-api-foods-id.json":
            let id = fixtureCase.path["id"] ?? ""
            harness.stub("GET", "/api/foods/\(id)", json: payload)
            return try await api.getFood(id: id).id == id ? 1 : -1
        case "sync-response-get-api-recipes.json":
            harness.stub("GET", "/api/recipes", json: payload)
            return try await api.getRecipes().count
        case "sync-response-get-api-recipes-id.json":
            let id = fixtureCase.path["id"] ?? ""
            harness.stub("GET", "/api/recipes/\(id)", json: payload)
            return try await api.getRecipe(id: id).id == id ? 1 : -1
        case "sync-response-get-api-entries.json":
            harness.stub("GET", "/api/entries", json: payload)
            return try await api.getEntries(date: fixtureCase.query["date"] ?? "").count
        case "sync-response-get-api-entries-range.json":
            harness.stub("GET", "/api/entries/range", json: payload)
            return try await api.getEntriesRange(
                startDate: fixtureCase.query["startDate"] ?? "", endDate: fixtureCase.query["endDate"] ?? ""
            ).count
        case "sync-response-get-api-meal-types.json":
            harness.stub("GET", "/api/meal-types", json: payload)
            return try await api.getMealTypes().count
        case "sync-response-get-api-goals.json":
            harness.stub("GET", "/api/goals", json: payload)
            return try await api.getGoals() == nil ? 0 : 1
        case "sync-response-get-api-preferences.json":
            harness.stub("GET", "/api/preferences", json: payload)
            _ = try await api.getPreferencesResponse()
            return 1
        case "sync-response-get-api-weight.json":
            harness.stub("GET", "/api/weight", json: payload)
            return try await api.getWeightEntries().count
        case "sync-response-get-api-sleep.json":
            harness.stub("GET", "/api/sleep", json: payload)
            return try await api.getSleepEntries().count
        case "sync-response-get-api-fasts.json":
            harness.stub("GET", "/api/fasts", json: payload)
            return try await api.listFastingSessions().count
        case "sync-response-get-api-supplements.json":
            harness.stub("GET", "/api/supplements", json: payload)
            return try await api.getSupplements(all: true).count
        case "sync-response-get-api-supplements-date-checklist.json":
            let date = fixtureCase.path["date"] ?? ""
            harness.stub("GET", "/api/supplements/\(date)/checklist", json: payload)
            return try await api.getSupplementChecklist(date: date).count
        case "sync-response-get-api-supplements-history.json":
            harness.stub("GET", "/api/supplements/history", json: payload)
            return try await api.getSupplementHistory(
                startDate: fixtureCase.query["from"] ?? "", endDate: fixtureCase.query["to"] ?? ""
            ).count
        case "sync-response-get-api-day-properties.json":
            harness.stub("GET", "/api/day-properties", json: payload)
            return try await api.getDayProperties(date: fixtureCase.query["date"] ?? "") == nil ? 0 : 1
        case "sync-response-get-api-day-properties-range.json":
            harness.stub("GET", "/api/day-properties", json: payload)
            return try await api.getDayPropertiesRange(
                startDate: fixtureCase.query["startDate"] ?? "", endDate: fixtureCase.query["endDate"] ?? ""
            ).count
        case "sync-response-get-api-favorites.json":
            harness.stub("GET", "/api/favorites", json: payload)
            let favorites = try await api.getFavorites()
            return (favorites.foods?.count ?? 0) + (favorites.recipes?.count ?? 0)
        case "sync-response-get-api-reminders.json":
            harness.stub("GET", "/api/reminders", json: payload)
            return try await api.getReminders().count
        case "sync-response-post-api-entries.json", "sync-response-patch-api-entries-id.json":
            _ = try decoder.decode(EntryResponse.self, from: fixtureCase.data())
            return 1
        case "sync-response-post-api-foods.json", "sync-response-patch-api-foods-id.json":
            _ = try decoder.decode(FoodResponse.self, from: fixtureCase.data())
            return 1
        case "sync-response-post-api-recipes.json":
            _ = try decoder.decode(RecipeResponse.self, from: fixtureCase.data())
            return 1
        case "sync-response-post-api-weight.json":
            _ = try decoder.decode(WeightEntryResponse.self, from: fixtureCase.data())
            return 1
        case "sync-response-post-api-sleep.json":
            _ = try decoder.decode(SleepEntryResponse.self, from: fixtureCase.data())
            return 1
        case "sync-response-post-api-supplements-id-log.json":
            _ = try decoder.decode(SupplementLogResponse.self, from: fixtureCase.data())
            return 1
        case "sync-response-post-api-meal-types.json":
            _ = try decoder.decode(MealTypeResponse.self, from: fixtureCase.data())
            return 1
        case "sync-response-put-api-day-properties.json":
            return try decoder.decode(DayPropertiesResponse.self, from: fixtureCase.data()).properties == nil ? 0 : 1
        case "sync-response-post-api-goals.json":
            return try decoder.decode(GoalsResponse.self, from: fixtureCase.data()).goals == nil ? 0 : 1
        case "sync-response-patch-api-preferences.json":
            _ = try decoder.decode(PreferencesResponse.self, from: fixtureCase.data())
            return 1
        case "sync-response-post-api-fasts.json":
            _ = try decoder.decode(FastingSessionResponse.self, from: fixtureCase.data())
            return 1
        default:
            return nil
        }
    }

    /// Rows a repository holds after refreshing from the case into an empty store, nil
    /// for files no repository refresh reads.
    private func appliedCount(_ file: String, _ fixtureCase: FixtureCase) async throws -> Int? {
        let harness = try RepositoryHarness()
        let payload = try fixtureCase.body is NSNull ? "" : fixtureCase.json()
        switch file {
        case "sync-response-get-api-entries.json":
            let date = fixtureCase.query["date"] ?? ""
            harness.stub("GET", "/api/entries", json: payload)
            let repo = harness.entryRepository
            try await repo.refresh(date: date)
            return repo.entries(date: date).count
        case "sync-response-get-api-foods.json":
            guard fixtureCase.query["barcode"] == nil else { return nil }
            let ids = try Self.serverCase("sync-response-get-api-foods-ids.json", fixtureCase.name == "empty" ? "empty" : "ids")
            let idsPayload = try ids.json()
            harness.stub("GET", "/api/foods", json: payload)
            harness.stub("GET", "/api/foods/ids", json: idsPayload)
            let repo = harness.foodRepository
            try await repo.mirrorAll(pageSize: 1000, maxPages: 1)
            return repo.allLocalFoods().count
        case "sync-response-get-api-recipes.json":
            harness.stub("GET", "/api/recipes", json: payload)
            let repo = harness.recipeRepository
            try await repo.refresh()
            return repo.recipes().count
        case "sync-response-get-api-weight.json":
            harness.stub("GET", "/api/weight", json: payload)
            let repo = harness.weightRepository
            try await repo.refresh()
            return repo.entries().count
        case "sync-response-get-api-sleep.json":
            harness.stub("GET", "/api/sleep", json: payload)
            let repo = harness.sleepRepository
            try await repo.refresh()
            return repo.entries().count
        case "sync-response-get-api-supplements.json":
            harness.stub("GET", "/api/supplements", json: payload)
            let repo = harness.supplementRepository
            try await repo.refresh()
            return repo.supplements().count
        case "sync-response-get-api-reminders.json":
            harness.stub("GET", "/api/reminders", json: payload)
            let repo = harness.reminderRepository
            try await repo.refresh()
            return repo.reminders().count
        case "sync-response-get-api-goals.json":
            harness.stub("GET", "/api/goals", json: payload)
            let repo = harness.goalsRepository
            try await repo.refresh()
            return repo.goals() == nil ? 0 : 1
        default:
            return nil
        }
    }

    @Test("Every sync fixture decodes through the app's API calls with the server's row count")
    func everyFixtureDecodes() async throws {
        let harness = try RepositoryHarness()
        var failures: [String] = []
        for file in try Self.manifest() {
            let fixture = try Self.load(file)
            for fixtureCase in fixture.cases where fixtureCase.status < 300 {
                do {
                    guard let count = try await decodedCount(file, fixtureCase, harness) else {
                        failures.append("\(file): no reader")
                        break
                    }
                    if count != fixtureCase.count {
                        failures.append("\(file) \(fixtureCase.name): decoded \(count) rows, the server sent \(fixtureCase.count)")
                    }
                } catch {
                    failures.append("\(file) \(fixtureCase.name): \(error)")
                }
            }
        }
        #expect(failures.isEmpty, "Swift cannot decode the sync fixtures:\n\(failures.joined(separator: "\n"))")
    }

    @Test("Refreshing a synced table from a fixture stores every row the server sent")
    func everyRefreshStoresEveryRow() async throws {
        var failures: [String] = []
        var applied = 0
        for file in try Self.manifest() {
            for fixtureCase in try Self.load(file).cases where fixtureCase.status < 300 {
                do {
                    guard let count = try await appliedCount(file, fixtureCase) else { continue }
                    applied += 1
                    if count != fixtureCase.count {
                        failures.append("\(file) \(fixtureCase.name): stored \(count) rows, the server sent \(fixtureCase.count)")
                    }
                } catch {
                    failures.append("\(file) \(fixtureCase.name): \(error)")
                }
            }
        }
        #expect(applied > 0)
        #expect(failures.isEmpty, "Swift dropped synced rows:\n\(failures.joined(separator: "\n"))")
    }

    @Test("Recipe macros are whole-recipe totals, entry-embedded ones per serving")
    func recipeMacroSemantics() throws {
        let decoder = JSONDecoder()
        let recipes = try decoder.decode(
            RecipesResponse.self,
            from: Self.serverCase("sync-response-get-api-recipes.json", "list").data()
        ).recipes
        let entries = try decoder.decode(
            EntriesResponse.self,
            from: Self.serverCase("sync-response-get-api-entries.json", "day").data()
        ).entries
        let recipeEntries = entries.filter { $0.recipeId != nil }
        #expect(!recipeEntries.isEmpty)
        for entry in recipeEntries {
            let recipe = try #require(recipes.first(where: { $0.id == entry.recipeId }))
            let perServing = try #require(entry.calories)
            let whole = try #require(recipe.calories)
            #expect(abs(perServing * recipe.totalServings - whole) <= 0.05 * recipe.totalServings)
        }
    }

    @Test("The server answers a lowercase meal type in its canonical casing")
    func mealTypeCasing() throws {
        let created = try JSONDecoder().decode(
            EntryResponse.self,
            from: Self.serverCase("sync-response-post-api-entries.json", "food_entry").data()
        )
        #expect(created.entry.mealType == "Breakfast")
    }

    // MARK: - Requests (sync-requests.json)

    private struct RequestCase {
        let name: String
        let operation: String
        let id: String
        let body: [String: Any]?
        let diverges: Bool
    }

    private static func requestCases() throws -> [RequestCase] {
        let raw = try object("sync-requests")["cases"] as? [[String: Any]] ?? []
        return raw.map { item in
            let divergences = item["divergences"] as? [[String: Any]] ?? []
            return RequestCase(
                name: item["name"] as? String ?? "?",
                operation: item["operation"] as? String ?? "",
                id: (item["path"] as? [String: String])?["id"] ?? "",
                body: item["body"] as? [String: Any],
                diverges: divergences.contains { ($0["platform"] as? String) == SharedFixtures.platform }
            )
        }
    }

    /// The server's own answer to an operation: the first case of its generated response fixture.
    private static func serverReply(_ operation: String) throws -> FixtureCase {
        let parts = operation.split(separator: " ").map(String.init)
        let slug = parts[1].dropFirst()
            .replacingOccurrences(of: "{", with: "")
            .replacingOccurrences(of: "}", with: "")
            .replacingOccurrences(of: "/", with: "-")
        guard let first = try load("sync-response-\(parts[0].lowercased())-\(slug).json").cases.first else {
            throw SharedFixtureError.malformed("no reply for \(operation)")
        }
        return first
    }

    private static func storedFood(id: String) throws -> [String: Any] {
        let stored = try load("sync-response-get-api-foods-id.json").cases
            .compactMap { ($0.body as? [String: Any])?["food"] as? [String: Any] }
            .first { ($0["id"] as? String) == id }
        guard let stored else {
            throw SharedFixtureError.malformed("no stored food \(id)")
        }
        return stored
    }

    /// The app edits a food by uploading the whole stored food with the user's changes on top.
    private static func editedFood(id: String, changes: [String: Any]) throws -> FoodCreate {
        var merged = try storedFood(id: id)
        for (key, value) in changes {
            merged[key] = value
        }
        return try JSONDecoder().decode(FoodCreate.self, from: JSONSerialization.data(withJSONObject: merged))
    }

    /// The body the app's API call put on the wire for one request case, nil for a DELETE.
    private func send(_ request: RequestCase, _ harness: RepositoryHarness) async throws -> [String: Any]? {
        let parts = request.operation.split(separator: " ").map(String.init)
        let method = parts[0]
        let path = parts[1].replacingOccurrences(of: "{id}", with: request.id)
        let reply = try Self.serverReply(request.operation)
        let replyJSON = try reply.body is NSNull ? "" : reply.json()
        harness.stub(method, path, status: reply.status, json: replyJSON)
        let decoder = JSONDecoder()
        let body = try request.body.map { try JSONSerialization.data(withJSONObject: $0) } ?? Data()
        switch request.operation {
        case "POST /api/entries":
            _ = try await harness.api.createEntry(decoder.decode(EntryCreate.self, from: body))
        case "PATCH /api/entries/{id}":
            _ = try await harness.api.updateEntry(id: request.id, decoder.decode(EntryUpdate.self, from: body))
        case "DELETE /api/entries/{id}":
            try await harness.api.deleteEntry(id: request.id)
        case "POST /api/foods":
            _ = try await harness.api.createFood(decoder.decode(FoodCreate.self, from: body))
        case "PATCH /api/foods/{id}":
            _ = try await harness.api.updateFood(id: request.id, Self.editedFood(id: request.id, changes: request.body ?? [:]))
        case "DELETE /api/foods/{id}":
            try await harness.api.deleteFood(id: request.id)
        default:
            throw SharedFixtureError.malformed("no Swift writer for \(request.operation)")
        }
        #expect(harness.recordedRequests.last == "\(method) \(path)")
        guard method != "DELETE", let sent = harness.recordedBodies(method, path).last else { return nil }
        return try JSONSerialization.jsonObject(with: sent) as? [String: Any]
    }

    /// A key the fixture does not name passes only when it resends the stored value unchanged.
    private static func mismatches(
        _ sent: [String: Any],
        _ expected: [String: Any],
        patch: Bool,
        unchanged: [String: Any]
    ) -> [String] {
        var out: [String] = []
        for (key, value) in expected {
            let actual = sent[key]
            if patch, value is NSNull, actual == nil {
                out.append("\(key): left out instead of null")
            } else if !same(actual, value) {
                out.append("\(key): sent \(String(describing: actual)), expected \(value)")
            }
        }
        for (key, value) in sent where expected[key] == nil && !(value is NSNull) {
            if !same(value, unchanged[key] ?? NSNull()) {
                out.append("\(key): sent \(value), the fixture does not")
            }
        }
        return out
    }

    private static func same(_ actual: Any?, _ expected: Any) -> Bool {
        if expected is NSNull {
            return actual == nil || actual is NSNull
        }
        if let expectedString = expected as? String {
            return (actual as? String) == expectedString
        }
        if let expectedNumber = expected as? NSNumber, let actualNumber = actual as? NSNumber {
            return expectedNumber.doubleValue == actualNumber.doubleValue
        }
        if let actual {
            return NSArray(array: [actual]).isEqual(to: [expected])
        }
        return false
    }

    @Test("Every entry and food write sends what sync-requests.json says")
    func requests() async throws {
        let harness = try RepositoryHarness()
        var failures: [String] = []
        for request in try Self.requestCases() {
            do {
                let problems: [String]
                if let sent = try await send(request, harness), let expected = request.body {
                    let isFoodEdit = request.operation == "PATCH /api/foods/{id}"
                    let unchanged = try isFoodEdit ? Self.storedFood(id: request.id) : [:]
                    problems = Self.mismatches(
                        sent, expected, patch: request.operation.hasPrefix("PATCH"), unchanged: unchanged
                    )
                } else if request.body != nil {
                    problems = ["nothing was sent"]
                } else {
                    problems = []
                }
                if request.diverges, problems.isEmpty {
                    failures.append("\(request.name): matches now, drop its swift divergence")
                } else if !request.diverges {
                    failures.append(contentsOf: problems.map { "\(request.name): \($0)" })
                }
            } catch {
                failures.append("\(request.name): \(error)")
            }
        }
        #expect(failures.isEmpty, "Swift requests diverged from sync-requests.json:\n\(failures.joined(separator: "\n"))")
    }
}
