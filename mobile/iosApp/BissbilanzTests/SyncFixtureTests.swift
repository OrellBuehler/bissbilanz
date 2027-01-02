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
/// same payloads through their repository refresh: the store must hold exactly as many
/// rows as the fixture (a row whose stored JSON no longer decodes is dropped silently by
/// the `compactMap` reads), and every field the server sent must come back from the
/// stored model, encoded the way `LocalStoreCoding` stores it, unless `notStored` gives
/// the reason (the generator fails on a field the spec does not declare). Each
/// generated error response (404, 409, 400) goes through the real `SyncManager` drain.
/// The web (`tests/shared-fixtures/sync-payloads.test.ts`) and Android
/// (`SyncPayloadFixturesTest`, `SyncRefreshFixturesTest`, `SyncWriteFixturesTest`)
/// suites read the same files.
@MainActor
struct SyncFixtureTests {
    private struct FixtureCase {
        let name: String
        let variant: String
        let status: Int
        let count: Int
        let request: [String: Any]
        let headers: [String: String]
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
        let operation: String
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
                variant: raw["variant"] as? String ?? "?",
                status: (raw["status"] as? NSNumber)?.intValue ?? 0,
                count: (raw["count"] as? NSNumber)?.intValue ?? -1,
                request: raw["request"] as? [String: Any] ?? [:],
                headers: raw["headers"] as? [String: String] ?? [:],
                body: raw["body"] ?? NSNull()
            ))
        }
        return Fixture(operation: root["operation"] as? String ?? "", schema: root["schema"] as? String, cases: cases)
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
        case "sync-response-delete-api-entries-id.json", "sync-response-delete-api-foods-id.json",
             "sync-response-delete-api-recipes-id.json", "sync-response-delete-api-weight-id.json",
             "sync-response-delete-api-sleep-id.json", "sync-response-delete-api-fasts-id.json",
             "sync-response-delete-api-supplements-id.json", "sync-response-delete-api-supplements-id-log-date.json",
             "sync-response-delete-api-day-properties.json", "sync-response-delete-api-reminders-id.json",
             "sync-response-delete-api-meal-plan-id.json", "sync-response-delete-api-shopping-items-id.json",
             "sync-response-delete-api-training-sessions-id.json":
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
        case "sync-response-get-api-meal-plan.json":
            harness.stub("GET", "/api/meal-plan", json: payload)
            return try await api.getMealPlan(
                from: fixtureCase.query["from"] ?? "", to: fixtureCase.query["to"] ?? ""
            ).count
        case "sync-response-get-api-shopping.json":
            harness.stub("GET", "/api/shopping", json: payload)
            return try await api.getShoppingList().items.count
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
        case "sync-response-get-api-training-sessions.json":
            Self.stubSessions(harness, payload)
            return try await api.trainingSessions().count
        case "sync-response-get-api-training-exercises.json":
            harness.stub("GET", "/api/training/exercises", json: payload)
            return try await api.trainingExercises().count
        case "sync-response-put-api-training-sessions-id.json":
            _ = try decoder.decode([String: TrainingSession].self, from: Self.row(of: fixtureCase, "session"))
            return 1
        case "sync-response-put-api-training-exercises-id.json":
            _ = try decoder.decode([String: TrainingExercise].self, from: Self.row(of: fixtureCase, "exercise"))
            return 1
        case "sync-response-post-api-entries.json", "sync-response-patch-api-entries-id.json":
            _ = try decoder.decode(EntryResponse.self, from: fixtureCase.data())
            return 1
        case "sync-response-post-api-foods.json", "sync-response-patch-api-foods-id.json":
            _ = try decoder.decode(FoodResponse.self, from: fixtureCase.data())
            return 1
        case "sync-response-post-api-recipes.json", "sync-response-patch-api-recipes-id.json":
            _ = try decoder.decode(RecipeResponse.self, from: fixtureCase.data())
            return 1
        case "sync-response-put-api-foods-id-labels.json", "sync-response-put-api-recipes-id-labels.json":
            return try decoder.decode(FoodLabelsSetResponse.self, from: fixtureCase.data()).labels.count
        case "sync-response-post-api-weight.json", "sync-response-patch-api-weight-id.json":
            _ = try decoder.decode(WeightEntryResponse.self, from: fixtureCase.data())
            return 1
        case "sync-response-post-api-sleep.json", "sync-response-patch-api-sleep-id.json":
            _ = try decoder.decode(SleepEntryResponse.self, from: fixtureCase.data())
            return 1
        case "sync-response-post-api-supplements.json", "sync-response-patch-api-supplements-id.json":
            _ = try decoder.decode(SupplementResponse.self, from: fixtureCase.data())
            return 1
        case "sync-response-post-api-reminders.json", "sync-response-patch-api-reminders-id.json":
            _ = try decoder.decode(ReminderResponse.self, from: fixtureCase.data())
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
        case "sync-response-post-api-fasts.json", "sync-response-patch-api-fasts-id.json":
            _ = try decoder.decode(FastingSessionResponse.self, from: fixtureCase.data())
            return 1
        case "sync-response-post-api-meal-plan.json", "sync-response-patch-api-meal-plan-id.json":
            _ = try decoder.decode(PlannedMealResponse.self, from: fixtureCase.data())
            return 1
        case "sync-response-post-api-shopping-items.json", "sync-response-patch-api-shopping-items-id.json":
            _ = try decoder.decode(ShoppingItemResponse.self, from: fixtureCase.data())
            return 1
        case "sync-response-put-api-shopping-prefs.json":
            _ = try decoder.decode(ShoppingPrefResponse.self, from: fixtureCase.data())
            return 1
        default:
            return nil
        }
    }

    /// Answers one page of workouts and then an empty one, whatever the page says comes next.
    private static func stubSessions(_ harness: RepositoryHarness, _ payload: String) {
        harness.stubSequence("GET", "/api/training/sessions", [(200, payload, [:])])
        harness.stub("GET", "/api/training/sessions", json: #"{"sessions": [], "nextBefore": null}"#)
    }

    /// The row of a write response alone, without the unknown keys beside it.
    private static func row(of fixtureCase: FixtureCase, _ key: String) throws -> Data {
        let body = fixtureCase.body as? [String: Any]
        return try JSONSerialization.data(withJSONObject: [key: body?[key] ?? NSNull()])
    }

    /// What a repository holds after refreshing from a case into an empty store.
    private struct Stored {
        /// The Swift model, the prefix of a `notStored` entry.
        let model: String
        /// The response key the rows come under.
        let key: String
        let rows: [Any]
    }

    /// Fields a repository does not keep, as "Model:path", each with its reason.
    private static let notStored: [String: String] = [
        "Goals:userId": "the goals row is the signed-in user's own",
        "Goals:updatedAt": "goals carry no last-write-wins stamp locally; the queue stamps the edit time",
        "Supplement:lastRemindedAt": "the server's web push marker; the app schedules its own notifications and never sends it",
        "Reminder:lastRemindedAt": "the server's web push marker; the app schedules its own notifications and never sends it"
    ]

    private static func encoded(_ value: some Encodable) throws -> Any {
        try JSONSerialization.jsonObject(with: JSONEncoder().encode(value), options: [.fragmentsAllowed])
    }

    /// The models a repository holds after refreshing from the case into an empty store,
    /// encoded the way `LocalStoreCoding` stores them; nil for files no refresh reads.
    private func storedRows(_ file: String, _ fixtureCase: FixtureCase) async throws -> Stored? {
        let harness = try RepositoryHarness()
        let payload = try fixtureCase.body is NSNull ? "" : fixtureCase.json()
        switch file {
        case "sync-response-get-api-entries.json":
            let date = fixtureCase.query["date"] ?? ""
            harness.stub("GET", "/api/entries", json: payload)
            let repo = harness.entryRepository
            try await repo.refresh(date: date)
            return try Stored(model: "Entry", key: "entries", rows: repo.entries(date: date).map { try Self.encoded($0) })
        case "sync-response-get-api-foods.json":
            guard fixtureCase.query["barcode"] == nil else { return nil }
            let ids = try Self.serverCase("sync-response-get-api-foods-ids.json", fixtureCase.name == "empty" ? "empty" : "ids")
            let idsPayload = try ids.json()
            harness.stub("GET", "/api/foods", json: payload)
            harness.stub("GET", "/api/foods/ids", json: idsPayload)
            let repo = harness.foodRepository
            try await repo.mirrorAll(pageSize: 1000, maxPages: 1)
            return try Stored(model: "Food", key: "foods", rows: repo.allLocalFoods().map { try Self.encoded($0) })
        case "sync-response-get-api-recipes.json":
            harness.stub("GET", "/api/recipes", json: payload)
            let repo = harness.recipeRepository
            try await repo.refresh()
            return try Stored(model: "Recipe", key: "recipes", rows: repo.recipes().map { try Self.encoded($0) })
        case "sync-response-get-api-weight.json":
            harness.stub("GET", "/api/weight", json: payload)
            let repo = harness.weightRepository
            try await repo.refresh()
            return try Stored(model: "WeightEntry", key: "entries", rows: repo.entries().map { try Self.encoded($0) })
        case "sync-response-get-api-sleep.json":
            harness.stub("GET", "/api/sleep", json: payload)
            let repo = harness.sleepRepository
            try await repo.refresh()
            return try Stored(model: "SleepEntry", key: "entries", rows: repo.entries().map { try Self.encoded($0) })
        case "sync-response-get-api-supplements.json":
            harness.stub("GET", "/api/supplements", json: payload)
            let repo = harness.supplementRepository
            try await repo.refresh()
            return try Stored(model: "Supplement", key: "supplements", rows: repo.supplements().map { try Self.encoded($0) })
        case "sync-response-get-api-reminders.json":
            harness.stub("GET", "/api/reminders", json: payload)
            let repo = harness.reminderRepository
            try await repo.refresh()
            return try Stored(model: "Reminder", key: "reminders", rows: repo.reminders().map { try Self.encoded($0) })
        case "sync-response-get-api-meal-plan.json":
            let from = fixtureCase.query["from"] ?? ""
            let to = fixtureCase.query["to"] ?? ""
            harness.stub("GET", "/api/meal-plan", json: payload)
            let repo = harness.mealPlanRepository
            try await repo.refresh(from: from, to: to)
            return try Stored(
                model: "PlannedMeal", key: "meals",
                rows: repo.meals(from: from, to: to).map { try Self.encoded($0) }
            )
        case "sync-response-get-api-shopping.json":
            harness.stub("GET", "/api/shopping", json: payload)
            let repo = harness.shoppingRepository
            try await repo.refresh()
            return try Stored(model: "ShoppingItem", key: "items", rows: repo.items().map { try Self.encoded($0) })
        case "sync-response-get-api-training-sessions.json":
            Self.stubSessions(harness, payload)
            harness.stub("GET", "/api/training/exercises", json: #"{"exercises": []}"#)
            let repo = harness.trainingRepository
            try await repo.refresh()
            let rows = try (repo.sessions ?? []).map { try Self.encoded($0) }
            return Stored(model: "TrainingSession", key: "sessions", rows: rows)
        case "sync-response-get-api-training-exercises.json":
            harness.stub("GET", "/api/training/sessions", json: #"{"sessions": [], "nextBefore": null}"#)
            harness.stub("GET", "/api/training/exercises", json: payload)
            let repo = harness.trainingRepository
            try await repo.refresh()
            let rows = try (repo.exercises ?? []).map { try Self.encoded($0) }
            return Stored(model: "TrainingExercise", key: "exercises", rows: rows)
        case "sync-response-get-api-goals.json":
            harness.stub("GET", "/api/goals", json: payload)
            let repo = harness.goalsRepository
            try await repo.refresh()
            guard let goals = repo.goals() else { return Stored(model: "Goals", key: "goals", rows: []) }
            let row = try Self.encoded(goals)
            return Stored(model: "Goals", key: "goals", rows: [row])
        default:
            return nil
        }
    }

    private static func rowId(_ row: Any, _ model: String) -> String {
        (row as? [String: Any])?["id"] as? String ?? model
    }

    /// Every field of `sent` that `stored` lost or changed, by path; numbers within a
    /// relative 1e-6, null equal to absent.
    private static func differences(
        _ sent: Any, _ stored: Any?, _ path: String, skip: Set<String>, used: inout Set<String>
    ) -> [String] {
        if sent is NSNull {
            return []
        }
        if skip.contains(path) {
            used.insert(path)
            return []
        }
        guard let stored, !(stored is NSNull) else {
            return ["\(path) not stored (sent \(sent))"]
        }
        if let object = sent as? [String: Any] {
            guard let other = stored as? [String: Any] else {
                return ["\(path) stored as \(stored)"]
            }
            var out: [String] = []
            for (key, value) in object where key != "zzFutureField" {
                let child = path.isEmpty ? key : "\(path).\(key)"
                out += differences(value, other[key], child, skip: skip, used: &used)
            }
            return out
        }
        if let list = sent as? [Any] {
            guard let other = stored as? [Any], other.count == list.count else {
                return ["\(path) stored as \(stored), sent \(list.count) elements"]
            }
            var out: [String] = []
            for (index, value) in list.enumerated() {
                out += differences(value, other[index], "\(path)[]", skip: skip, used: &used)
            }
            return out
        }
        if let string = sent as? String {
            return (stored as? String) == string ? [] : ["\(path) stored as \(stored), sent \(string)"]
        }
        if let number = sent as? NSNumber, let other = stored as? NSNumber {
            let value = number.doubleValue
            let close = abs(value - other.doubleValue) <= 1e-6 * max(1, abs(value))
            return close ? [] : ["\(path) stored as \(other), sent \(number)"]
        }
        return ["\(path) stored as \(stored), sent \(sent)"]
    }

    /// The fields of a server case's rows the store lost or changed; records the
    /// `notStored` entries it used in `usedEntries`.
    private static func fieldDifferences(
        _ fixtureCase: FixtureCase, _ stored: Stored, usedEntries: inout Set<String>
    ) -> [String] {
        let value = (fixtureCase.body as? [String: Any])?[stored.key]
        let sent: [Any]
        if let list = value as? [Any] {
            sent = list
        } else if let value, !(value is NSNull) {
            sent = [value]
        } else {
            sent = []
        }
        let modelPrefix = "\(stored.model):"
        let skip = Set(notStored.keys.filter { $0.hasPrefix(modelPrefix) }.map { String($0.dropFirst(modelPrefix.count)) })
        var out: [String] = []
        for item in sent {
            let id = rowId(item, stored.model)
            guard let row = stored.rows.first(where: { rowId($0, stored.model) == id }) else {
                out.append("\(stored.model) \(id) not stored")
                continue
            }
            var used: Set<String> = []
            out += differences(item, row, "", skip: skip, used: &used).map { "\(stored.model) \(id): \($0)" }
            for path in used where notStored[modelPrefix + path] != nil {
                usedEntries.insert(modelPrefix + path)
            }
        }
        return out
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

    /// `value` with every `kind` key set to `kind`.
    private static func withKind(_ value: Any, _ kind: String) -> Any {
        if let object = value as? [String: Any] {
            var out: [String: Any] = [:]
            for (key, item) in object {
                out[key] = key == "kind" ? kind : withKind(item, kind)
            }
            return out
        }
        if let list = value as? [Any] {
            return list.map { withKind($0, kind) }
        }
        return value
    }

    private static func json(_ value: Any) throws -> String {
        try String(decoding: JSONSerialization.data(withJSONObject: value), as: UTF8.self)
    }

    @Test("A food page and a supplement list with an unknown food kind still decode every row")
    func unknownFoodKindDecodes() async throws {
        let harness = try RepositoryHarness()
        let foods = try Self.serverCase("sync-response-get-api-foods.json", "list")
        let foodsPayload = try Self.json(Self.withKind(foods.body, "something-new"))
        harness.stub("GET", "/api/foods", json: foodsPayload)
        let page = try await harness.api.getFoodsDelta(limit: 3).foods
        #expect(page.count == foods.count)
        #expect(page.allSatisfy { $0.kind == "something-new" })

        let supplements = try Self.serverCase("sync-response-get-api-supplements.json", "all")
        let supplementsPayload = try Self.json(Self.withKind(supplements.body, "something-new"))
        harness.stub("GET", "/api/supplements", json: supplementsPayload)
        let list = try await harness.api.getSupplements(all: true)
        #expect(list.count == supplements.count)
        #expect(list.flatMap(\.ingredients).allSatisfy { $0.food.kind == "something-new" })
    }

    @Test("Refreshing a synced table from a fixture stores every row and every field the server sent")
    func everyRefreshStoresEveryRow() async throws {
        var failures: [String] = []
        var applied = 0
        var compared = 0
        var usedEntries: Set<String> = []
        for file in try Self.manifest() {
            for fixtureCase in try Self.load(file).cases where fixtureCase.status < 300 {
                do {
                    guard let stored = try await storedRows(file, fixtureCase) else { continue }
                    applied += 1
                    if stored.rows.count != fixtureCase.count {
                        failures.append("\(file) \(fixtureCase.name): stored \(stored.rows.count) rows, the server sent \(fixtureCase.count)")
                    }
                    // The `_future` variants carry unknown enum values a model may map to a fallback.
                    guard fixtureCase.variant == "server" else { continue }
                    compared += 1
                    let lost = Self.fieldDifferences(fixtureCase, stored, usedEntries: &usedEntries)
                    failures += lost.map { "\(file) \(fixtureCase.name) \($0)" }
                } catch {
                    failures.append("\(file) \(fixtureCase.name): \(error)")
                }
            }
        }
        #expect(applied > 0)
        #expect(compared > 0)
        let stale = Set(Self.notStored.keys).subtracting(usedEntries).sorted()
        #expect(stale.isEmpty, "notStored entries no fixture exercises any more: \(stale)")
        #expect(failures.isEmpty, "Swift dropped synced rows or fields:\n\(failures.joined(separator: "\n"))")
    }

    // MARK: - Error responses

    /// How each generated error response must end in the real `SyncManager` drain, as
    /// "file case" to outcome; Android's `SyncWriteFixturesTest` checks the same cases.
    private static let errorOutcomes: [String: String] = [
        "sync-response-post-api-entries.json invalid": "parked",
        "sync-response-delete-api-recipes-id.json in_use": "parked",
        "sync-response-delete-api-weight-id.json already_deleted": "removed",
        "sync-response-patch-api-reminders-id.json stale": "removed with a conflict notice",
        "sync-response-patch-api-meal-plan-id.json stale_409": "removed with a conflict notice",
        "sync-response-delete-api-meal-plan-id.json already_deleted": "removed",
        "sync-response-put-api-training-sessions-id.json stale": "removed with a conflict notice",
        "sync-response-delete-api-training-sessions-id.json already_deleted": "removed"
    ]

    /// The queued operation the app would send for an error case's request.
    private static func errorOperation(_ file: String, _ fixtureCase: FixtureCase) throws -> SyncOperation? {
        let id = fixtureCase.path["id"] ?? ""
        let body = try JSONSerialization.data(withJSONObject: fixtureCase.request["body"] as? [String: Any] ?? [:])
        let decoder = JSONDecoder()
        switch file {
        case "sync-response-post-api-entries.json":
            let create = try decoder.decode(EntryCreate.self, from: body)
            return .createEntry(body: create, localId: LocalStore.makeTempId())
        case "sync-response-delete-api-recipes-id.json":
            return .deleteRecipe(id: id, force: fixtureCase.query["force"] != nil)
        case "sync-response-delete-api-weight-id.json":
            return .deleteWeight(id: id)
        case "sync-response-patch-api-reminders-id.json":
            let update = try decoder.decode(ReminderUpdate.self, from: body)
            return .updateReminder(id: id, body: update)
        case "sync-response-patch-api-meal-plan-id.json":
            let update = try decoder.decode(PlannedMealUpdate.self, from: body)
            return .updatePlannedMeal(id: id, body: update)
        case "sync-response-delete-api-meal-plan-id.json":
            return .deletePlannedMeal(id: id)
        case "sync-response-put-api-training-sessions-id.json":
            _ = try decoder.decode(TrainingSessionBody.self, from: body)
            return .upsertTraining(kind: .session, id: id, body: body)
        case "sync-response-delete-api-training-sessions-id.json":
            return .deleteTraining(kind: .session, id: id)
        default:
            return nil
        }
    }

    @Test("Every generated error response ends in the sync drain the way the app means it")
    func errorResponses() async throws {
        var failures: [String] = []
        var seen: Set<String> = []
        for file in try Self.manifest() {
            let fixture = try Self.load(file)
            for fixtureCase in fixture.cases where fixtureCase.status >= 400 {
                let key = "\(file) \(fixtureCase.name)"
                seen.insert(key)
                guard let expected = Self.errorOutcomes[key], let operation = try Self.errorOperation(file, fixtureCase) else {
                    failures.append("\(key): no expected outcome or no operation")
                    continue
                }
                let harness = try RepositoryHarness()
                let parts = fixture.operation.split(separator: " ").map(String.init)
                var path = parts[1]
                for (name, value) in fixtureCase.path {
                    path = path.replacingOccurrences(of: "{\(name)}", with: value)
                }
                let payload = try fixtureCase.json()
                harness.stub(parts[0], path, status: fixtureCase.status, json: payload, headers: fixtureCase.headers)
                harness.syncManager.enqueue(operation)
                await harness.syncManager.drainPendingQueue()
                let rows = harness.syncManager.queuedRows()
                let outcome: String
                if rows.isEmpty {
                    outcome = harness.syncManager.conflictNotices.isEmpty ? "removed" : "removed with a conflict notice"
                } else if rows.count == 1, rows[0].failedAt != nil {
                    outcome = "parked"
                } else {
                    outcome = "kept"
                }
                if outcome != expected {
                    failures.append("\(key): expected \(expected), got \(outcome)")
                }
            }
        }
        #expect(Set(Self.errorOutcomes.keys) == seen, "errorOutcomes must list exactly the generated error cases")
        #expect(failures.isEmpty, "\(failures.joined(separator: "\n"))")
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
        /// The exact problems of a recorded swift divergence; nil when there is none.
        let expectedProblems: [String]?
    }

    private static func requestCases() throws -> [RequestCase] {
        let raw = try object("sync-requests")["cases"] as? [[String: Any]] ?? []
        return raw.map { item in
            let divergences = item["divergences"] as? [[String: Any]] ?? []
            let divergence = divergences.first { ($0["platform"] as? String) == SharedFixtures.platform }
            return RequestCase(
                name: item["name"] as? String ?? "?",
                operation: item["operation"] as? String ?? "",
                id: (item["path"] as? [String: String])?["id"] ?? "",
                body: item["body"] as? [String: Any],
                expectedProblems: divergence.map { $0["problems"] as? [String] ?? [] }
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
    /// The stored food's nulls are left out: decoded into `FoodCreate` they would read as
    /// clears, and only the fixture's own nulls are ones the user asked for.
    private static func editedFood(id: String, changes: [String: Any]) throws -> FoodCreate {
        var merged = try storedFood(id: id).filter { !($0.value is NSNull) }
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

    /// A key the fixture does not name passes only when it resends the stored value
    /// unchanged. A null the fixture does not ask for is a clear the user never made, so a
    /// PATCH may only send one for a field that is already empty.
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
                out.append("\(key): sent a different value")
            }
        }
        for (key, value) in sent where expected[key] == nil {
            let stored = unchanged[key]
            if value is NSNull {
                if patch, !(stored is NSNull) {
                    out.append("\(key): sent null but the fixture clears nothing there")
                }
            } else if !same(value, stored ?? NSNull()) {
                out.append("\(key): sent but not in the fixture")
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

    /// Each case's body is decoded into the request model the app queues (a food edit as
    /// the whole stored food with the changes on top) and sent through `BissbilanzAPI`;
    /// the body on the wire must match. This checks the models' encoders and the client,
    /// not the repositories that fill the models. A swift divergence must produce exactly
    /// the problems it lists.
    @Test("The request models encode every entry and food write the way sync-requests.json says")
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
                let expected = (request.expectedProblems ?? []).sorted()
                if request.expectedProblems != nil, problems.isEmpty {
                    failures.append("\(request.name): matches now, drop its swift divergence")
                } else if problems.sorted() != expected {
                    failures.append("\(request.name): expected problems \(expected), got \(problems.sorted())")
                }
            } catch {
                failures.append("\(request.name): \(error)")
            }
        }
        #expect(failures.isEmpty, "Swift requests diverged from sync-requests.json:\n\(failures.joined(separator: "\n"))")
    }
}
