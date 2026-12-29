@testable import Bissbilanz
import Foundation
import SwiftData
import Testing

@Suite("Ratings", .serialized)
@MainActor
struct RatingTests {
    // MARK: - Values

    @Test("Only one to five stars count as a rating")
    func readsStars() {
        #expect(Rating.stars(nil) == nil)
        #expect(Rating.stars(0) == nil)
        #expect(Rating.stars(6) == nil)
        #expect(Rating.stars(1) == 1)
        #expect(Rating.stars(5) == 5)
    }

    @Test("A note is stored trimmed, cut to 500 UTF-16 units, and nil when empty")
    func readsNotes() {
        #expect(Rating.note(nil) == nil)
        #expect(Rating.note("  \n") == nil)
        #expect(Rating.note(" Zu süss ") == "Zu süss")
        #expect(Rating.note(String(repeating: "a", count: 600))?.count == 500)
        let emoji = String(repeating: "👩‍🍳", count: 200)
        let clipped = Rating.clipped(emoji)
        #expect(clipped.utf16.count <= 500)
        #expect(emoji.hasPrefix(clipped))
    }

    @Test("Rated items are grouped best first and keep their order")
    func groupsByStars() {
        let items = [("Apple", 3), ("Curry", 5), ("Soup", 3), ("Water", 0)]
        let groups = Rating.groups(items) { $0.1 }
        #expect(groups.map(\.stars) == [5, 3])
        #expect(groups.map { $0.items.map(\.0) } == [["Curry"], ["Apple", "Soup"]])
    }

    @Test("A patch sends only what it changes, a clear as null")
    func encodesPatches() throws {
        let stars = try JSONPatch.dictionary(of: RatingPatch.stars(4))
        #expect(stars.count == 1)
        #expect(stars["rating"] as? Int == 4)
        let cleared = try JSONPatch.dictionary(of: RatingPatch.stars(nil))
        #expect(cleared.count == 1)
        #expect(cleared["rating"] is NSNull)
        let note = try JSONPatch.dictionary(of: RatingPatch.note("  "))
        #expect(note.count == 1)
        #expect(note["ratingNote"] is NSNull)
        let queued = try JSONEncoder().encode(RatingPatch.stars(nil))
        #expect(try JSONDecoder().decode(RatingPatch.self, from: queued) == .stars(nil))
    }

    @Test("A food with another rating is another value, or SwiftUI keeps drawing the old one")
    func ratedFoodDiffers() throws {
        let food = try JSONPatch.decode(Food.self, from: [
            "id": "f1", "userId": "", "name": "Curry", "servingSize": 100, "servingUnit": "g",
            "calories": 130, "protein": 9, "carbs": 15, "fat": 4, "fiber": 2, "isFavorite": false,
        ])
        var rated = food
        rated.rating = 4
        #expect(rated != food)
        #expect(rated.hashValue == food.hashValue)
        rated.rating = nil
        #expect(rated == food)
    }

    // MARK: - Repositories

    @Test("Rating a food changes the local row at once and uploads the stars alone")
    func ratesAFood() async throws {
        let harness = try RepositoryHarness()
        try insertFood(harness, id: "f1", name: "Curry")
        harness.stub("PATCH", "/api/foods/f1", json: """
        {"food": {
            "id": "f1", "userId": "u1", "name": "Curry", "servingSize": 100, "servingUnit": "g",
            "calories": 130, "protein": 9, "carbs": 15, "fat": 4, "fiber": 2, "isFavorite": false,
            "rating": 5, "ratingNote": null
        }}
        """)

        _ = try await harness.foodRepository.rate(id: "f1", .stars(5))

        #expect(harness.foodRepository.food(id: "f1")?.rating == 5)
        #expect(harness.syncManager.queuedRows().map(\.type) == ["rate_food"])

        await harness.syncManager.drainPendingQueue()

        let body = try #require(harness.recordedBodies("PATCH", "/api/foods/f1").first)
        let sent = try #require(try JSONSerialization.jsonObject(with: body) as? [String: Any])
        #expect(sent.count == 1)
        #expect(sent["rating"] as? Int == 5)
        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(harness.foodRepository.food(id: "f1")?.rating == 5)
    }

    @Test("Clearing the stars keeps the note")
    func clearingStarsKeepsTheNote() async throws {
        let harness = try RepositoryHarness()
        try insertFood(harness, id: "f1", name: "Curry", rating: 4, note: "Zu süss")

        _ = try await harness.foodRepository.rate(id: "f1", .stars(nil))

        let food = try #require(harness.foodRepository.food(id: "f1"))
        #expect(food.rating == nil)
        #expect(food.ratingNote == "Zu süss")
    }

    @Test("Removing the rating clears stars and note in one update, and both can be put back")
    func removesTheVerdict() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        try insertFood(harness, id: "f1", name: "Curry", rating: 4, note: "Zu süss")
        let removal = RatingPatch.verdict(stars: nil, note: nil)

        let removed = try await repo.rate(id: "f1", removal)

        #expect(removed.rating == nil)
        #expect(removed.ratingNote == nil)
        guard case let .rateFood(_, patch)? = harness.syncManager.queuedRows().last?.operation() else {
            Issue.record("expected a queued rating")
            return
        }
        #expect(patch == removal)
        let sent = try JSONPatch.dictionary(of: patch)
        #expect(sent["rating"] is NSNull)
        #expect(sent["ratingNote"] is NSNull)

        let restored = try await repo.rate(id: "f1", .verdict(stars: 4, note: "Zu süss"))
        #expect(restored.rating == 4)
        #expect(restored.ratingNote == "Zu süss")
    }

    @Test("A food not uploaded yet carries its rating in the queued create, and an edit keeps it")
    func ratesATempFood() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        let temp = try await repo.createFood(foodCreate("Curry"))

        _ = try await repo.rate(id: temp.id, .stars(4))
        _ = try await repo.rate(id: temp.id, .note("Wieder bestellen"))
        _ = try await repo.updateFood(id: temp.id, foodCreate("Curry mild"))

        let rows = harness.syncManager.queuedRows()
        #expect(rows.count == 1)
        guard case let .createFood(body, _)? = rows.first?.operation() else {
            Issue.record("expected the queued createFood to absorb the rating")
            return
        }
        #expect(body.name == "Curry mild")
        #expect(body.rating == 4)
        #expect(body.ratingNote == "Wieder bestellen")
        #expect(repo.food(id: temp.id)?.rating == 4)
    }

    @Test("A rating given while the food's create uploads follows as a rating of its own")
    func ratingDuringUpload() {
        let sent = foodCreate("Curry")
        var edited = sent
        edited.rating = 3

        let edits = SyncManager.editsMadeDuringUpload(
            sent: .createFood(body: sent, localId: "temp_1"),
            current: .createFood(body: edited, localId: "temp_1"),
            serverId: "f-server"
        )

        guard edits.count == 1, case let .rateFood(id, patch) = edits[0] else {
            Issue.record("expected one rating, got \(edits.map(\.typeName))")
            return
        }
        #expect(id == "f-server")
        #expect(patch == .stars(3))
    }

    @Test("Rating a recipe uploads the note alone; its copy starts unrated")
    func ratesARecipe() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.recipeRepository
        try insertRecipe(harness, id: "r1", name: "Chili", rating: 4)

        _ = try await repo.rate(id: "r1", .note("Mehr Bohnen"))

        #expect(repo.recipe(id: "r1")?.rating == 4)
        #expect(repo.recipe(id: "r1")?.ratingNote == "Mehr Bohnen")
        guard case let .rateRecipe(id, patch)? = harness.syncManager.queuedRows().last?.operation() else {
            Issue.record("expected a queued rating")
            return
        }
        #expect(id == "r1")
        #expect(patch == .note("Mehr Bohnen"))

        let copy = try await repo.duplicateRecipe(id: "r1", name: "Chili (copy)")
        #expect(copy.rating == nil)
        #expect(copy.ratingNote == nil)
    }

    @Test("The rated list holds only the rated foods, by name")
    func readsRatedFoods() async throws {
        let harness = try RepositoryHarness()
        #expect(await RatedFoodsReader.hasAny(container: harness.container) == false)
        try insertFood(harness, id: "f1", name: "Rice")
        try insertFood(harness, id: "f2", name: "Curry", rating: 5, note: "Wieder")
        try insertFood(harness, id: "f3", name: "Apple", rating: 2)
        try insertFood(harness, id: "f4", name: "Bread", note: "Only a note")

        let rated = await RatedFoodsReader.read(container: harness.container)

        #expect(rated.map(\.id) == ["f3", "f2"])
        #expect(await RatedFoodsReader.hasAny(container: harness.container))
    }

    // MARK: - How was it?

    @Test("Today asks about yesterday's biggest unrated meal, never about a supplement or an item it does not hold")
    func asksAboutYesterday() throws {
        let harness = try RepositoryHarness()
        try insertFood(harness, id: "f1", name: "Curry")
        try insertFood(harness, id: "f2", name: "Pizza", rating: 3)
        try insertRecipe(harness, id: "r1", name: "Chili")
        let entries = try [
            entry("e1", foodId: "f1", kcal: 300),
            entry("e2", recipeId: "r1", kcal: 420),
            entry("e3", foodId: "f2", kcal: 900),
            entry("e4", foodId: "gone", kcal: 950),
            entry("e5", foodId: "f1", kcal: 990, supplementId: "s1"),
            entry("e6", kcal: 999),
        ]
        let store = try promptStore()
        let model = RatingPromptModel(store: store)

        let first = model.nextQuestion(
            today: "2026-12-26", entries: entries, foods: harness.foodRepository, recipes: harness.recipeRepository
        )
        #expect(first?.itemId == "r1")
        #expect(first?.isRecipe == true)

        store.settle("r1", today: "2026-12-26")
        #expect(model.nextQuestion(
            today: "2026-12-26", entries: entries, foods: harness.foodRepository, recipes: harness.recipeRepository
        ) == nil)
        #expect(model.nextQuestion(
            today: "2026-12-27", entries: entries, foods: harness.foodRepository, recipes: harness.recipeRepository
        )?.itemId == "f1")
    }

    @Test("Nobody is asked before rating something; a star answers the question and is stored")
    func answersTheQuestion() async throws {
        let harness = try RepositoryHarness(mode: .local)
        let now = AppClock.now
        let yesterday = now.adding(days: -1).isoDateString
        try insertFood(harness, id: "f1", name: "Curry")
        try harness.context.insert(LocalEntry(entry: entry("e1", foodId: "f1", kcal: 600), date: yesterday))
        try harness.context.save()
        let store = try promptStore()
        let model = RatingPromptModel(store: store)

        await load(model, harness, now: now)
        #expect(model.question == nil)

        try insertFood(harness, id: "f2", name: "Pizza", rating: 3)
        await load(model, harness, now: now)
        #expect(model.question?.itemId == "f1")

        #expect(await model.rate(4, foods: harness.foodRepository, recipes: harness.recipeRepository))
        #expect(model.stars == 4)
        #expect(harness.foodRepository.food(id: "f1")?.rating == 4)
        #expect(store.answeredOn == now.isoDateString)

        await load(model, harness, now: now)
        #expect(model.question == nil)
        #expect(model.stars == nil)
    }

    // MARK: - Fixtures

    private func load(_ model: RatingPromptModel, _ harness: RepositoryHarness, now: Date) async {
        await model.load(
            now: now,
            entries: harness.entryRepository,
            foods: harness.foodRepository,
            recipes: harness.recipeRepository,
            container: harness.container
        )
    }

    private func promptStore() throws -> RatingPromptStore {
        try RatingPromptStore(defaults: #require(UserDefaults(suiteName: "rating-\(UUID().uuidString)")))
    }

    private func foodCreate(_ name: String) -> FoodCreate {
        FoodCreate(
            name: name, servingSize: 100, servingUnit: .g, calories: 130, protein: 9, carbs: 15, fat: 4, fiber: 2
        )
    }

    private func insertFood(
        _ harness: RepositoryHarness, id: String, name: String, rating: Int? = nil, note: String? = nil
    ) throws {
        var food = try harness.food(id: id, name: name)
        food.rating = rating
        food.ratingNote = note
        harness.context.insert(LocalFood(food: food))
        try harness.context.save()
    }

    private func insertRecipe(_ harness: RepositoryHarness, id: String, name: String, rating: Int? = nil) throws {
        var recipe = try JSONPatch.decode(Recipe.self, from: [
            "id": id, "userId": "u1", "name": name, "totalServings": 2, "isFavorite": false,
            "ingredients": [["foodId": "f1", "quantity": 100, "servingUnit": "g", "sortOrder": 0]],
        ])
        recipe.rating = rating
        harness.context.insert(LocalRecipe(recipe: recipe))
        try harness.context.save()
    }

    private func entry(
        _ id: String, foodId: String? = nil, recipeId: String? = nil, kcal: Double, supplementId: String? = nil
    ) throws -> Entry {
        var json: [String: Any] = [
            "id": id, "mealType": "Lunch", "servings": 2, "calories": kcal / 2, "date": "2026-12-25",
        ]
        json["foodId"] = foodId
        json["recipeId"] = recipeId
        json["supplementId"] = supplementId
        return try JSONPatch.decode(Entry.self, from: json)
    }
}
