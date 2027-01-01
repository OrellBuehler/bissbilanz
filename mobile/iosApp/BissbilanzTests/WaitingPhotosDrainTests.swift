@testable import Bissbilanz
import Foundation
import Testing

private let photo = "file:///images/waiting-1.jpg"
private let hosted = "/uploads/aaaaaaaa-1111.webp"

@Suite("Draining changes with photos that waited")
@MainActor
struct WaitingPhotosDrainTests {
    private func makeHarness(online: Bool = true) throws -> RepositoryHarness {
        let files = WaitingPhotoFiles(
            read: { $0 == photo ? ("waiting-1.jpg", Data("jpeg".utf8)) : nil },
            adopt: { _, _ in }
        )
        let harness = try RepositoryHarness(online: online, photoFiles: files)
        harness.stub("POST", "/api/images/upload", status: 201, json: #"{"imageUrl": "\#(hosted)"}"#)
        return harness
    }

    private func foodJSON(id: String, imageUrl: String?) -> String {
        """
        {"food": {
            "id": "\(id)", "userId": "u1", "name": "Skyr", "servingSize": 150, "servingUnit": "g",
            "calories": 98, "protein": 16, "carbs": 6, "fat": 0.2, "fiber": 0, "isFavorite": false,
            "imageUrl": \(imageUrl.map { "\"\($0)\"" } ?? "null")
        }}
        """
    }

    private func makeFoodCreate() -> FoodCreate {
        var body = FoodCreate(
            name: "Skyr", servingSize: 150, servingUnit: .g, calories: 98, protein: 16, carbs: 6, fat: 0.2, fiber: 0
        )
        body.imageUrl = photo
        return body
    }

    private func insertFood(_ harness: RepositoryHarness, imageUrl: String?) throws {
        let food = try JSONDecoder().decode(
            FoodResponse.self, from: Data(foodJSON(id: "f1", imageUrl: imageUrl).utf8)
        ).food
        harness.context.insert(LocalFood(food: food))
    }

    @Test("A food created without the server brings its photo along once it is back")
    func createdFood() async throws {
        let harness = try makeHarness(online: false)
        harness.stub("POST", "/api/foods", status: 201, json: foodJSON(id: "f-server", imageUrl: hosted))
        let temp = try await harness.foodRepository.createFood(makeFoodCreate())
        #expect(harness.foodRepository.food(id: temp.id)?.imageUrl == photo)

        harness.connectivity.isOnline = true
        let drained = await harness.syncManager.drainPendingQueue()

        #expect(drained == 1)
        #expect(harness.recordedRequests == ["POST /api/images/upload", "POST /api/foods"])
        let sent = try #require(harness.recordedBodies("POST", "/api/foods").first)
        #expect(try JSONDecoder().decode(FoodCreate.self, from: sent).imageUrl == hosted)
        #expect(harness.foodRepository.food(id: "f-server")?.imageUrl == hosted)
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    @Test("A new photo of a stored food reaches the server, the food and its entries on the device")
    func changedPhoto() async throws {
        let harness = try makeHarness()
        harness.stub("PATCH", "/api/foods/f1", json: foodJSON(id: "f1", imageUrl: hosted))
        try insertFood(harness, imageUrl: nil)
        _ = try await harness.foodRepository.setImage(id: "f1", imageUrl: photo)
        let entry = try JSONPatch.decode(Entry.self, from: [
            "id": "e1", "mealType": "Dinner", "servings": 1, "foodId": "f1", "date": "2026-10-06", "imageUrl": photo,
        ])
        harness.context.insert(LocalEntry(entry: entry, date: "2026-10-06"))

        await harness.syncManager.drainPendingQueue()

        let sent = try #require(harness.recordedBodies("PATCH", "/api/foods/f1").first)
        #expect(String(decoding: sent, as: UTF8.self).contains("aaaaaaaa-1111.webp"))
        #expect(harness.foodRepository.food(id: "f1")?.imageUrl == hosted)
        #expect(harness.entryRepository.entries(date: "2026-10-06").first?.imageUrl == hosted)
    }

    @Test("While the server is down, photo and change wait together")
    func outage() async throws {
        let harness = try makeHarness()
        harness.stub("POST", "/api/images/upload", status: 503)
        let temp = try await harness.foodRepository.createFood(makeFoodCreate())

        await harness.syncManager.drainPendingQueue()

        #expect(harness.recordedRequests == ["POST /api/images/upload"])
        let row = try #require(harness.syncManager.queuedRows().first)
        #expect(row.failedAt == nil)
        #expect(harness.foodRepository.food(id: temp.id)?.imageUrl == photo)
    }

    @Test("A refused photo is left out with a notice, and the food goes through")
    func refusedPhoto() async throws {
        let harness = try makeHarness()
        harness.stub("POST", "/api/images/upload", status: 400)
        harness.stub("POST", "/api/foods", status: 201, json: foodJSON(id: "f-server", imageUrl: nil))
        _ = try await harness.foodRepository.createFood(makeFoodCreate())

        await harness.syncManager.drainPendingQueue()

        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(harness.syncManager.conflictNotices == [L10n.offlinePhotoRefused])
        let food = try #require(harness.foodRepository.food(id: "f-server"))
        #expect(food.imageUrl == nil)
    }

    @Test("A refused photo of a stored food is taken off it and out of the queue")
    func refusedPhotoOfStoredFood() async throws {
        let harness = try makeHarness()
        harness.stub("POST", "/api/images/upload", status: 400)
        try insertFood(harness, imageUrl: nil)
        _ = try await harness.foodRepository.setImage(id: "f1", imageUrl: photo)

        await harness.syncManager.drainPendingQueue()

        #expect(harness.recordedRequests == ["POST /api/images/upload"])
        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(harness.foodRepository.food(id: "f1")?.imageUrl == nil)
    }
}
